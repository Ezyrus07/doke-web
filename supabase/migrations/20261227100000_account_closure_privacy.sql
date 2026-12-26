begin;

-- Perfil desativado só aparece para a própria pessoa e para quem já teve pedido ou conversa com ela.
alter table public.user_profiles add column if not exists hidden boolean not null default false;

drop policy if exists user_profiles_hidden_anon on public.user_profiles;
create policy user_profiles_hidden_anon on public.user_profiles as restrictive for select to anon
  using (not hidden);

drop policy if exists user_profiles_hidden_member on public.user_profiles;
create policy user_profiles_hidden_member on public.user_profiles as restrictive for select to authenticated
  using (
    not hidden
    or user_id = (select auth.uid())
    or exists (select 1 from public.orders o where user_profiles.user_id in (o.client_id, o.professional_id)
      and (select auth.uid()) in (o.client_id, o.professional_id))
    or exists (select 1 from public.conversations c where user_profiles.user_id in (c.client_id, c.professional_id)
      and (select auth.uid()) in (c.client_id, c.professional_id))
  );

create or replace function private.apply_account_closure()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.user_profiles set hidden = (new.status = 'deactivated') where user_id = new.id;
  if new.status <> 'deleted' then
    return null;
  end if;
  delete from public.professional_identity_verifications where user_id = new.id;
  delete from public.orders where client_id = new.id and status = 'draft';
  -- A cópia do anúncio contratado (serviceSnapshot) é travada como prova e não muda.
  update public.orders
  set metadata = (metadata - array['location', 'locationDetails', 'locationTitle', 'area', 'property'])
    || jsonb_build_object('clientName', 'Conta excluída', 'clientInitials', 'CE')
  where client_id = new.id and status <> 'draft';
  update public.orders
  set metadata = (metadata - 'provider') || jsonb_build_object('providerName', 'Conta excluída', 'providerInitials', 'CE')
  where professional_id = new.id and status <> 'draft';
  return null;
end;
$$;
revoke all on function private.apply_account_closure() from public, anon, authenticated;

drop trigger if exists trg_users_account_closure on public.users;
create trigger trg_users_account_closure after update of status on public.users
  for each row when (old.status is distinct from new.status)
  execute function private.apply_account_closure();

commit;
