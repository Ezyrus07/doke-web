-- Leitura pública e segura do perfil do profissional.
-- Hoje public.professional_profiles só pode ser lida pelo dono e por admin/moderação, então um cliente
-- que abre o perfil de um profissional recebe "informações não disponíveis". Esta view expõe só os campos
-- que a página pública mostra, apenas de profissionais ativos. Ficam de fora: documentos, evidência de
-- experiência, aceite de termos e a confirmação de veracidade.
--
-- Rollback:
--   drop view if exists public.public_professional_profile_projection;
begin;

create or replace view public.public_professional_profile_projection
with (security_barrier = true) as
select
  p.user_id,
  p.setup_status,
  p.verification_status,
  nullif(left(btrim(coalesce(p.setup_payload ->> 'mainCategory', '')), 80), '') as main_category,
  nullif(left(btrim(coalesce(p.setup_payload ->> 'otherCategory', '')), 80), '') as other_category,
  nullif(left(btrim(coalesce(p.setup_payload ->> 'specialties', '')), 180), '') as specialties,
  nullif(left(btrim(coalesce(p.setup_payload ->> 'shortBio', '')), 350), '') as short_bio,
  nullif(left(btrim(coalesce(p.setup_payload ->> 'serviceRegion', '')), 140), '') as service_region,
  nullif(left(btrim(coalesce(p.setup_payload ->> 'experienceYears', '')), 60), '') as experience_years,
  p.created_at,
  p.updated_at
from public.professional_profiles p
join public.users u on u.id = p.user_id
where p.setup_status = 'active'
  and u.status = 'active'
  and u.role = 'professional';

revoke all privileges on table public.public_professional_profile_projection from public, anon, authenticated, service_role;
grant select on table public.public_professional_profile_projection to anon, authenticated;

comment on view public.public_professional_profile_projection is
  'Leitura pública, somente leitura, dos campos públicos do perfil de profissionais ativos. Roda com os direitos do dono da view de propósito, para não depender da leitura restrita de professional_profiles.';

commit;
