begin;

-- Depois de excluída a conta, a própria pessoa (ainda na mesma entrada) apaga os arquivos dela.
-- Fica de fora o que também é da outra pessoa: anexos de conversa, provas de pedido e suporte.
create or replace function private.is_closed_account_file(p_bucket text, p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_bucket in ('profile-media', 'service-media', 'professional-portfolio',
      'professional-certificates', 'professional-verification-media')
    and (
      split_part(p_name, '/', 1) = (select auth.uid())::text
      or (split_part(p_name, '/', 1) in ('pending', 'locked') and split_part(p_name, '/', 2) = (select auth.uid())::text)
    )
    and exists (select 1 from public.users u where u.id = (select auth.uid()) and u.status = 'deleted');
$$;
revoke all on function private.is_closed_account_file(text, text) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_closed_account_file(text, text) to authenticated;

drop policy if exists closed_account_files_select on storage.objects;
create policy closed_account_files_select on storage.objects for select to authenticated
  using (private.is_closed_account_file(bucket_id, name));
drop policy if exists closed_account_files_delete on storage.objects;
create policy closed_account_files_delete on storage.objects for delete to authenticated
  using (private.is_closed_account_file(bucket_id, name));

create or replace function public.list_closed_account_files()
returns table (bucket text, path text) language sql stable security definer set search_path = ''
as $$
  select bucket_id, name from storage.objects
  where private.is_closed_account_file(bucket_id, name) limit 1000;
$$;
revoke all on function public.list_closed_account_files() from public, anon;
grant execute on function public.list_closed_account_files() to authenticated;

-- Sem os arquivos, as publicações do portfólio e os certificados também saem.
create or replace function private.drop_closed_account_showcase()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.professional_portfolio_posts where professional_id = new.id;
  delete from public.professional_certificates where professional_id = new.id;
  return null;
end;
$$;
revoke all on function private.drop_closed_account_showcase() from public, anon, authenticated;

drop trigger if exists trg_users_account_showcase on public.users;
create trigger trg_users_account_showcase after update of status on public.users
  for each row when (new.status = 'deleted' and old.status is distinct from new.status)
  execute function private.drop_closed_account_showcase();

commit;
