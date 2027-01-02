# PERF-001 — Plano de implantação em staging

Projeto: `doke-web-staging` (`zwkczgewzbsorbrjuzpb`). Nada deste plano foi executado. Cada etapa precisa de autorização específica. KBUG-043 continua em HOLD e não faz parte deste pacote.

## Estado observado em 2026-12-10, ~19:10 (somente leitura)

- O projeto estava `RESTARTING`. Nova leitura depois, já respondendo: `edge_function_abuse_guard` está aplicada; as migrations `20261210190000` e `20261210190100` **não** estão.
- O planner de analytics **já está aplicado** (`20261210153723_kontrat_analytics_planner_set_based_optimization`). Não reaplicar. As definições atuais das funções não foram conferidas.
- `search-public-services-v2` v13, publicada em 2026-12-10 12:55, já grava observação e evento em paralelo, mas **não é igual ao código local**:
  - o `_shared/http-security.ts` publicado aceita origem `localhost` por padrão; o local só aceita com `DOKE_ALLOW_LOCAL_ORIGINS=true`;
  - o publicado envia o JWT ao RPC mesmo quando `getUser` o rejeita; o local só envia se o usuário for válido.
- Publicar o código local, portanto, leva endurecimento de CORS e autenticação junto com o ganho de desempenho.

## Gate 0 — pré-checagem (somente leitura)

1. Projeto `ACTIVE_HEALTHY`.
2. Conferir migrations aplicadas e se `145_edge_function_abuse_guard` está presente.
3. ```sql
   select extname from pg_extension where extname = 'pg_cron';
   select count(*), min(updated_at) from private.edge_function_rate_limit_buckets;
   select pg_get_functiondef('public.consume_edge_function_rate_limit_internal(text,uuid,text,integer,integer)'::regprocedure);
   ```
   A definição precisa ser a da migration 145. Se divergir, parar.
4. Secrets da função: definir `DOKE_ALLOW_LOCAL_ORIGINS=true` se o Live Server precisar chamar o staging; incluir em `DOKE_ALLOWED_ORIGINS` (origens exatas, separadas por vírgula) a URL do preview. Uma entrada inválida bloqueia todas as origens de navegador.
5. Guardar a função publicada para rollback, a partir de uma pasta vazia: `supabase functions download search-public-services-v2 --project-ref zwkczgewzbsorbrjuzpb`.

**Não usar `supabase db push`:** ele aplicaria qualquer outra migration pendente. Aplicar uma a uma.

## Ordem de execução

| # | Artefato | Depende de |
|---|---|---|
| 1 | Planner de analytics: **já aplicado**; apenas conferir | — |
| 2 | `supabase/migrations/20261210190000_edge_rate_limit_bucket_retention.sql` | Gate 0 |
| 3 | `supabase/migrations/20261210190100_edge_rate_limit_consume_without_inline_purge.sql` | etapa 2 com uma execução `succeeded` |
| 4 | Edge Function: `supabase functions deploy search-public-services-v2 --project-ref zwkczgewzbsorbrjuzpb --no-verify-jwt` (hoje é `verify_jwt=false`) | secrets do Gate 0 |
| 5 | Preview: `vercel deploy --prebuilt --scope doke1 --cwd Documents/Kontrat-integration-packages/v6-prebuilt-20261210` | origem liberada na etapa 4 |

As etapas 1, 2–3, 4 e 5 são independentes entre si quanto a dados; aplicar separadas mantém cada rollback isolado. A etapa 5 não exige mudança de schema.

## Critérios de aceite

1. **Planner:** a migration `20261210153723` consta como aplicada; nada a executar.
2. **Retenção:** após até 10 minutos, `select private.edge_function_rate_limit_retention_health();` retorna `healthy: true`, `jobActive: true`, `lastRunStatus: "succeeded"`.
3. **Consume:** rodar `supabase/tests/014_*.sql` e `031_*.sql` (ambos terminam em `rollback`). O 031 apaga em transação os buckets expirados existentes e desfaz ao final.
4. **Busca:** resposta 200 com itens; origem não listada recebe 403; uma linha de observação e um evento `search.executed` por busca; sem `DOKE_SEARCH_OBSERVABILITY_WRITE_FAILED` nos logs.
5. **Preview:** home, resultados e detalhe sem erro novo no console. Logado como cliente, abrir um anúncio de outro profissional grava uma linha `view` em `service_metric_events`; recarregar no mesmo dia responde 409 e não cria outra linha.

## Rollback

| Etapa | Como desfazer |
|---|---|
| 1 | Só se houver defeito, com autorização: `analytics-planner-rollback.sql` |
| 3 | Reexecutar o bloco `create or replace function public.consume_edge_function_rate_limit_internal` da migration 145 |
| 2 | Somente depois de desfazer a 3: `select cron.unschedule('doke-edge-rate-limit-bucket-retention');` e `drop function private.purge_edge_function_rate_limit_buckets(integer); drop function private.edge_function_rate_limit_retention_health();` |
| 4 | Publicar a cópia baixada no Gate 0, com `--no-verify-jwt` |
| 5 | Continuar usando a URL do preview anterior; um preview não altera produção |

Linhas apagadas pela retenção não voltam; são contadores com mais de dois dias, sem uso pelo limitador.

## Retenção dos buckets — decisões

- **Janela:** dois dias, a mesma de antes. A maior janela do limitador é de um dia.
- **Frequência e lote:** a cada 10 minutos, um lote de até 5.000 (capacidade de 720 mil por dia).
- **Contenção:** `for update skip locked` e `lock_timeout` de 1s; o lote usa o índice de `updated_at`.
- **Custo:** usa o `pg_cron` já existente, sem Edge Function nem serviço novo. Medido localmente com 112 mil linhas: cerca de 6 ms por lote.
- **Monitoramento:** `private.edge_function_rate_limit_retention_health()`; `healthy` fica falso com job inativo, última execução com falha ou bucket vencido há mais de uma hora.
- **Recuperação:** a execução seguinte retoma sozinha. Para acúmulo grande, repetir `select private.purge_edge_function_rate_limit_buckets(20000);` até retornar 0.
- **Não coberto:** não há alerta automático; a consulta de saúde é manual. `cron.job_run_details` cresce com os jobs e não é limpo por este pacote.

## Fora do escopo deste preview

O prebuilt contém somente arquivos estáticos, como o anterior. `api/staging-gateway.js` não está incluído.
