-- Sino: avisa a outra pessoa sobre o horário sugerido ou aceito e sobre o pedido de foto.
create or replace function private.notify_order_step(p_order uuid, p_to uuid, p_type text, p_title text, p_body text)
returns void language sql security definer set search_path = ''
as $$
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label, order_id)
  values (p_to, (select auth.uid()), p_type, 'orders', p_title, p_body, 'pedidos.html?order=' || p_order, 'Ver pedido', p_order);
$$;
revoke all on function private.notify_order_step(uuid, uuid, text, text, text) from public, anon, authenticated;

create or replace function private.notify_order_visit()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_other uuid;
  v_when text := to_char(new.starts_at at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI');
begin
  select case when o.client_id = (select auth.uid()) then o.professional_id else o.client_id end
    into v_other from public.orders o
    where o.id = new.order_id and (select auth.uid()) in (o.client_id, o.professional_id);
  if v_other is null then return null; end if;
  if new.accepted_at is null then
    perform private.notify_order_step(new.order_id, v_other, 'visit_proposed', 'Horário sugerido', 'Sugestão para ' || v_when || '. Responda no pedido.');
  else
    perform private.notify_order_step(new.order_id, v_other, 'visit_accepted', 'Horário combinado', 'Ficou para ' || v_when || '.');
  end if;
  return null;
end $$;
revoke all on function private.notify_order_visit() from public, anon, authenticated;
drop trigger if exists order_visit_times_notify on public.order_visit_times;
create trigger order_visit_times_notify after insert or update on public.order_visit_times
  for each row execute function private.notify_order_visit();

create or replace function private.notify_portfolio_consent()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'requested' then
    perform private.notify_order_step(new.order_id, new.client_id, 'portfolio_photo_requested', 'Pedido de foto', 'O profissional quer mostrar a foto do serviço no portfólio.');
  elsif new.status = 'allowed' then
    perform private.notify_order_step(new.order_id, new.professional_id, 'portfolio_photo_allowed', 'Foto autorizada', 'Você já pode publicar a foto no portfólio.');
  end if;
  return null;
end $$;
revoke all on function private.notify_portfolio_consent() from public, anon, authenticated;
drop trigger if exists portfolio_consents_notify on public.portfolio_consents;
create trigger portfolio_consents_notify after insert or update of status on public.portfolio_consents
  for each row execute function private.notify_portfolio_consent();
