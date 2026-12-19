-- Full review: optional skill scores and quick tags, plus the public list shown on the profile.

alter table public.reviews
  add column criteria jsonb not null default '{}'::jsonb,
  add column tags text[] not null default '{}'::text[];

alter table public.reviews
  add constraint reviews_criteria_allowed check (
    jsonb_typeof(criteria) = 'object'
    and criteria - array['qualidade', 'pontualidade', 'comunicacao', 'organizacao'] = '{}'::jsonb
    and coalesce(criteria -> 'qualidade', '1') in ('1', '2', '3', '4', '5')
    and coalesce(criteria -> 'pontualidade', '1') in ('1', '2', '3', '4', '5')
    and coalesce(criteria -> 'comunicacao', '1') in ('1', '2', '3', '4', '5')
    and coalesce(criteria -> 'organizacao', '1') in ('1', '2', '3', '4', '5')
  ),
  add constraint reviews_tags_allowed check (
    cardinality(tags) <= 4
    and tags <@ array['Pontual', 'Bom atendimento', 'Bom acabamento', 'Recomendo']::text[]
  );

-- Public data only: published reviews of completed orders, the reviewer's @username and the
-- service title. The order title and description stay private.
create or replace function public.list_professional_reviews(p_professional_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  with visible as (
    select review.id, review.rating, review.comment, review.criteria, review.tags, review.created_at,
           coalesce('@' || profile.username, 'Cliente') as author,
           service.title as service_title
    from public.reviews review
    join public.orders o on o.id = review.order_id
      and o.professional_id = review.reviewed_user_id
      and o.client_id = review.reviewer_id
    join public.users u on u.id = review.reviewed_user_id and u.status = 'active'
    left join public.user_profiles profile on profile.user_id = review.reviewer_id
    left join public.services service on service.id = o.service_id and service.status = 'active'
    where review.reviewed_user_id = p_professional_id and review.status = 'published'
  )
  select jsonb_build_object(
    'count', (select count(*) from visible),
    'average', (select round(avg(rating), 2) from visible),
    'criteria', coalesce((
      select jsonb_object_agg(key, score)
      from (
        select entry.key, round(avg(entry.value::numeric), 2) as score
        from visible cross join lateral jsonb_each_text(visible.criteria) entry
        group by entry.key
      ) scores
    ), '{}'::jsonb),
    'tags', coalesce((
      select jsonb_agg(jsonb_build_object('tag', tag, 'count', total) order by total desc, tag)
      from (
        select tag, count(*) as total from visible cross join lateral unnest(visible.tags) tag group by tag
      ) totals
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'rating', rating, 'comment', comment, 'criteria', criteria, 'tags', tags,
        'createdAt', created_at, 'author', author, 'serviceTitle', service_title
      ) order by created_at desc)
      from (select * from visible order by created_at desc limit 50) latest
    ), '[]'::jsonb)
  );
$function$;

revoke all on function public.list_professional_reviews(uuid) from public;
grant execute on function public.list_professional_reviews(uuid) to anon, authenticated;
