-- Run on a disposable database with the canonical order migrations installed.
begin;

do $test$
declare
  buyer uuid := gen_random_uuid();
  seller uuid := gen_random_uuid();
  service_id uuid := gen_random_uuid();
  version_id uuid := gen_random_uuid();
  order_row public.orders;
  buyer_email text := buyer::text || '@example.invalid';
  seller_email text := seller::text || '@example.invalid';
  service_ref text := 'meta8-' || service_id::text;
  payload jsonb := '{
    "details":"Trocar a torneira", "quoteAnswers":[{"questionId":"q1","answer":"cozinha"}],
    "status":"pending", "statusLabel":"Rascunho no navegador", "paymentStatus":"pending",
    "proposalAmount":"125,00", "completionStatus":"requested", "amount_cents":12500
  }';
begin
  insert into auth.users(id,email,raw_user_meta_data,created_at,updated_at) values
    (buyer,buyer_email,'{"name":"Buyer Meta 8"}',now(),now()),
    (seller,seller_email,'{"name":"Seller Meta 8"}',now(),now());
  insert into public.users(id,email,role,status,onboarding_status) values
    (buyer,buyer_email,'client','active','completed'),
    (seller,seller_email,'professional','active','completed')
  on conflict(id) do update set role=excluded.role,status='active',onboarding_status='completed';

  insert into public.services(id,professional_id,title,slug,description,price_mode,price_cents,currency,status,
    moderation_status,city,state,external_id)
  values(service_id,seller,'Serviço Meta 8',service_ref,'Serviço sintético de validação local.',
    'fixed',12500,'BRL','published','published','Salvador','BA',service_ref);
  insert into public.service_versions(id,service_id,professional_id,version_number,source,change_class,
    review_status,snapshot,change_summary,submitted_at,reviewed_at,risk_flags,classification_reasons,visibility_action)
  values(version_id,service_id,seller,1,'create','critical','approved','{"title":"Serviço Meta 8","priceValue":125}',
    '{}',now(),now(),'[]','[]','not_public_until_approved');
  perform set_config('doke.service_moderation_apply','on',true);
  update public.services set approved_version_id=version_id,status='published',moderation_status='published' where id=service_id;
  perform set_config('doke.service_moderation_apply','off',true);

  perform set_config('request.jwt.claim.sub',buyer::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',buyer,'role','authenticated')::text,true);
  set local role authenticated;
  select * into order_row from public.create_order_command(service_ref,'Pedido Meta 8',p_metadata=>payload);
  if order_row.status is distinct from 'requested'
      or order_row.metadata ?| array['status','statusLabel','paymentStatus','proposalAmount','completionStatus','amount_cents']
      or order_row.metadata ->> 'details' is distinct from payload ->> 'details'
      or order_row.metadata -> 'quoteAnswers' is distinct from payload -> 'quoteAnswers'
      or order_row.service_version_id is distinct from version_id
      or order_row.metadata #>> '{serviceSnapshot,title}' is distinct from 'Serviço Meta 8' then
    raise exception 'Order request did not separate form data from server authority';
  end if;
  reset role;
end;
$test$;

rollback;
