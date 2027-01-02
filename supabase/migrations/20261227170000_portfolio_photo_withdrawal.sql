-- Foto no portfólio: o cliente pode retirar a autorização, e a publicação com selo tem que ser a foto do serviço.
alter table public.professional_portfolio_posts
  add column if not exists withdrawn boolean not null default false;

-- Retirada some para todos (a linha fica); o arquivo deixa de ser público junto, porque a leitura dele depende da linha.
drop policy if exists portfolio_posts_not_withdrawn on public.professional_portfolio_posts;
create policy portfolio_posts_not_withdrawn on public.professional_portfolio_posts
  as restrictive for select to anon, authenticated using (not withdrawn);

create or replace function public.answer_portfolio_photo(p_order_id uuid, p_allow boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.portfolio_consents
  set status = case when p_allow then 'allowed' else 'denied' end, updated_at = now()
  where order_id = p_order_id and client_id = (select auth.uid())
    and (status = 'requested' or (status = 'allowed' and not p_allow));
  if not found then
    raise exception using errcode = '42501', message = 'DOKE_PORTFOLIO_PHOTO_NOT_AVAILABLE';
  end if;
  if not p_allow then
    update public.professional_portfolio_posts set withdrawn = true where order_id = p_order_id;
  end if;
end;
$$;

create or replace function private.notify_portfolio_consent()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'requested' then
    perform private.notify_order_step(new.order_id, new.client_id, 'portfolio_photo_requested', 'Pedido de foto', 'O profissional quer mostrar a foto do serviço no portfólio.');
  elsif new.status = 'allowed' then
    perform private.notify_order_step(new.order_id, new.professional_id, 'portfolio_photo_allowed', 'Foto autorizada', 'Você já pode publicar a foto no portfólio.');
  elsif tg_op = 'UPDATE' then
    if old.status = 'allowed' then
      perform private.notify_order_step(new.order_id, new.professional_id, 'portfolio_photo_withdrawn', 'Foto retirada', 'O cliente retirou a autorização. A foto saiu do portfólio.');
    end if;
  end if;
  return null;
end $$;

-- Só uma foto, e o mesmo arquivo que o cliente aprovou na conclusão.
drop policy if exists portfolio_posts_order_consent on public.professional_portfolio_posts;
create policy portfolio_posts_order_consent on public.professional_portfolio_posts
  as restrictive for insert to authenticated
  with check (order_id is null or (
    coalesce(photo_count, 1) = 1 and not coalesce(has_video, false)
    and exists (select 1 from public.portfolio_consents k
      where k.order_id = professional_portfolio_posts.order_id
        and k.professional_id = (select auth.uid()) and k.status = 'allowed')
    and exists (select 1 from public.order_completions c
      join storage.objects done on done.bucket_id = 'order-evidence-verified' and done.name = c.evidence_path
      join storage.objects shown on shown.bucket_id = 'professional-portfolio'
        and shown.name = professional_portfolio_posts.professional_id::text || '/' || professional_portfolio_posts.id::text
      where c.order_id = professional_portfolio_posts.order_id
        and shown.metadata->>'eTag' = done.metadata->>'eTag')));

-- Depois de publicada com selo, o arquivo não pode ser trocado.
drop policy if exists portfolio_photos_keep_sealed on storage.objects;
create policy portfolio_photos_keep_sealed on storage.objects
  as restrictive for insert to authenticated
  with check (bucket_id <> 'professional-portfolio' or not exists (
    select 1 from public.professional_portfolio_posts p
    where p.order_id is not null and storage.objects.name like p.professional_id::text || '/' || p.id::text || '%'));
