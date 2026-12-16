-- O profissional edita o texto e apaga as próprias publicações. Nada mais é editável.
grant update (description) on public.professional_portfolio_posts to authenticated;
grant delete on public.professional_portfolio_posts to authenticated;

create policy portfolio_posts_edit on public.professional_portfolio_posts
  for update to authenticated
  using (professional_id = (select auth.uid()))
  with check (professional_id = (select auth.uid()));

create policy portfolio_posts_delete on public.professional_portfolio_posts
  for delete to authenticated using (professional_id = (select auth.uid()));

create policy portfolio_photos_delete on storage.objects
  for delete to authenticated using (
    bucket_id = 'professional-portfolio'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
