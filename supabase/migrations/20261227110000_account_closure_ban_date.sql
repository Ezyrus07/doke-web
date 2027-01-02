begin;

-- O serviço de login não lê a data "infinity": o bloqueio da conta excluída vira uma data distante.
do $$ begin
  execute replace(pg_get_functiondef('public.delete_my_account(text)'::regprocedure),
    'banned_until = ''infinity''', 'banned_until = now() + interval ''100 years''');
end $$;

commit;
