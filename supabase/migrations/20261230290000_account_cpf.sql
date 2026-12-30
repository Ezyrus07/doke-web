-- CPF pedido uma vez, para comprar, alugar e aprovar um serviço.
-- O número não fica guardado: só uma impressão feita com um segredo do próprio banco, e os 2 últimos dígitos.
begin;

create table if not exists private.cpf_secret (
  id boolean primary key default true check (id),
  secret bytea not null default extensions.gen_random_bytes(32)
);
insert into private.cpf_secret (id) values (true) on conflict (id) do nothing;

create table if not exists private.account_cpfs (
  user_id uuid primary key references public.users(id) on delete cascade,
  digest bytea not null unique,
  last2 text not null check (last2 ~ '^[0-9]{2}$'),
  created_at timestamptz not null default now()
);

-- Ninguém lê nem escreve direto: só pelas funções abaixo.
alter table private.cpf_secret enable row level security;
alter table private.account_cpfs enable row level security;
revoke all on private.cpf_secret, private.account_cpfs from public, anon, authenticated;

create or replace function private.cpf_is_valid(p_digits text)
returns boolean language sql immutable set search_path = ''
as $$
  select case when p_digits !~ '^[0-9]{11}$' or p_digits = repeat(left(p_digits, 1), 11) then false else (
    select bool_and((
      select (sum(substr(p_digits, i, 1)::int * (n + 2 - i)) * 10) % 11 % 10
      from generate_series(1, n) i
    ) = substr(p_digits, n + 1, 1)::int)
    from unnest(array[9, 10]) n
  ) end;
$$;

-- Quem já teve a identidade aprovada como profissional pessoa física não precisa informar de novo.
create or replace function private.has_cpf(p_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.account_cpfs where user_id = p_user)
    or exists (select 1 from public.professional_identity_verifications
      where user_id = p_user and status = 'verified' and verification_type = 'individual');
$$;

create or replace function public.my_cpf()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'DOKE_CPF_AUTH_REQUIRED';
  end if;
  return jsonb_build_object('needed', not private.has_cpf(v_actor));
end;
$$;

-- Grava uma vez. Trocar um CPF errado é com o suporte.
create or replace function public.save_cpf(p_cpf text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_digits text := regexp_replace(coalesce(p_cpf, ''), '[.\s-]', '', 'g');
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'DOKE_CPF_AUTH_REQUIRED';
  end if;
  if not private.cpf_is_valid(v_digits) then
    raise exception using errcode = '22023', message = 'DOKE_CPF_INVALID';
  end if;
  if not private.has_cpf(v_actor) then
    begin
      insert into private.account_cpfs (user_id, digest, last2)
      select v_actor, extensions.hmac(convert_to(v_digits, 'utf8'), s.secret, 'sha256'), right(v_digits, 2)
      from private.cpf_secret s;
    exception when unique_violation then
      -- Dois toques seguidos da mesma conta não são erro.
      if not private.has_cpf(v_actor) then
        raise exception using errcode = 'P0001', message = 'DOKE_CPF_IN_USE';
      end if;
    end;
  end if;
  return jsonb_build_object('needed', false);
end;
$$;

create or replace function private.require_cpf()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not private.has_cpf((to_jsonb(new) ->> tg_argv[0])::uuid) then
    raise exception using errcode = 'P0001', message = 'DOKE_CPF_REQUIRED';
  end if;
  return new;
end;
$$;

-- Conta excluída libera o CPF para um cadastro novo, como já acontece com o e-mail.
create or replace function private.release_cpf()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  delete from private.account_cpfs where user_id = new.id;
  return new;
end;
$$;

revoke all on function private.cpf_is_valid(text), private.has_cpf(uuid), private.require_cpf(), private.release_cpf()
  from public, anon, authenticated;
revoke all on function public.my_cpf(), public.save_cpf(text) from public, anon;
grant execute on function public.my_cpf(), public.save_cpf(text) to authenticated;

drop trigger if exists require_cpf_to_buy on public.product_orders;
create trigger require_cpf_to_buy before insert on public.product_orders
  for each row execute function private.require_cpf('buyer_id');

drop trigger if exists require_cpf_to_rent on public.rental_requests;
create trigger require_cpf_to_rent before insert on public.rental_requests
  for each row execute function private.require_cpf('renter_id');

drop trigger if exists require_cpf_to_approve on private.order_proposal_approvals;
create trigger require_cpf_to_approve before insert on private.order_proposal_approvals
  for each row execute function private.require_cpf('client_id');

-- Cobrança paga sem passar pela aprovação também exige.
drop trigger if exists require_cpf_to_pay on public.payments;
create trigger require_cpf_to_pay before insert on public.payments
  for each row when (new.client_id is not null) execute function private.require_cpf('client_id');

drop trigger if exists release_cpf_on_account_deletion on public.users;
create trigger release_cpf_on_account_deletion after update of status on public.users
  for each row when (new.status = 'deleted') execute function private.release_cpf();

commit;
