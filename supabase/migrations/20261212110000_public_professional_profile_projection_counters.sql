-- Amplia a leitura pública do perfil do profissional com os contadores reais de trabalhos concluídos e avaliações.
-- A view só ganha colunas no fim (compatível com a versão anterior); o filtro de profissionais ativos não muda.
--
-- Rollback (volta à lista anterior de colunas):
--   create or replace view public.public_professional_profile_projection with (security_barrier = true) as
--   select p.user_id, p.setup_status, p.verification_status, ... (ver 20261212100000) from ...;
--   -- ou simplesmente: drop view public.public_professional_profile_projection; e reaplicar 20261212100000.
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
  p.updated_at,
  p.completed_orders_count,
  p.reviews_count,
  p.average_rating
from public.professional_profiles p
join public.users u on u.id = p.user_id
where p.setup_status = 'active'
  and u.status = 'active'
  and u.role = 'professional';

revoke all privileges on table public.public_professional_profile_projection from public, anon, authenticated, service_role;
grant select on table public.public_professional_profile_projection to anon, authenticated;

commit;
