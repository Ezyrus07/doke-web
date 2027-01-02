-- Vídeo na publicação. A capa fica no caminho principal e o vídeo em "dono/publicação-2",
-- que as regras de leitura, envio e remoção já cobrem.
alter table public.professional_portfolio_posts
  add column has_video boolean not null default false,
  add column video_frame text check (video_frame ~ '^(original|1|0\.8|1\.7778)/[0-9]{1,3}/[0-9]{1,3}$'),
  add constraint portfolio_video_alone check (not has_video or photo_count = 1);

grant insert (has_video, video_frame) on public.professional_portfolio_posts to authenticated;

update storage.buckets
   set file_size_limit = 52428800,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime']
 where id = 'professional-portfolio';
