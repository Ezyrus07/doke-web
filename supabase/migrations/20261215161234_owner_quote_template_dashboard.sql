begin;

create function public.get_owner_quote_template_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null then
    raise exception 'SessÃ£o autenticada obrigatÃ³ria' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'ownerId', owner_id,
    'metrics', coalesce((
      select jsonb_agg(to_jsonb(row_data) order by requests_submitted desc, forms_started desc, template_identity)
      from (
        select professional_id, template_identity, template_id, template_kind, template_source,
          template_label, template_category, applications_count, forms_started, forms_completed,
          requests_submitted, abandoned_count, avg_completion_seconds, avg_submission_seconds,
          completion_rate, submission_rate, completed_to_submission_rate, last_activity_at,
          question_count, sample_service_external_id
        from public.quote_template_conversion_metrics
        where professional_id = owner_id
        order by requests_submitted desc, forms_started desc, template_identity
        limit 50
      ) row_data
    ), '[]'::jsonb),
    'dropoff', coalesce((
      select jsonb_agg(to_jsonb(row_data) order by abandonment_count desc, template_identity, last_question_id)
      from (
        select professional_id, template_identity, template_id, template_label, template_category,
          last_question_id, last_question_label, abandonment_count
        from public.quote_template_question_dropoff
        where professional_id = owner_id
        order by abandonment_count desc, template_identity, last_question_id
        limit 50
      ) row_data
    ), '[]'::jsonb),
    'recommendations', coalesce((
      select jsonb_agg(to_jsonb(row_data) order by priority, forms_started desc, template_identity)
      from (
        select professional_id, template_identity, template_id, template_kind, template_source,
          template_label, template_category, sample_service_external_id, question_count,
          applications_count, forms_started, forms_completed, requests_submitted, abandoned_count,
          completion_rate, submission_rate, completed_to_submission_rate, abandonment_rate,
          benchmark_completion_rate, benchmark_submission_rate, recommended_question_count,
          top_dropoff_question_id, top_dropoff_question_label, top_dropoff_count, top_dropoff_share,
          confidence, recommendation_code, priority, tone, last_activity_at
        from public.quote_template_smart_recommendations
        where professional_id = owner_id
        order by priority, forms_started desc, template_identity
        limit 100
      ) row_data
    ), '[]'::jsonb),
    'benchmarks', coalesce((
      select jsonb_agg(to_jsonb(row_data) order by forms_started desc, template_category)
      from (
        select professional_id, template_category, forms_started, forms_completed, requests_submitted,
          template_count, qualified_template_count, completion_rate, submission_rate,
          avg_question_count, recommended_question_count
        from public.quote_template_category_benchmarks
        where professional_id = owner_id
        order by forms_started desc, template_category
        limit 50
      ) row_data
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_owner_quote_template_dashboard() from public, anon, authenticated, service_role;
grant execute on function public.get_owner_quote_template_dashboard() to authenticated;

notify pgrst, 'reload schema';

commit;

