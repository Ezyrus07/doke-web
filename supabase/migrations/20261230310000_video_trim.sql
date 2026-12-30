-- Vídeo: guarda o trecho escolhido (começo-fim em segundos) junto do enquadramento.
-- O arquivo enviado não muda; quem publica e quem lê continuam como antes.
begin;

alter table public.professional_portfolio_posts
  drop constraint if exists professional_portfolio_posts_video_frame_check;
alter table public.professional_portfolio_posts
  add constraint professional_portfolio_posts_video_frame_check check (video_frame ~
    '^(original|1|0\.8|1\.7778)/[0-9]{1,3}/[0-9]{1,3}(/[0-9]{1,2}(\.[0-9])?-[0-9]{1,2}(\.[0-9])?)?$');

-- O site só oferece o corte quando esta função existe.
create or replace function public.portfolio_video_trim() returns boolean
language sql immutable set search_path = ''
as $$ select true $$;
revoke all on function public.portfolio_video_trim() from public;
grant execute on function public.portfolio_video_trim() to authenticated;

commit;
