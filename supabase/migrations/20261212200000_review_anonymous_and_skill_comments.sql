-- Optional comment per skill and anonymous reviews.

alter table public.reviews
  add column criteria_comments jsonb not null default '{}'::jsonb,
  add column anonymous boolean not null default false;

alter table public.reviews
  add constraint reviews_criteria_comments_allowed check (
    jsonb_typeof(criteria_comments) = 'object'
    and criteria_comments - array['qualidade', 'pontualidade', 'comunicacao', 'organizacao'] = '{}'::jsonb
    and not jsonb_path_exists(criteria_comments, '$.* ? (@.type() != "string")')
    and char_length(criteria_comments::text) <= 1500
  );

-- Anonymity has to hold at the table: a direct read would reveal reviewer_id and order_id.
-- Only the author and the moderation roles see an anonymous row; everyone else uses the public list.
alter policy reviews_anon_select on public.reviews
  using (status = 'published' and not anonymous);

alter policy reviews_authenticated_select on public.reviews
  using (
    reviewer_id = (select auth.uid())
    or current_user_role() = any (array['moderator', 'support', 'admin'])
    or (not anonymous and (status = 'published' or reviewed_user_id = (select auth.uid())))
  );

create or replace function public.list_professional_reviews(p_professional_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  with visible as (
    select review.id, review.rating, review.comment, review.criteria, review.criteria_comments, review.tags, review.anonymous,
           -- Anônima: sem nome, sem serviço e só o mês, para não apontar o pedido.
           case when review.anonymous then date_trunc('month', review.created_at) else review.created_at end as created_at,
           case when review.anonymous then 'Anônimo' else coalesce('@' || profile.username, 'Cliente') end as author,
           case when review.anonymous then null else service.title end as service_title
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
        'id', id, 'rating', rating, 'comment', comment, 'criteria', criteria, 'criteriaComments', criteria_comments, 'tags', tags, 'anonymous', anonymous,
        'createdAt', created_at, 'author', author, 'serviceTitle', service_title
      ) order by created_at desc)
      from (select * from visible order by created_at desc limit 50) latest
    ), '[]'::jsonb)
  );
$function$;

create or replace function private.refresh_professional_profile_after_review_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_user_id uuid := case when tg_op = 'DELETE' then old.reviewed_user_id else new.reviewed_user_id end;
begin
  update public.professional_profiles profile
  set reviews_count = totals.reviews_count,
      average_rating = totals.average_rating,
      updated_at = now()
  from (
    select count(*)::integer as reviews_count,
           coalesce(round(avg(review.rating), 2), 0) as average_rating
    from public.reviews review
    join public.orders o on o.id = review.order_id and o.professional_id = review.reviewed_user_id
    where review.reviewed_user_id = v_user_id and review.status = 'published'
  ) totals
  where profile.user_id = v_user_id;

  if tg_op = 'INSERT' and auth.uid() is not null and exists (
    select 1 from public.orders o where o.id = new.order_id and o.professional_id = new.reviewed_user_id
  ) then
    if new.anonymous then
      -- Sem autor e sem ligação com o pedido.
      insert into public.notifications (user_id, type, category, event_key, title, body, data)
      values (new.reviewed_user_id, 'review_received', 'orders', 'review_received:' || gen_random_uuid()::text,
        'Você recebeu uma avaliação', 'Avaliação anônima de ' || new.rating::text || ' de 5 estrelas.', '{}'::jsonb);
      return null;
    end if;
    perform public.create_transaction_notification(
      p_external_id := 'notif_' || replace(gen_random_uuid()::text, '-', ''),
      p_recipient_id := new.reviewed_user_id,
      p_type := 'review_received',
      p_category := 'orders',
      p_title := 'Você recebeu uma avaliação',
      p_body := 'O cliente deu ' || new.rating::text || ' de 5 estrelas.',
      p_event_key := 'review_received:' || new.order_id::text,
      p_target_url := 'mensagens.html?order=' || new.order_id::text,
      p_action_label := 'Ver avaliação',
      p_order_external_id := new.order_id::text,
      p_conversation_external_id := null,
      p_data := '{}'::jsonb
    );
  end if;
  return null;
end;
$function$;

