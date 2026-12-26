-- Exercises the actual opening RPC, recipient access and rollback of invalid opens.
begin;

do $test$
declare
  accounts uuid[];
  recipient uuid;
  ticket uuid;
  staff_ticket uuid;
  notice_count bigint;
  expected_count bigint;
begin
  select array(select id from public.users where status = 'active' and role = 'client' order by id limit 6)
    into accounts;
  if cardinality(accounts) < 6 then raise exception 'expected six local client fixtures'; end if;

  update public.users set role = 'admin' where id = accounts[2];
  update public.users set role = 'moderator' where id = accounts[3];
  update public.users set role = 'support' where id = accounts[4];
  update public.users set role = 'support', status = 'suspended' where id = accounts[5];
  delete from public.support_tickets where user_id in (accounts[1], accounts[2]);

  select count(*) into expected_count from public.users u where private.is_site_staff(u.id);

  perform set_config('request.jwt.claim.sub', accounts[1]::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', accounts[1], 'role', 'authenticated')::text, true);
  set local role authenticated;
  ticket := public.open_support_ticket('account', 'Abertura de teste', 'Mensagem de teste');
  if exists (select 1 from public.notifications where target_url = 'ajuda.html?chamado=' || ticket) then
    raise exception 'requester can see the staff notice';
  end if;

  begin
    perform public.open_support_ticket('account', 'Mensagem inválida', '');
    raise exception 'empty initial message accepted';
  exception when check_violation then
    null;
  end;
  reset role;

  if (select count(*) from public.support_tickets where user_id = accounts[1]) <> 1 then
    raise exception 'invalid opening left a ticket';
  end if;

  select count(*) into notice_count from public.notifications
   where type = 'support_ticket_opened' and target_url = 'ajuda.html?chamado=' || ticket;
  if notice_count <> expected_count or exists (
    select 1 from public.notifications n
     where n.type = 'support_ticket_opened' and n.target_url = 'ajuda.html?chamado=' || ticket
       and (not private.is_site_staff(n.user_id) or n.read_at is not null or n.category <> 'system')
  ) then
    raise exception 'unexpected recipients or notice state';
  end if;

  foreach recipient in array accounts[2:6] loop
    perform set_config('request.jwt.claim.sub', recipient::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', recipient, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into notice_count from public.notifications
     where type = 'support_ticket_opened' and target_url = 'ajuda.html?chamado=' || ticket;
    if recipient = any(accounts[2:4]) then
      if notice_count <> 1 or (public.get_support_ticket(ticket)->>'subject') is distinct from 'Abertura de teste' then
        raise exception 'active staff cannot read their one notice and linked ticket';
      end if;
    elsif notice_count <> 0 then
      raise exception 'ordinary or suspended account received the notice';
    end if;
    reset role;
  end loop;

  perform set_config('request.jwt.claim.sub', accounts[2]::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', accounts[2], 'role', 'authenticated')::text, true);
  set local role authenticated;
  staff_ticket := public.open_support_ticket('other', 'Aberto pela equipe', 'Mensagem de teste');
  reset role;
  if exists (select 1 from public.notifications where user_id = accounts[2] and target_url = 'ajuda.html?chamado=' || staff_ticket)
     or (select count(*) from public.notifications where type = 'support_ticket_opened' and target_url = 'ajuda.html?chamado=' || staff_ticket) <> expected_count - 1 then
    raise exception 'staff opening did not exclude only the requester';
  end if;

  if (select count(*) from public.notifications where type = 'support_ticket_opened' and created_at = now()) <> expected_count * 2 - 1 then
    raise exception 'failed opening or duplicate delivery left unexpected notices';
  end if;
end $test$;

rollback;
