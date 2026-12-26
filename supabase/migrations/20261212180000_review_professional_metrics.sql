-- The reviews table and its row level security already let a participant of a completed order
-- write one review. This keeps the professional's public average in step and tells them.

alter table public.reviews
  add constraint reviews_comment_length check (comment is null or char_length(comment) <= 1000);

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

revoke all on function private.refresh_professional_profile_after_review_change()
  from public, anon, authenticated, service_role;

create trigger trg_professional_profile_review_metrics
  after insert or update or delete on public.reviews
  for each row execute function private.refresh_professional_profile_after_review_change();
