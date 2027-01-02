-- Proposta com os mesmos itens para todo mundo: o que inclui, material, prazo e o que não inclui.
-- Chega como JSON no campo de descrição que o servidor publicado já repassa; o banco confere,
-- guarda os campos separados e reescreve a descrição em linhas legíveis.
alter table public.budgets add column if not exists details jsonb;

create or replace function private.apply_proposal_details()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v jsonb;
  v_summary text;
  v_included text;
  v_excluded text;
  v_material text;
  v_days int;
begin
  new.details := null;
  if new.description is null or new.description not like '{"v":1,%' then
    return new;
  end if;
  begin
    v := new.description::jsonb;
    v_days := (v ->> 'prazo')::int;
  exception when others then
    raise exception using errcode = '22023', message = 'DOKE_PROPOSAL_DETAILS_INVALID';
  end;
  -- Cada item fica numa linha só: ninguém cria linhas que se passem por outro item.
  v_summary := btrim(regexp_replace(coalesce(v ->> 'resumo', ''), '\s+', ' ', 'g'));
  v_included := btrim(regexp_replace(coalesce(v ->> 'inclui', ''), '\s+', ' ', 'g'));
  v_excluded := btrim(regexp_replace(coalesce(v ->> 'nao_inclui', ''), '\s+', ' ', 'g'));
  v_material := v ->> 'material';
  if length(v_summary) not between 1 and 120 or length(v_included) not between 3 and 300
    or length(v_excluded) > 200 or coalesce(v_material, '') not in ('incluso', 'cliente')
    or v_days is null or v_days not between 1 and 365 then
    raise exception using errcode = '22023', message = 'DOKE_PROPOSAL_DETAILS_INVALID';
  end if;
  new.details := jsonb_strip_nulls(jsonb_build_object(
    'included', v_included, 'material', v_material, 'days', v_days, 'excluded', nullif(v_excluded, '')));
  new.description := concat_ws(E'\n', v_summary,
    'Inclui: ' || v_included,
    'Material: ' || case v_material when 'incluso' then 'incluso' else 'por conta do cliente' end,
    'Prazo: ' || v_days || case when v_days = 1 then ' dia' else ' dias' end,
    'Não inclui: ' || nullif(v_excluded, ''));
  return new;
end;
$$;
revoke all on function private.apply_proposal_details() from public, anon, authenticated;

drop trigger if exists budgets_proposal_details on public.budgets;
create trigger budgets_proposal_details before insert on public.budgets
  for each row execute function private.apply_proposal_details();
