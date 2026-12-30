# Doke — Matriz de Conclusão dos Domínios

Este é o mapa operacional obrigatório para concluir a lógica da Doke. Ele cruza o código ativo, os contratos/testes existentes e um snapshot do Supabase de staging. Não substitui os contratos de cada domínio; determina **ordem, maturidade, autoridade, bloqueadores e gate de saída**.

## Resumo executivo

- Domínios/programas mapeados: **23**.
- Fluxos críticos mapeados: **15**.
- Maturidade média atual: **2.91/6**.
- Bloqueadores críticos explícitos: **12**.
- Domínios prontos para produção: **0**.
- Runtime padrão: dados **mock**, auth **supabase**, rede **desativada**.

A leitura correta é: a Doke possui fundações e canários avançados, especialmente em pedidos e operação, mas o produto público ainda é **híbrido/mock por padrão** e a superfície de segurança bloqueia promoção para produção.

## Snapshot real do staging

Observado em `2026-07-23T13:29:46.102113+00:00` no projeto `zwkczgewzbsorbrjuzpb`.

| Indicador | Valor |
| --- | ---: |
| Tabelas públicas | 45 |
| Tabelas públicas sem RLS | 0 |
| Tabelas com RLS sem policies | 0 |
| Funções SECURITY DEFINER | 134 |
| SECURITY DEFINER executáveis por anon | 0 |
| SECURITY DEFINER executáveis por authenticated | 7 |
| Tabelas no Realtime | 1 |
| Edge Functions ativas | 8 |
| Crons operacionais ativos | 5 |

### Dívida de RLS que bloqueia produção

.

RLS habilitado, mas sem policy: .

## Escala de maturidade

| Nível | Significado | Quantidade |
| ---: | --- | ---: |
| 0 | not started | 1 |
| 1 | foundation only | 2 |
| 2 | local functional | 4 |
| 3 | staging canary or hybrid | 7 |
| 4 | staging operational | 9 |
| 5 | private beta ready | 0 |
| 6 | production ready | 0 |

## Visão geral dos domínios

| Ordem | ID | Domínio | Maturidade | UI atual | Autoridade server-side | Evidência | Segurança | Produção |
| ---: | --- | --- | ---: | --- | --- | --- | --- | --- |
| 1 | GOV-001 | Governança, arquitetura e comando central | 4/6 | hybrid | canonical | staging operational | partial | candidate |
| 2 | SEC-001 | Segurança, RLS, grants e autoridade dos dados | 4/6 | hybrid | canonical | staging operational | partial | blocked |
| 3 | AUTH-001 | Autenticação, sessão e identidade | 4/6 | remote | canonical | staging operational | partial | blocked |
| 4 | PROF-001 | Perfis, onboarding profissional e KYC | 4/6 | remote | canonical | staging operational | blocked | blocked |
| 5 | CAT-001 | Catálogo, publicação e moderação de serviços | 4/6 | remote | canonical | staging operational | partial | blocked |
| 6 | SEARCH-001 | Busca, descoberta, favoritos e ranking | 4/6 | hybrid | canonical | staging operational | partial | blocked |
| 7 | ORD-001 | Orçamentos, propostas e ciclo de pedidos | 4/6 | hybrid | canonical | staging operational | partial | blocked |
| 8 | SCHED-001 | Agenda, disponibilidade e execução do serviço | 3/6 | local | partial | staging canary | partial | blocked |
| 9 | MSG-001 | Mensagens, conversas, presença e anexos | 3/6 | hybrid | partial | staging canary | partial | blocked |
| 10 | NTF-001 | Notificações, e-mail e push | 3/6 | hybrid | partial | staging canary | blocked | blocked |
| 11 | PAY-001 | Pagamentos, cobrança, escrow e webhooks | 2/6 | local | contract only | local e2e | blocked | blocked |
| 12 | WAL-001 | Carteira, recebíveis, saldo e saques | 3/6 | hybrid | partial | staging canary | blocked | blocked |
| 13 | DSP-001 | Cancelamentos, reembolsos, disputas e chargebacks | 2/6 | hybrid | partial | staging canary | blocked | blocked |
| 14 | REP-001 | Avaliações, reputação e recompra | 3/6 | hybrid | partial | staging canary | partial | blocked |
| 15 | COM-001 | Comunidades, membros e moderação social | 3/6 | hybrid | partial | staging canary | partial | blocked |
| 16 | CONTENT-001 | Workers, publicações, mídia e feed social | 2/6 | local | contract only | local e2e | blocked | blocked |
| 17 | ADM-001 | Administração, suporte e moderação | 4/6 | hybrid | canonical | staging operational | partial | blocked |
| 18 | REL-001 | Observabilidade, incidentes, SLOs e proteção de mudanças | 4/6 | remote | canonical | staging operational | passed | candidate |
| 19 | ANA-001 | Analytics, funil e economia do marketplace | 2/6 | hybrid | partial | local e2e | partial | blocked |
| 20 | LEGAL-001 | Jurídico, privacidade, confiança e políticas comerciais | 1/6 | local | none | absent | blocked | blocked |
| 21 | WEB-001 | Fechamento do web, acessibilidade e performance | 3/6 | hybrid | partial | local e2e | partial | blocked |
| 22 | APP-001 | Aplicativos Android e iOS | 0/6 | local | none | absent | blocked | blocked |
| 23 | BETA-001 | Beta fechado, operação regional e lançamento | 1/6 | local | contract only | static contract | blocked | blocked |

## Ordem técnica obrigatória

1. **SEC-001** — Segurança, RLS, grants e autoridade dos dados.
2. **AUTH-001** — Autenticação, sessão e identidade.
3. **PROF-001** — Perfis, onboarding profissional e KYC.
4. **CAT-001** — Catálogo, publicação e moderação de serviços.
5. **SEARCH-001** — Busca, descoberta, favoritos e ranking.
6. **ORD-001** — Orçamentos, propostas e ciclo de pedidos.
7. **MSG-001** — Mensagens, conversas, presença e anexos.
8. **PAY-001** — Pagamentos, cobrança, escrow e webhooks.
9. **WAL-001** — Carteira, recebíveis, saldo e saques.
10. **DSP-001** — Cancelamentos, reembolsos, disputas e chargebacks.
11. **REP-001** — Avaliações, reputação e recompra.
12. **COM-001** — Comunidades, membros e moderação social.
13. **ADM-001** — Administração, suporte e moderação.
14. **ANA-001** — Analytics, funil e economia do marketplace.
15. **WEB-001** — Fechamento do web, acessibilidade e performance.
16. **APP-001** — Aplicativos Android e iOS.
17. **BETA-001** — Beta fechado, operação regional e lançamento.

A ordem pode receber sublotes internos, mas nenhum domínio pode ser promovido ignorando suas dependências ou seu gate de saída.

## Fluxos críticos ponta a ponta

| ID | Fluxo | Estado | Owner | Etapas | Bloqueadores |
| --- | --- | --- | --- | --- | --- |
| FLOW-01 | Descoberta pública | hybrid | SEARCH-001 | home → search → results → service_detail |  |
| FLOW-02 | Cadastro, login e onboarding | staging canary | AUTH-001 | register → verify_contact → session → profile_materialization → onboarding |  |
| FLOW-03 | Tornar-se profissional e KYC | staging operational | PROF-001 | profile_setup → document_upload → submit → admin_review → decision → role_activation | PROF-B04, PROF-B05 |
| FLOW-04 | Publicar serviço | hybrid | CAT-001 | draft → media → quote_template → submit_review → moderation → publish → edit_version |  |
| FLOW-05 | Solicitar orçamento e criar pedido | staging operational | ORD-001 | service_snapshot → questionnaire → request → outbox_event → professional_notification | ORD-B02 |
| FLOW-06 | Aceite, proposta e agenda | hybrid | ORD-001 | accept → proposal → client_approval → schedule_hold → confirmation |  |
| FLOW-07 | Conversa transacional | hybrid | MSG-001 | conversation → message → attachment → read_state → realtime → notification | MSG-B02, MSG-B03 |
| FLOW-08 | Pagamento, retenção e liberação | blocked | PAY-001 | charge → provider_checkout → signed_webhook → ledger → receivable → release | PAY-B01, PAY-B03, PAY-B04 |
| FLOW-09 | Cancelamento, reembolso e disputa | blocked | DSP-001 | eligibility → cancel → refund → dispute → evidence → decision → appeal | DSP-B01, DSP-B03 |
| FLOW-10 | Carteira e saque | hybrid | WAL-001 | pending_balance → available_balance → bank_account → withdraw_request → approval → provider_transfer → reconciliation | WAL-B02, WAL-B03 |
| FLOW-11 | Avaliação e recompra | local | REP-001 | eligibility → review → moderation → reputation → rehire | REP-B02, REP-B03 |
| FLOW-12 | Comunidade e conteúdo | hybrid | COM-001 | discover → join_or_request → role → post_or_message → report → sanction → appeal | COM-B02, COM-B03, COM-B04 |
| FLOW-13 | Operação administrativa | staging canary | ADM-001 | queue → case → decision → audit → dual_control → notification | ADM-B03 |
| FLOW-14 | Incidente e proteção de mudança | staging operational | REL-001 | health → alert → acknowledge → runbook → recovery → post_incident → error_budget → change_gate | REL-B01, REL-B02 |
| FLOW-15 | Beta fechado e lançamento | blocked | BETA-001 | security_gate → legal_gate → real_e2e → operator_rehearsal → go_no_go → regional_beta → scale_review | BETA-B01, BETA-B02, BETA-B03 |

## Detalhamento por domínio

### GOV-001 — Governança, arquitetura e comando central

**Objetivo:** Manter uma única base oficial, contratos vivos, gates verificáveis e rastreabilidade de mudanças.

**Estado:** maturidade 4/6; UI hybrid; servidor canonical; staging staging operational; segurança partial; produção candidate.

**Evidência estática observada:** 1483 arquivos no escopo; 379 referências a localStorage; 93 a sessionStorage; 615 referências mock; 297 referências de rede/Supabase; 47 marcadores de implementação pendente.

**Evidências:**
- The machine-readable domain completion matrix and generated living document are active and drift-audited.
- Error budgets and change protection are active in staging.
- Cumulative ZIP and changed-only delivery workflow exists.

**Bloqueadores:**
- **GOV-B02 · MEDIUM · quality_gate:** Global governance audit is blocked by the pre-existing noncanonical Home button account-onboarding__change. _(Fase 0)_

**Próximas ações:**
- Keep this matrix synchronized after every domain, migration, grant, realtime, storage or Edge Function change.
- Resolve the Home button governance failure.
- Define release provenance and authorized migration-origin policy.

**Gate de saída:**
- Every active page, critical flow, data table and server action is mapped.
- Matrix audit passes without drift.
- Release and migration origin policy is documented and enforced.

### SEC-001 — Segurança, RLS, grants e autoridade dos dados

**Objetivo:** Close exposed database and RPC surfaces before expanding real writes or onboarding external users.

**Estado:** maturidade 4/6; UI hybrid; servidor canonical; staging staging operational; segurança partial; produção blocked.

**Evidência estática observada:** 526 arquivos no escopo; 0 referências a localStorage; 0 a sessionStorage; 0 referências mock; 5 referências de rede/Supabase; 13 marcadores de implementação pendente.

**Tabelas/autoridades de dados:** `users`, `user_profiles`, `client_profiles`, `audit_logs`, `availability_slots`, `budgets`, `communities`, `community_members`, `community_posts`, `favorites`, `message_attachments`, `reports`, `reviews`, `service_categories`, `verification_events`.

**Edge Functions:** `financial-operations`, `service-moderation-operations`, `self-service-operations`, `professional-verification-operations`, `staging-finance-sandbox`, `order-event-operations`, `quote-template-ai`.

**Evidências:**
- Private operational tables are not readable by anon or authenticated.
- No PostgreSQL descartável, a view pública real de perfil profissional retornou somente o perfil profissional ativo publicado, sem campo privado, perfil rascunho, inativo ou cliente. Duas sessões autenticadas e anon leram a mesma projeção pública. A fixture permitiu leitura da tabela privada apenas ao titular. O RPC real de métricas rejeitou anon e devolveu, em cada uma das quatro projeções sintéticas, somente registros do usuário autenticado. A aprovação de proposta, a transição de pedidos e a liquidação administrativa também tiveram checagens de autorização em banco local. Isso não altera o advisor remoto nem certifica todos os RPCs.
- users now exposes only the authenticated caller own account row; anon has no table access.
- user_profiles is explicitly public-read and has no browser DML grants.
- Forged user_metadata role claims are ignored, stripped and replaced by app_metadata projected from public.users.
- Identity and KYC RPCs are no longer executable by anon; client attempts against admin verification RPCs return ADMIN_REQUIRED.
- professional_profiles, professional_identity_verifications and verification_events now expose read-only owner/reviewer RLS with no browser DML grants.
- Reviewer queue, detail, claim and decision operations moved behind the JWT-protected professional-verification-operations Edge Function.
- KYC evidence paths are owner-scoped, private and immutable while submitted, under review or verified.
- Professional promotion updates public.users and app_metadata without persisting role claims in user_metadata.
- client_profiles is now a private server-owned metrics authority: authenticated users read only their own row and cannot insert, update or delete directly.
- client_profile_public_summaries exposes only completed order count, aggregate rating, review count and update time; no contact, KYC, risk or administrative fields are present.
- Client metrics are recalculated from completed orders and published reviews through private SECURITY DEFINER functions with pg_catalog search_path and revoked browser execution.
- Fourteen remote persona canaries passed under rollback, including anon denial, cross-account denial, forged metadata resistance, service-role reconciliation, suspension cleanup and deletion consistency.
- Financial authority tables now expose no anon grants; authenticated sessions receive SELECT-only participant projections and service_role receives CRUD without TRUNCATE, REFERENCES or TRIGGER.
- Legacy idempotency, payment materialization, receivable creation/release and direct operator-resolution RPCs are no longer executable by public, anon, authenticated or service_role.
- Four self-service financial RPCs remain explicitly authenticated and revalidate active canonical roles from public.users; forged JWT metadata cannot elevate financial authority.
- Support/admin financial decisions now pass through financial-operations version 1 with verify_jwt enabled and service-role-only internal RPCs that revalidate the canonical actor.
- Twenty-six remote financial persona and mutation canaries passed in one rolled-back transaction, including withdrawal idempotency, dispute lifecycle, direct-DML denial and operator separation.
- All 45 public tables now have RLS enabled; the security advisor reports zero rls_disabled_in_public findings.
- Notifications are authenticated-only with recipient RLS, column-scoped state updates, safe search_path and immutable idempotency context.
- audit_logs, categories, favorites, availability, reviews, budgets, message attachments, reports and community tables now use explicit least-privilege grants and persona RLS.
- service-media no longer exposes a broad storage listing policy; owner operations are folder- and identity-scoped while public object delivery remains bucket-native.
- Community ownership is canonical through communities.owner_id plus an owner-membership trigger; self-elevation and owner-row downgrade/deletion are denied.
- The public client summary RPC now runs as SECURITY INVOKER and remains readable through the RLS-protected public projection.
- Six privileged service-moderation operations moved behind service-moderation-operations v1 with verify_jwt enabled and service-role-only wrappers.
- Foreign-key coverage, RLS initplan and duplicate permissive-policy advisor findings were eliminated without removing low-usage indexes from an empty staging dataset.
- Eighty-one remote persona and mutation assertions passed with rollback across notifications, public data, communities, moderation, catalog ownership, messaging and RLS regression.
- No existing service quote template has a professional_id that diverges from its canonical service owner.
- All fourteen authenticated SECURITY DEFINER self-service RPCs are no longer executable by anon or authenticated; they are server-only and retain pg_catalog search_path.
- The JWT-protected self-service-operations Edge Function derives the actor from auth.getUser and invokes a service-role-only dispatcher; actor identity is never accepted from the request body.
- The dispatcher reconstructs auth.uid for the existing hardened domain implementations and rejects operations outside a fourteen-action allowlist.
- Five new remote dispatcher assertions passed with rollback; the cumulative SEC-001 remote assertion count is 121.
- The Supabase security advisor now reports only leaked-password protection disabled; authenticated SECURITY DEFINER warnings were eliminated.
- Twenty-two focused local validation groups passed with zero new failures; two unrelated failures were reproduced unchanged in the pristine baseline.
- Source files for migrations 110-134, the service-moderation-operations Edge Function, SQL validations and contract tests were recovered byte-for-byte from the prior validated public-data-authority delivery; the published SHA-256 manifest was verified. This recovery is packaged for review but is not Git-authoritative until committed and validated in CI.
- SEC-B08 was closed after the checksum-proven migrations 110-134 and service-moderation sources were committed at d0ae2657, the GitHub quality gates passed on that SHA, and the matching migration names plus service-moderation-operations v2 were observed read-only in staging.
- The platform-default ACL validation passed remotely: 45 public tables, zero without RLS, zero without policies, zero supabase_admin-owned public relations or sequences, and zero browser sequence grants. SEC-B07 is now an operational post-creation control rather than an existing-object exposure.
- The deployed quote-template-ai v6 contained shared.ts and recommendations.ts that were absent from Git; both sources were recovered from the active deployment and audit:edge-function-source-closure now fails on missing or boundary-escaping relative imports.
- SEC-B09 is closed: one shared HTTP security boundary is deployed across all seven authenticated browser-facing Edge Functions with explicit origin allowlisting, controlled loopback support, payload/content-type validation, no-store/security headers, correlation IDs and durable actor/action rate limiting.
- Migration 145 and SQL validation 014 proved the private rate-limit authority, restricted grants, safe search_path and threshold enforcement; the real staging HTTP canary passed 49 of 49 boundary cases across the seven hardened functions.
- SEC-B05 remains the only SEC-001 blocker: leaked-password protection is unavailable on the current Supabase plan and remains tracked as a paid-plan launch dependency rather than a falsely completed control.
- The message UPDATE guard proposed at PR #566 restricts authenticated column updates to status/body and validates effective role plus auth.uid(); it remains an unapplied repository proposal according to docs/validation/MSG-A05-FORWARD-ONLY-RECONCILIATION-20261025.md. Existing security certifications do not certify this proposal on hosted staging.

**Bloqueadores:**
- **SEC-B05 · HIGH · auth:** Leaked password protection is disabled in Supabase Auth. _(Fase 1)_

**Próximas ações:**
- Keep SEC-B05 tracked under the paid-plan launch dependency and enable leaked-password protection only after an authorized Supabase plan upgrade.
- Keep the shared HTTP security boundary, migration 145, validation 014, source-closure audit and seven-function staging HTTP canary cumulative in security regression gates.
- Run supabase/tests/013_platform_default_acl_validation.sql after any migration or platform feature creates a public object.
- Keep message column grants, participant RLS, effective database role, JWT actor binding and service-role-only attachment operations in the P31 isolated regression gate; do not convert supplied Storage metadata or green HOLD CI into hosted security certification.

**Gate de saída:**
- No public table requiring protection remains without RLS and policies.
- No internal SECURITY DEFINER RPC is callable by anon or generic authenticated users.
- Negative tests pass for client, professional, support, moderator and admin.
- Security advisors have no unresolved critical errors attributable to the core surface.

### AUTH-001 — Autenticação, sessão e identidade

**Objetivo:** Provide one Supabase-owned identity and session authority across every page while keeping externally blocked contact and paid security controls explicit.

**Estado:** maturidade 4/6; UI remote; servidor canonical; staging staging operational; segurança partial; produção blocked.

**Evidência estática observada:** 32 arquivos no escopo; 34 referências a localStorage; 2 a sessionStorage; 35 referências mock; 29 referências de rede/Supabase; 2 marcadores de implementação pendente.

**Páginas:** `auth/login.html`, `auth/cadastro.html`, `auth/esqueci-senha.html`.

**Tabelas/autoridades de dados:** `users`, `user_profiles`, `client_profiles`, `professional_profiles`, `professional_identity_verifications`.

**Edge Functions:** `self-service-operations`, `professional-verification-operations`.

**Evidências:**
- Supabase is the only active browser authentication provider; provider selection by query, window config or localStorage is retired.
- AUTH-A03 through AUTH-A06 validate fail-closed route guards, registration, recovery, refresh, reauthentication and logout.
- AUTH-A08 through AUTH-A10 physically retire local/mock browser auth and the historical /auth adapter.
- AUTH-A11 reconciles profile, settings and onboarding through server-side self-service operations.
- AUTH-A12 retires all remaining local credential, identity, onboarding and professional role/reviewer mutation authority.
- AUTH-A13 reconciles the machine-readable matrix and adds a permanent domain-closure regression audit.
- Quality, blocking E2E, 105 visual guards, staging Edge canary and Diagnostic have validated the Supabase-only runtime.

**Bloqueadores:**
- **AUTH-EXT-MAIL-001 · HIGH · external_mail_provider:** Verified e-mail change and real transactional e-mail canaries remain blocked until MAIL-001 provider, redirect and deliverability configuration are approved. _(Pre-launch)_
- **AUTH-EXT-SMS-001 · MEDIUM · external_sms_provider:** Verified phone change remains intentionally unavailable until an SMS provider and cost policy are configured. _(Pre-launch)_
- **AUTH-EXT-PAID-001 · HIGH · paid_plan_security:** Supabase leaked-password protection requires a paid plan and remains tracked by PAID-001 / SEC-B05. _(Pre-launch)_

**Próximas ações:**
- Proceed with PROF-001 as the next core engineering domain without declaring AUTH-001 production-ready.
- Execute AUTH-A07 only after MAIL-001 has controlled mailboxes, redirect policy and deliverability capacity.
- Keep phone change unavailable until an SMS provider and cost policy are approved.
- Enable and validate leaked-password protection after the Supabase plan upgrade.

**Gate de saída:**
- All protected pages derive identity from the canonical Supabase session.
- No browser route can select or fall back to mock/local authentication.
- Session refresh, recovery, reauthentication and logout remain E2E validated.
- No access token or refresh token enters the Doke public session snapshot.
- External e-mail, SMS and paid-plan blockers remain explicit until real provider evidence closes them.

### PROF-001 — Perfis, onboarding profissional e KYC

**Objetivo:** Materialize trustworthy client and professional profiles, verification evidence and role transitions.

**Estado:** maturidade 4/6; UI remote; servidor canonical; staging staging operational; segurança blocked; produção blocked.

**Evidência estática observada:** 25 arquivos no escopo; 0 referências a localStorage; 0 a sessionStorage; 0 referências mock; 42 referências de rede/Supabase; 1 marcadores de implementação pendente.

**Páginas:** `meu-perfil.html`, `perfil.html`, `perfil-cliente.html`, `perfil-profissional.html`, `tornar-profissional.html`, `verificacao-profissional.html`, `admin-verificacao.html`.

**Tabelas/autoridades de dados:** `client_profiles`, `professional_profiles`, `professional_identity_verifications`, `verification_events`.

**Edge Functions:** `professional-verification-operations`.

**Evidências:**
- Professional profile setup, active edits, KYC records, drafts and binary evidence are server-authoritative for Supabase sessions.
- Browser-persistent professional profile, KYC record, KYC draft and IndexedDB evidence authorities are retired; non-UUID fixtures are memory-only.
- KYC RPCs are not executable by anon; applicant and reviewer operations pass through authenticated server boundaries.
- Professional KYC draft, signed-intent upload, submission, review, rejection, reopening and approval are operational in staging.
- Binary evidence uses database-generated locked upload intents, signed upload tokens and one-time server-side consumption.
- Reviewer operations require an independently authenticated admin/moderator Edge Function context.
- Role promotion is atomic, idempotent and synchronized through public.users to app_metadata.
- Client operational metrics and public reputation remain separated into private and aggregate-only authorities.
- The three KYC Storage references recorded by PR #566 concern professional-verification-media; textual bucket separation does not prove signed-URL or behavioral noninterference. The supplied 2026-10-25 Storage observations concern zwkczgewzbsorbrjuzpb, whereas P31-020 hardening concerns bqmmbopwfgwffkbtheab; their certifications are not interchangeable.

**Bloqueadores:**
- **PROF-B04 · HIGH · external_policy:** Final KYC rules, document retention and legal verification provider are not approved. _(Fase 2)_
- **PROF-B05 · HIGH · storage_policy:** Legacy owner-prefix Storage write policies remain because storage.objects is owned by the managed supabase_storage_admin role; the new signed-intent submission flow no longer trusts them. _(Fase 1)_

**Próximas ações:**
- Remove legacy owner-prefix KYC Storage policies through the managed Storage policy authority and add upload cleanup/retention.
- Define final KYC policy, document retention, rejection, appeal and legal verification provider rules.
- Keep PROF-A02, PROF-A03, PROF-A04 and PROF-B03 retirement gates cumulative while resolving external blockers.
- Reconcile the historical PROF-B05 entry with the separate PR #489 checkpoint de8d7fea5dc56d309b94b90f0c67ed5fc366a10c and environment-specific evidence before changing its status. Preserve PROF-B04 and all KYC authorities while testing legitimate/outsider signed URLs and cross-bucket isolation in an authorized synthetic replica.

**Gate de saída:**
- A professional can complete, submit, be reviewed and receive a decision across devices.
- Documents are private and access-audited.
- Role promotion is server-authoritative and idempotent.
- Rejected applications can be corrected and resubmitted safely.

### CAT-001 — Catálogo, publicação e moderação de serviços

**Objetivo:** Make service creation, versioning, moderation, publication and edits server-authoritative.

**Estado:** maturidade 4/6; UI remote; servidor canonical; staging staging operational; segurança partial; produção blocked.

**Evidência estática observada:** 28 arquivos no escopo; 4 referências a localStorage; 5 a sessionStorage; 0 referências mock; 55 referências de rede/Supabase; 0 marcadores de implementação pendente.

**Páginas:** `anunciar-servico.html`, `detalhe-anuncio.html`, `admin-anuncio-revisao.html`, `inicio.html`, `resultados.html`.

**Tabelas/autoridades de dados:** `services`, `service_versions`, `service_media`, `service_categories`, `service_moderation_events`, `service_quote_templates`, `service_quote_questions`.

**Edge Functions:** `quote-template-ai`, `service-moderation-operations`, `self-service-operations`.

**Evidências:**
- Reconstrução de 2026-12-16 em uma segunda instância descartável, com zero tabelas no schema public no início. A cadeia chegou a 130 após antecipar somente a definição existente de 096 para a dependência de 032. Das cinco assinaturas exigidas por 130, quatro existiam e faltava `public.list_service_moderation_history(uuid,text)`. Os commits locais 470cd1b1, 81ee8918 e d0ae2657 e os arquivos históricos acessíveis confirmam chamadas ou alterações, sem localizar a definição. O manifesto SEC-001 referencia o ZIP histórico `doke-web-security-public-data-authority-changed(1).zip`, ausente das localizações pesquisadas. Reconstrução integral bloqueada.
- Em instância Supabase isolada com PostgreSQL 17, a reaplicação do histórico encontrou a dependência de 032 de um helper definido em 096. Aplicar 096 primeiro permitiu avançar até 130, que exige `public.list_service_moderation_history(uuid,text)`. Nenhuma migração no checkout b5fee317 cria essa assinatura. Chrome autenticou cliente e profissional em contextos separados. A busca em Resultados não foi validada com anúncio persistido.
- Supabase service repository, version moderation and admin review exist.
- AI template generation is isolated behind an Edge Function.
- service_categories is RLS-protected and public reads expose active rows only.
- service-media listing policy is closed and owner storage mutations are identity-scoped.
- Admin/moderator review actions execute through a JWT-protected Edge Function; direct privileged RPCs are no longer browser-callable.
- Template writes require canonical professional role and ownership of the linked service; staging has zero ownership mismatches.
- CAT-A01 preserves the historical authority baseline and remains a cumulative regression gate.
- CAT-A02 retires doke.services.local.v1: real and UUID subjects fail closed, while non-UUID fixtures remain runtime-only memory.
- CAT-A03 routes approved-content edits through versioned review, routes pause/reactivate/archive through an owner-only self-service operation, and revokes generic browser writes to services.
- CAT-A03 code candidate routes owner content edits through versioned review and pause, reactivate and archive through an explicit owner-only server operation; staging application remains pending.
- CAT-A03 complete in staging: migration 20260727195302, self-service-operations v7, SQL 018, Quality #992, blocking E2E, 105 guards, Canary #714 and Diagnostic #736 succeeded.
- CAT-A04 complete: immutable signed uploads and reference-safe cleanup validated on 09e77e5236d2bc0c820d73768f0161f326adeefe.
- CAT-B04 complete: approved service versions and historical order snapshots are immutable on 09e77e5236d2bc0c820d73768f0161f326adeefe.
- CAT-A05 complete: Quality #1237, blocking E2E, 105 guards, Canary #806 and Diagnostic #901 converged on one stable head.

**Bloqueadores:**
- Nenhum.

**Próximas ações:**
- Proceed with SEARCH-001 as the next mandatory engineering domain.
- Keep all CAT-001 authority and lifecycle audits cumulative in Quality.
- Keep production blocked until the global security and launch gates are satisfied.

**Gate de saída:**
- Create, submit, moderate, publish, edit, pause and archive work remotely.
- Public catalog shows only approved eligible versions.
- Media upload validation and deletion are server-enforced.
- Order snapshots are immutable.

### SEARCH-001 — Busca, descoberta, favoritos e ranking

**Objetivo:** Return eligible services with scalable server-side filtering, ranking and pagination while keeping non-service discovery modes explicitly separate.

**Estado:** maturidade 4/6; UI hybrid; servidor canonical; staging staging operational; segurança partial; produção blocked.

**Evidência estática observada:** 531 arquivos no escopo; 0 referências a localStorage; 0 a sessionStorage; 3 referências mock; 23 referências de rede/Supabase; 14 marcadores de implementação pendente.

**Páginas:** `inicio.html`, `resultados.html`, `detalhe-anuncio.html`.

**Tabelas/autoridades de dados:** `services`, `service_categories`, `favorites`, `service_metric_events`.

**Edge Functions:** `search-public-services-v2`, `search-guide-ai`.

**Evidências:**
- SEARCH-A01 through SEARCH-A03 established authority boundaries and canonical identity-scoped favorites across discovery surfaces.
- SEARCH-A04 and SEARCH-A05 installed and activated bounded server-side service filtering, approved-snapshot eligibility, opaque pagination and fail-closed result rendering.
- SEARCH-A06 through SEARCH-A08 installed immutable ranking versions, bounded anti-manipulation signals, search-rank-v0 rollback and a version-bound public RPC v2 without exposing score internals.
- SEARCH-A09 installed privacy-preserving server-authoritative latency, error, cursor, zero-result and ranking-version observability through the JWT-protected search-public-services-v2 Edge proxy.
- SEARCH-A10 activated Edge v2 in the staging browser under search-rank-v0, proved no automatic fallback, proved deliberate RPC v1 rollback and prohibited direct browser catalog reads.
- General deterministic and visual E2E now disables remote services by default; only the dedicated SEARCH-A10 lane opts into live staging search.
- SEARCH-A11 reconciled SEARCH-B03: behavioral and conversion counters remain excluded from ranking and future hardened instrumentation is owned by ANA-001.
- Ranking v1 remains installed but inactive; paid boosts, contacts, messages, views, CTR and raw conversion counters remain excluded from active ranking authority.
- SEARCH-001 is staging-operational at maturity 4 with canonical server authority for the closed service-search scope, partial security and blocked production.
- Production remains blocked and no account, service, favorite, real metric, SMS, OAuth, paid integration or production configuration was changed.

**Bloqueadores:**
- Nenhum.

**Próximas ações:**
- Proceed with ORD-001 as the next mandatory engineering domain.
- Keep search-rank-v0 active; ranking v1 remains installed and inactive until a separately authorized activation sublot.
- Govern future server-authoritative impression, click and conversion instrumentation under ANA-001; browser-manipulable counters cannot enter ranking.
- Keep users, workers, publications, suggestions and browser-local search history explicitly governed by separate controlled sublots.
- Keep production blocked until the global security, analytics and launch gates are satisfied.

**Gate de saída:**
- Search is server-paginated and bounded.
- Filters and location produce deterministic eligible results.
- Favorites persist per identity.
- Ranking has documented signals, monitoring and rollback.
- General E2E does not pollute live staging search observability.

### ORD-001 — Orçamentos, propostas e ciclo de pedidos

**Objetivo:** Operate the complete order state machine with one server authority and reliable event delivery.

**Estado:** maturidade 4/6; UI hybrid; servidor canonical; staging staging operational; segurança partial; produção blocked.

**Evidência estática observada:** 26 arquivos no escopo; 11 referências a localStorage; 0 a sessionStorage; 59 referências mock; 32 referências de rede/Supabase; 2 marcadores de implementação pendente.

**Páginas:** `orcamento.html`, `pedidos.html`, `mensagens.html`, `pagamento-profissional.html`, `admin-pedidos-operacao.html`.

**Tabelas/autoridades de dados:** `orders`, `budgets`, `order_status_history`, `private.order_domain_events`, `private.order_event_delivery_attempts`, `private.order_event_worker_invocation_nonces`.

**Edge Functions:** `order-event-worker`, `order-event-operations`.
**Crons:** `doke-order-event-worker`, `doke-order-operational-alerts`, `doke-order-incident-escalation`, `doke-order-change-protection`.

**Evidências:**
- Chrome autenticou cliente e profissional em contextos independentes na segunda instância local. A tentativa `resultados.html?type=services&q=limpeza` parou na descoberta com HTTP 401 na busca, 404 na projeção de perfil e falhas de self-service. Em ensaio distinto, um orçamento sintético percorreu o pagamento e a conclusão via Auth, Edge Functions e PostgreSQL reais. Nenhuma aprovação, conclusão ou avaliação foi atribuída à jornada contínua do navegador.
- Jornada contínua com serviços reais locais em Chrome, parada na descoberta após Auth real em dois contextos. Orçamento, aceite, Mensagens no fluxo completo, pagamento, conclusão e avaliação ficaram não executados nessa rodada. Os testes de contrato do marketplace passaram.
- **FLOW-06 · Aprovação por versão · evidência local em 2026-12-15.** O comando dedicado recebe o ID da proposta exibida, trava o pedido e grava um recibo com a versão e seus termos. A mesma decisão pode ser repetida; uma versão substituída retorna conflito mesmo que o valor seja igual. A aprovação conserva `quoted` e não aciona Agenda, pagamento ou início. Mensagens expõe a ação apenas com `proposalApprovalLocal` habilitado, API de Orders ativa e página/API em loopback. A rota de escrita não foi acrescentada à lista do gateway de staging.
- O roteiro local `work/test-proposal-version-local.cjs` exerceu o serviço do navegador, HTTP de teste e o comando real em PostgreSQL 17 descartável com esquema mínimo. Duas abas no Chrome testaram proposta substituída de mesmo preço, aprovação simultânea e retentativa com recibo único; também passaram negação ao profissional, expiração e bloqueio de nova versão após decisão.
- O roteiro `work/test-proposal-messages-local.cjs` abriu a página real de Mensagens em duas abas com sessão sintética e tráfego restrito a localhost. O serviço real de leitura e decisão consultou o PostgreSQL descartável por meio do adaptador de teste. A aba que exibia a versão antiga recebeu conflito, a resposta perdida levou à retentativa com a mesma chave e a conversa reaberta leu o recibo persistido. O teste confirmou leitura vedada a terceiros, um único evento `order.proposal_approved` em `ready` com o ID e o valor da versão aprovada, estado `quoted` preservado e rollback do recibo quando a inserção do evento é rejeitada.
- Os contratos do worker e de eventos transacionais passaram localmente. O cenário de Mensagens não inclui login Supabase nem transporte do gateway. FLOW-06 mantém a classificação híbrida, e PAY-001 mantém os bloqueios existentes. Nenhuma migração remota foi aplicada.
- Validação local do MVP. O gate `test:marketplace-stabilization-contract` passou, incluindo a integração de catálogo à API de Orders com contas UUID sintéticas, os oito contratos transacionais e o contrato de Mensagens. Uma falha simulada ao abrir a conversa após o aceite conservou o pedido aceito. Duas retentativas recuperaram uma única conversa pelo servidor, sem escrita no mock de Orders.
- A suíte PostgreSQL descartável executou criação canônica a partir do catálogo, retenção do snapshot da versão pública aprovada, RLS de participantes, aceite concorrente, submissão e aprovação de proposta e conclusão no mesmo pedido. Duas conexões do cliente repetiram a criação e a conclusão sem duplicação. A versão em revisão e o arquivamento posterior não alteraram o histórico. A conversa e o pagamento já retido foram dados sintéticos nessa suíte; abertura de conversa e avaliação têm evidência local em contratos complementares. Faltam sessão autenticada no navegador, etapa de pagamento antes da retenção e validação com PSP.
- **Retentativa do evento de aprovação · evidência local.** `work/test-proposal-worker-local.cjs` executou o entrypoint do worker com adaptador de transporte local, SQL real de claim/falha/conclusão e PostgreSQL descartável. O evento de aprovação real foi enviado por HTTP assinado a um receptor em loopback. O receptor gravou o efeito e respondeu 503 para simular perda da confirmação. A fila registrou falha e bloqueou a retentativa imediata durante o backoff. Após adiantar o vencimento do backoff apenas na fixture, duas invocações concorrentes reivindicaram o evento uma única vez. A retentativa usou o mesmo `X-Doke-Event-Id`, o receptor idempotente gravou um único efeito, a fila encerrou em `completed` com duas tentativas e as versões de cache avançaram uma vez. Uma invocação posterior não reenviou. Essa validação prova que o contrato permite deduplicação por chave no receptor testado; não certifica entrega exatamente uma vez para receptores que não deduplicam, nem o runtime hospedado, Vault ou cron.
- **Separação dos estados em Mensagens · evidência local.** No piloto de aprovação por versão, o histórico lê o recibo verificado e mantém pagamento pendente até confirmação financeira, sem inferir aprovação pelo estado do atendimento. `work/test-proposal-messages-local.cjs` validou o recibo em sessões sintéticas separadas de cliente e profissional, além das duas abas do cliente. O histórico exibiu proposta aprovada e pagamento ainda não confirmado; as ações de reenviar proposta, cobrar ou concluir não apareceram no cenário aprovado e sem pagamento. A regressão de substituição, resposta perdida e retentativa continuou passando. O teste não efetua pagamento ou liberação, nem promove o piloto a staging.
- Canonical state machine, transaction events, outbox worker and operational controls are active in staging.
- Backend real local and staging E2E reports cover order writes.
- ORD-A03 revoked authenticated direct DML on orders and budgets, made submitted creation and quote submission RPC-authoritative, preserved expected-state concurrency and proved zero-residue rollback canaries.
- Browser drafts and mock fixtures remain explicit local-only paths; submitted write failures no longer become silent local success.
- Relationship-derived capability allows a professional account to act as the client when hiring another professional.
- ORD-A04 makes participant-scoped Supabase reads canonical outside local development and removes silent read fallback to submitted browser snapshots.
- The historical order-service.js is now a compatibility-only facade; orders-service.js is the single frontend business authority.
- Latest participant-visible budgets are projected with remote orders so proposal state remains consistent across devices.
- ORD-A05 proved request, accept and quote across isolated client/professional personas in a rolled-back staging transaction, with third-party denial, optimistic conflict and zero residue.
- The frontend write canary now requires the canonical bearer token before fetch and preserves idempotency for create, accept and quote actions.
- The real two-account browser and UI settlement canary remains pending, so user-facing authority stays hybrid and ORD-B02 remains open.
- ORD-A06 preflight found that command-canary activation and canonical order reads shared one provider field, preventing reliable read-after-write UI settlement.
- The frontend now preserves supabase-read as the independent order read provider while api-write-canary-frontend-activation is used only for authenticated commands.
- A deterministic two-context runtime proves requested, accepted and quoted states converge without shared storage or silent local fallback.
- The real two-account Playwright canary remains blocked until two explicitly authorized accounts and a runId-scoped cleanup boundary are available.
- ORD-A06 now has a service-role-only cleanup boundary that requires matching runId metadata and external_id markers and refuses ambiguous or partial scope.
- The cleanup boundary aborts on messaging, payment, wallet, review, quote-funnel or manual operator dependencies instead of broadening deletion authority.
- A rolled-back staging canary proved authenticated denial, explicit JWT role precedence, requested-to-quoted cleanup, control-order survival, idempotent re-execution and zero residue.
- ORD-A06 now has a fail-closed Playwright executor with no default credentials, URLs or service reference and with an exact authorization acknowledgement.
- The executor isolates client and professional browser contexts, logs in through the real UI, preserves supabase-read, scopes all commands to one runId and probes one-success/one-conflict optimistic concurrency.
- The executor captures requested, accepted and quoted UI evidence, submits a BRL 123.45 quote and invokes the service-role cleanup outside the browser twice to prove cleaned then already_clean.
- CI runs only the static audit and dry-run; no account, browser network request or staging mutation was used to close this technical preparation step.
- A read-only staging inspection found one compatible distinct client/professional pair and one eligible published service owned by the professional candidate.
- The readiness evidence stores only aggregate capacity and boolean eligibility; no e-mail, UUID, username, display name, service reference, credential or token is committed.
- Technical capacity is explicitly separated from operational authorization: existing users and services remain unusable until each resource is authorized and secrets are injected outside the repository.
- The readiness CI gate is static-only and preserves the fail-closed Playwright executor, cleanup boundary and deterministic cross-session settlement without browser or staging mutation.
- A short-lived authorization envelope contract now binds one runId to the authorized client, professional, service and staging targets using SHA-256 without committing raw identifiers.
- The authorization file must remain outside the repository, match an operator-supplied digest, expire within two hours, prohibit production, limit execution to one order and require cleanup.
- The authorization envelope preparer is inert by default: dry-run performs no reads of credentials, check-env writes nothing, and write requires a separate explicit decision plus a dedicated flag.
- The Playwright executor now rejects check-env and execute unless the envelope digest, lifetime, resource bindings and target bindings all validate.
- ORD-A07 adds a five-minute request freshness window and thirty-second future clock skew limit to every order mutation before idempotency claim.
- The orders frontend emits per-request issued-at and nonce headers, while the staging Node runtime exposes only those explicit headers through CORS.
- Existing persistent idempotency entries now enforce expires_at when read, preventing expired keys from being replayed or reused.
- No browser shared secret or false request-signature claim was introduced; JWT, route authorization, RLS and idempotency remain independent controls.
- ORD-A08 found no canonical external deployment provider and deliberately avoided inventing one.
- The staging Node runtime now exposes a platform-neutral release identity, SHA-256 fingerprint, rollback readiness and ORD-A07 capability through a no-store health contract.
- The release preflight is read-only and limited to GET /health plus OPTIONS /orders; CI runs only local tests, static audit and dry-run.
- Production-like environments and targets are rejected independently by runtime startup and preflight target validation.
- ORD-A09A evaluated Railway, Fly.io, Render and Vercel and recommends Railway only for initial external staging; no provider selection, account, billing, secret or deployment was authorized.
- ORD-A09B0 installs a provider-neutral adapter contract that validates exact selection input but never materializes commands or permits status, deploy or rollback before a provider-specific adapter and separate deployment authorization exist.
- ORD-A09B0 provider selection handoff separates the exact Railway staging selection phrase from account, billing, secrets, infrastructure, deployment, rollback, visual canary and production authorizations; generic continuation remains non-authorizing.
- ORD-A09B0 now includes a fail-closed selection intent firewall: generic continuation, paraphrases, case changes, punctuation changes, non-Railway providers and production targets are rejected; the exact phrase can authorize only an in-memory non-secret adapter-preparation evaluation and never persists selection or authorizes billing, infrastructure or deployment.
- ORD-A09B0 now includes a provider-neutral fail-closed conformance suite that rejects missing adapter methods, production capability, network enabled by default, executable commands, embedded secret values and any dry-run reporting network, mutation, command execution, deployment, rollback or production change; provider selection remains unbound.
- ORD-A07B defines a fail-closed five-minute worker invocation freshness contract with thirty-second future skew, URL-safe nonce validation and mandatory atomic nonce consumption before a worker run may begin; activation remains deliberately pending until an official Supabase CLI migration creates the private nonce ledger and service-role-only consume RPC.
- ORD-A07B readiness pins the canonical nonce-ledger migration by SHA-256 and rejects renamed, regenerated or edited variants.
- Generic continuation commands do not authorize staging SQL; only the exact migration authorization phrase can unlock a later application path.
- The readiness planner exposes dry-run and check-env only, has no execute mode, performs zero network requests and preserves production, Cron and Edge Function blocks.
- Rollback is forward-only through a separately reviewed migration; manual migration-history deletion is prohibited.
- ORD-A07C defines canonical issued-at, nonce and source headers for internal order-event worker calls without carrying the worker token in the runtime-neutral builder.
- The Cron patch generates a 13-digit millisecond timestamp and a 32-character base64url nonce from 24 cryptographically random bytes while preserving Vault-backed URL and token boundaries.
- Postgres 17 validation captures two stubbed Cron invocations, proves distinct nonces and preserves source, payload, URL, token and timeout behavior.
- The repository migration does not create secrets, reschedule Cron, hardcode a project URL or activate the Edge Function.
- ORD-A07C remains inactive until the ORD-A07B nonce ledger is applied and separate Cron and Edge Function release gates are authorized.
- ORD-A07D wires token verification, freshness validation and atomic nonce consumption before begin_order_event_worker_run in the repository Edge Function.
- Missing or invalid freshness fails with HTTP 428, unavailable ledger fails with HTTP 428, and replay fails with HTTP 409 before any worker run or event claim.
- The nonce is excluded from worker-run metadata and logs; only issued-at and calculated age are retained for diagnosis.
- Repository wiring is complete while staging migrations, Cron changes, Edge Function deploy and production remain unauthorized.
- ORD-A07E executes 32 concurrent local invocations with the same nonce and proves exactly one acceptance, 31 HTTP 409 replay rejections, one worker run and one event-claim path.
- The ORD-A07E runner is local-only and rejects staging, remote, production, execute and deploy modes while performing zero network requests and zero mutations.
- The local canary preserves ORD-A07B, ORD-A07C and ORD-A07D contracts but does not authorize or replace the remote staging replay canary.
- ORD-A07B was explicitly authorized and applied to Doke staging as migration ord_a07b_worker_invocation_nonce_ledger; Supabase recorded execution version 20260730184101 without manual migration-history edits.
- The staging nonce ledger, SECURITY INVOKER consume RPC, RLS, primary key, expiry constraint, expiry index and least-privilege grants were verified; anon and authenticated remain denied while service_role is authorized.
- Staging atomicity verification accepted the first nonce use and rejected duplicate, expired and excessively future uses; all order-domain counts remained zero.
- One source=test verification row remains because two narrowly scoped deletion attempts were blocked by tool safety; Cron headers, Edge Function deploy, A07C, Railway and production remain unchanged.
- ORD-A07C readiness locks the canonical Cron header migration by SHA-256 and permits only dry-run or environment recognition; the planner has no execute, network, database or deploy capability.
- A07C is constrained to replacing private.invoke_order_event_worker_if_needed while preserving Vault secret names, endpoint, source, limit 25, timeout 30000 and stale-claim recovery; schedule mutation and secret creation are forbidden.
- ORD-A07C was explicitly authorized and applied to Doke staging as ord_a07c_worker_invocation_headers; Supabase recorded execution version 20260730204044 without manual migration-history edits.
- The staging Cron invocation function now emits issued-at and nonce headers while preserving its * * * * * schedule, canonical command, Vault secret names, endpoint, source, limit 25, timeout 30000 and A07B ledger authority.
- The private Cron entrypoint remains SECURITY DEFINER owned and executable only by postgres; public, anon, authenticated and service_role remain denied, and all order-domain counts stayed zero.
- ORD-A07D staging deploy readiness freezes the complete six-file order-event-worker bundle, including deno.json and the pinned Supabase JS import map.
- The deploy gate has no deploy capability, requires an exact independent authorization phrase, and keeps remote canary, production, Railway and merge blocked.
- The explicitly authorized frozen order-event-worker bundle was deployed to Doke staging as active version 10, advancing from version 9 while preserving verify_jwt=false and the pinned Supabase client import map.
- Remote runtime probes confirmed invalid token rejection with HTTP 401 WORKER_AUTH_REQUIRED and valid-token missing-freshness rejection with HTTP 428 DOKE_ORDER_EVENT_WORKER_FRESHNESS_REQUIRED without disclosing the Vault token.
- The deployment and two pg_net verification probes left Cron schedule and command unchanged, did not create orders, budgets, history, domain events, metric events or delivery attempts, and did not increase worker-run or nonce-ledger counts.
- ORD-A07E remote replay readiness freezes 32 concurrent staging requests sharing one issued-at and nonce, with exactly one HTTP 200 acceptance and 31 HTTP 409 replay rejections expected.
- The cleanup contract deletes only the accepted empty test worker run by returned runId and only the SHA-256 hash of the canary nonce, while preserving the preexisting test nonce row.
- Read-only staging inspection confirmed service_role can delete the nonce row but cannot delete worker runs, so future run cleanup requires narrowly conditioned privileged SQL.
- The readiness planner supports only dry-run and check-env, contains no network, SQL, deploy or cleanup execution capability, and rejects generic continuation.
- The authorized ORD-A07E staging canary dispatched 32 concurrent requests sharing one issued-at and nonce; exactly one returned HTTP 200 and all other 31 returned HTTP 409 DOKE_ORDER_EVENT_WORKER_REPLAY_REJECTED.
- The sole accepted invocation created one empty completed test worker run with zero claimed, completed, failed and dead-letter events; the run was deleted through a narrowly conditioned privileged cleanup.
- The canonical nonce consumer evicted the expired preexisting test nonce before inserting the canary nonce, so the canary nonce was retained to preserve the one-row ledger baseline instead of deleting it and creating count drift.
- Post-cleanup staging returned to one historical worker run, zero test worker runs, one test nonce row and zero orders, budgets, history, domain events, metric events or delivery attempts.
- The remote replay canary required no Edge Function deploy, migration or Cron change; Railway, production and merge remain blocked.
- ORD-A10 reconciles the remaining blockers without claiming false domain closure: ORD-B02 and ORD-B05 remain externally authorized ORD work, while ORD-B03 and ORD-B04 are handed to PAY-001 and SCHED-001 respectively.
- Obsolete A07B/A07C next actions and stale future-state evidence were removed after the successful staging ledger, Cron header, Edge Function and remote replay sequence.
- The remaining ORD-001 queue is reduced to four fail-closed actions; generic continuation authorizes no live visual canary, provider selection, billing, infrastructure, deployment, production change or merge.
- ORD-A10 is repository-only and performed zero network requests, zero staging mutations, zero provider actions and zero production changes.
- ORD-A11 transfers canonical availability, hold, reservation, conflict, reschedule, cancellation and timezone authority to SCHED-001 while ORD-001 retains only order lifecycle and a canonical reservation reference/projection.
- Repository migrations 113 and 119 enable availability_slots RLS and separate anonymous from authenticated reads, correcting the stale claim that the repository leaves availability RLS disabled; SCHED-specific staging verification is still pending.
- Order creation still accepts raw scheduled_at and browser projections still carry desired-date, shift and service availability snapshot data, so ORD-B04 remains open until the server scheduling module and reservation reference are implemented.
- ORD-A11 is repository-only and performed zero network requests, staging mutations, migrations, deployments, production changes or merge.
- SCHED-A01 verified availability_slots RLS, five policies, role grants, applied migration versions and zero-row baseline directly in staging without mutation.
- The preflight closed SCHED-B01 but found that professionals can set their own availability row to booked, while no reservation command, hold lifecycle, exclusion constraint or order reservation reference exists.
- SCHED-A02 freezes the server-only scheduling command boundary, durable event envelope, IANA timezone policy, optimistic concurrency, idempotency and half-open conflict semantics without changing staging.
- ORD-001 remains prohibited from direct schedule mutation or parallel conflict detection and will consume schedule_reservation_id plus durable schedule events.
- ORD-001 now has the generated SCHED-A03 order reference contract, while scheduled_at remains a read projection and no migration was applied.
- ORD-001 now has an executable SCHED-A04 order projection port for schedule_reservation_id and scheduled_at, but ORD-B04 remains open until a transactional adapter and staging activation exist.
- SCHED-A08 completed the official migration-history repair and rolled-back remote overlap, adjacency, idempotency, event, DST and order-projection canaries; ORD-B04 remains open only for trusted runtime wiring to the canonical reservation authority.
- SCHED-B04A froze the repository-only ORD canonical wiring contract: schedule_reservation_id is the reservation authority, scheduled_at is projection-only, direct schedule writes remain prohibited, and no runtime, staging, frontend, deployment or production effect occurred.
- ORD generic commands can no longer manufacture scheduled state or cancel/start through an unresolved canonical reservation; B04B remains fail-closed until the authenticated composition canary.
- SCHED-B04C froze the authenticated ORD/SCHED composition canary contract with synthetic personas, SERIALIZABLE rollback, cross-domain idempotency and zero-residue verification; no staging access was performed.
- SCHED-B04C execution package now exercises the ORD/SCHED projection contract, order event/history projection, replacement rejection, start authorization and partial-projection rollback, but no staging execution has occurred and ORD-B04 remains open.
- The exactly authorized B04C staging canary proved that canonical cancellation currently stops at the deployed ORD trigger with DOKE_ORDER_TRANSITION_INVALID before scheduled orders can return to accepted.
- B04D preserves the generic ORD lifecycle graph and introduces a private SCHED composition context so only atomic reference-and-time clearing can perform scheduled-to-accepted restoration.
- No staging migration, production access, deployment, frontend activation or merge occurred while preparing B04D.
- The B04D private canonical projection guard is applied and verified on Doke staging as migration version 20260801185150.
- ORD generic scheduled transitions remain closed; only the validated private SCHED context may project or atomically clear reservation reference and time.
- No production access, deployment, frontend activation, Cron, worker or merge occurred during B04D staging application.
- SCHED-B04C authenticated ORD/SCHED composition passed in staging run 30716088197 and proved the canonical reservation reference and projection lifecycle end to end.
- Confirmation emitted order.scheduled, reschedule preserved the reservation ID, and canonical cancellation emitted order.accepted while atomically clearing reference and scheduled time.
- ORD-B04 and the isolated Vercel staging-runtime requirement formerly tracked as ORD-B05 are historically closed. ORD-B02 and ORD-B03 remain open. Formal selection of a future external staging provider stays unapproved under the separate ORD-A09B0/A10 decision; production, deployment, frontend activation and merge remain blocked.
- SCHED-C01A freezes how ORD browser surfaces must consume canonical scheduling: schedule_reservation_id, scheduled_at and scheduled status form one fail-closed projection tuple.
- Quote dates remain client intent, generic browser transitions to scheduled remain absent, and advertised service availability must not be presented as a confirmed booking.
- C01A does not close ORD-B02 or ORD-B03. The historical ORD-B05 isolated-runtime closure does not select or bind a future external staging provider and does not activate frontend commands, staging access, deployment, production or merge.
- SCHED-C01B maps the canonical scheduling projection into the ORD browser DTO and exposes it read-only to order cards.
- Generic scheduled transitions remain absent, quote dates remain client intent and incomplete schedule projections fail closed in presentation.
- C01B does not close ORD-B02 or ORD-B03. The historical ORD-B05 closure does not authorize future provider selection, staging deployment or production writes.
- SCHED-C01C makes the order detail drawer consume the same canonical schedule presenter used by order cards without adding any order or scheduling command.
- The authorized staging-only Vercel project kontrat-staging-api-runtime now deploys the existing Node HTTP authority from backend/runtime/staging without reusing a Kontrat production project or domain.
- GET /health and CORS were proved on the deployed Preview: the release identity matched the deployed commit, the exact web Preview origin was accepted and an unrelated origin was rejected.
- The authorized web Preview now selects the API provider and authenticated JWT transport while unrelated Preview origins remain blocked and cannot activate mock or network authority through query or localStorage overrides.
- The initial ORD-A08 browser preflight on 2026-10-05 stopped before login because synthetic credentials were unavailable; no order or message mutation occurred in that initial preflight. A separate authenticated ORD-A08 browser canary passed on 2026-10-06 at SHA 280787d0b6130d89c2963c7b197118f9021b9daa, demonstrating a synthetic two-account order, acceptance, conversation, message and persistence after relogin on that historical release; this does not certify ORD-B02/A06 closure or the current HEAD.

**Bloqueadores:**
- **ORD-B02 · HIGH · frontend_activation:** The isolated staging runtime and exact-origin CORS were preflighted, and an initial browser preflight stopped for unavailable synthetic credentials. A separate authenticated two-account ORD-A08 staging browser canary passed on 2026-10-06 at SHA 280787d0b6130d89c2963c7b197118f9021b9daa, proving request, acceptance, messaging and readback persistence at that historical release. ORD-B02 remains open because the formal authorization envelope for identified resources, check-env, real two-context visual canary and runId-scoped cleanup with zero residue have not been certified together for the current HEAD; no credential rotation, hosted mutation or new canary is authorized by this historical evidence. _(Fase 6)_
- **ORD-B03 · HIGH · financial_dependency:** Financial completion remains blocked by PAY-001. Payment authority is not connected to a real PSP webhook lifecycle, and ORD-001 must consume rather than duplicate that server-canonical authority before this blocker can close. _(Fase 8)_

**Próximas ações:**
- Keep ORD-B02 open until separately authorized resources, an authorization envelope, check-env, a real two-context visual canary and runId-scoped cleanup prove zero residue for the specific target release; the passed historical ORD-A08 canary does not grant current authorization.
- Keep ORD-B03 handed to PAY-001 until the real PSP webhook lifecycle becomes canonical.
- Keep production release and pull-request merge blocked pending independent authorization; formal future external-provider selection also remains forbidden without the separate ORD-A09B0/A10 decision and required explicit consent.

**Gate de saída:**
- Two real accounts complete request, accept, proposal, approval, start and completion across devices.
- Repeated actions are idempotent.
- All state changes emit durable events.
- Mock order authority is removed from production paths.

### SCHED-001 — Agenda, disponibilidade e execução do serviço

**Objetivo:** Prevent double booking and make availability, confirmation and rescheduling server-authoritative.

**Estado:** maturidade 3/6; UI local; servidor partial; staging staging canary; segurança partial; produção blocked.

**Evidência estática observada:** 1560 arquivos no escopo; 306 referências a localStorage; 83 a sessionStorage; 341 referências mock; 299 referências de rede/Supabase; 27 marcadores de implementação pendente.

**Páginas:** `anunciar-servico.html`, `pedidos.html`, `orcamento.html`.

**Tabelas/autoridades de dados:** `availability_slots`, `orders`, `schedule_availability_rules`, `schedule_reservations`, `schedule_command_idempotency`, `schedule_domain_events`.

**Evidências:**
- Repository migrations 113 and 119 enable availability_slots RLS, define owner write policies and separate anonymous available-slot reads from authenticated owner/operator visibility.
- ORD-A11 defines SCHED-001 as the sole canonical time authority and prohibits ORD-001 from retaining parallel scheduling or raw scheduled_at booking authority.
- SCHED-A01 read-only staging inspection verified availability_slots RLS enabled, FORCE RLS disabled, five expected policies, role-separated grants, the two authority migrations and a zero-row baseline.
- The deployed owner update policy allows a professional to set their own availability row to booked because no status-transition boundary exists.
- SCHED-A01 executed two read-only SQL queries and performed zero mutations, migrations, deployments, production changes or merge.
- SCHED-A02 freezes six commands, six durable event types, held/confirmed active occupancy, server-only confirmation, UTC plus IANA timezone interpretation and [start,end) ranges.
- The executable pure scheduling contract proves overlap, adjacency, actor, transition, version, idempotency, event-key and hold-expiration semantics without database, network or browser access.
- No SCHED blocker closes at A02: migration, server runtime, order reference and policy hardening remain required.
- SCHED-A04 implemented a repository-agnostic transaction command runtime for all six scheduling commands with deterministic idempotency, optimistic concurrency, DST-safe timezone validation, durable events, order projections and rollback tests; no persistence adapter or migration was activated.
- SCHED-A05 implements all fifteen persistence-port methods over one injected PostgreSQL SERIALIZABLE transaction with parameterized SQL, deterministic rollback, optimistic version checks and SKIP LOCKED hold expiration.
- SCHED-A06 applied the canonical A03 reservation authority and A04 DST compatibility schema only to Doke staging, including schedule rules, reservations, idempotency, durable events, orders.schedule_reservation_id and the active-range GiST exclusion constraint.
- SCHED-A08 used the official Supabase CLI migration repair path: generated versions 20260731141315 and 20260731141349 were marked reverted, while canonical versions 20260731123000 and 20260731151000 were marked applied; no manual mutation of supabase_migrations.schema_migrations occurred.
- The broad local-versus-remote migration equality gate exposed pre-existing repository-wide legacy drift, but isolated verification confirmed the four frozen SCHED migration versions in the exact canonical state.
- The SCHED-A07 canary passed in one transaction ending in ROLLBACK and proved overlap rejection, adjacent reservation acceptance, DST fallback compatibility, scoped idempotency uniqueness, event uniqueness and order schedule projection.
- The canary fixture uses a published service with an approved version because requested orders require canonical service authority.
- Post-rollback verification found zero schedule rules, reservations, idempotency rows, schedule events, canary orders and orders linked to a schedule reservation; no test data remained persisted.
- ORD-001 wiring, workers, Cron, deploy, production and merge remain blocked.
- SCHED-B02A implements a fail-closed trusted composition root that composes the existing PostgreSQL adapter and scheduling service only when the exact staging flag, environment and project ref match; no runtime, database, deployment or production mutation occurred.
- SCHED-B02B provides a one-shot authorized GitHub Actions path, read-only PR/project/schema preflight, one outer SERIALIZABLE transaction, per-command savepoints through the canonical composition root, mandatory final rollback and independent residue verification.
- SCHED-B02B run 30675062764 stopped in the read-only preflight because the frozen exact client email did not match the staging synthetic identity set; the mutation step was skipped and staging mutations remained zero. Attempt 2 resolves only active doke.local identities by canonical role and requires the professional persona to own an approved published service.
- SCHED-B02B run 30676215676 passed at commit 4168cd4983afd34c42c5bfcf48d2723d060a5b18: client, professional, support and administrator allowed/forbidden boundaries passed; idempotent replay, divergent payload rejection, overlap rejection and order projection passed; the transaction ended in ROLLBACK; all 11 residue counters were zero and authority counts were unchanged.
- No production access, migration, deploy, Cron, worker, frontend connection, ORD wiring, billing, infrastructure, merge or auto-merge occurred. SCHED-B02 is closed by the authenticated composition evidence; SCHED-B04 remains open for separately authorized ORD integration.
- SCHED-B04A froze the repository-only ORD canonical wiring contract: schedule_reservation_id is the reservation authority, scheduled_at is projection-only, direct schedule writes remain prohibited, and no runtime, staging, frontend, deployment or production effect occurred.
- SCHED-B04B wires the ORD read model to schedule_reservation_id, demotes client-supplied dates to metadata intent, blocks generic scheduled transitions, and projects confirmed reservations atomically as scheduled.
- Reservation cancellation clears the matching reference and time projection, returns scheduled orders to accepted, and start/cancel paths fail closed when canonical scheduling authority is unavailable.
- SCHED-B04C froze the authenticated ORD/SCHED composition canary contract with synthetic personas, SERIALIZABLE rollback, cross-domain idempotency and zero-residue verification; no staging access was performed.
- SCHED-B04C execution package is inert and fail-closed: it requires a manual workflow dispatch on the exact PR head, the exact independent staging authorization phrase, the frozen project ref, open draft PR state, SERIALIZABLE outer transaction, per-command savepoints, final ROLLBACK and independent zero-residue verification.
- The exactly authorized B04C staging canary reached canonical reservation cancellation and exposed DOKE_ORDER_TRANSITION_INVALID because the deployed ORD trigger rejects scheduled-to-accepted restoration.
- The failed B04C transaction ended in ROLLBACK; all fifteen residue counters were zero and all authority counts were unchanged.
- SCHED-B04D prepares private service-role-only projection and clear functions, transaction-local context validation, direct canonical-field write rejection and adapter wiring without applying any migration.
- The generic ORD transition graph remains closed: scheduled-to-accepted is permitted only when the private canonical clear function removes both reservation reference and time projection.
- SCHED-B04D was exactly authorized and applied to Doke staging as migration version 20260801185150 with no manual migration-history mutation.
- Remote verification confirmed the private projection and clear functions, explicit SECURITY DEFINER search paths, service_role-only execution, denied PUBLIC/anon/authenticated execution, enabled ORD trigger, direct-write rejection and preserved generic transition graph.
- B04D argument guards passed and Supabase advisors reported no new B04D-specific security or performance finding; production, deployment, frontend activation, Cron, workers and merge remained untouched.
- SCHED-B04C authenticated ORD/SCHED composition passed in staging run 30716088197 at head c2bddcd061d2136e07d8c3790abf8f66884c480f.
- The successful canary proved confirmation, reschedule, canonical cancellation, replacement rejection, partial rollback, idempotency and cross-domain event correlation inside one SERIALIZABLE transaction ending in ROLLBACK.
- All 15 residue counters were zero and all 8 authority counters were unchanged in both the canary report and independent post-run verification; SCHED-B04 is closed without promoting maturity or enabling frontend, Cron, workers, production or merge.
- SCHED-C01A froze the repository-only frontend authority contract after the authenticated ORD/SCHED staging composition closed SCHED-B04.
- The audit found that the browser order mapper exposes scheduled_at but not schedule_reservation_id, scheduleAuthority or hasCanonicalSchedule; the quote form still submits date only as client intent and the orders surface renders advertised service availability rather than a confirmed reservation.
- C01A changes no runtime behavior and performs zero staging reads, mutations, migrations, deployments, frontend command activations, Cron or worker activations; SCHED remains maturity 3 with partial server authority and no internal blocker.
- SCHED-C01B implemented a repository-only canonical schedule read model: schedule_reservation_id, scheduled_at and scheduled status now derive fail-closed scheduleAuthority and hasCanonicalSchedule.
- The orders surface now distinguishes canonical confirmed booking, client date intent, incomplete projection and advertised service availability without activating any scheduling command.
- C01B changed frontend read presentation only; staging reads and mutations, migrations, deploys, Cron, workers, production and merge remained zero.
- SCHED-C01C centralizes deterministic read-only schedule presentation for canonical confirmation, client intent, incomplete projection and advertised availability across orders and messages.
- SCHED-C01E plus C01D run 30758233092 consumed both exact staging authorizations once at head 9ccf08d4261a6ab87f2f6ac1b46837400ae23cab and failed closed; neither authorization may be reused.
- C01E provisioned one bounded synthetic service and approved version, two orders, two conversations and messages, one confirmed reservation, one canonical-confirmed case and one alternate case, then cleanup and independent verification confirmed zero residue in all thirteen audited relation groups.
- C01D completed authenticated client login and canonical session recognition, fulfilled the deferred Supabase SDK request from the pinned local bundle and reached orders_list_attached, then timed out before the first completed authenticated order read; no cases or user surfaces were asserted.
- The repository-only C01D bootstrap preparer prefers the pinned minified Supabase UMD, fulfills the deferred script from a local file, waits for DOMContentLoaded and required dependencies under independent Node watchdogs, records only sanitized diagnostics and restores canonical runtime files byte for byte.
- Final head 8e0a0185e4e0f3ed63dffb6440fb29160910dbed passed C01D readiness run 30758798905 job 91525550132 and C01E readiness run 30758798695 job 91525549424, including bootstrap regression, cleanup boundary, projection guard and cumulative matrix audit.
- The C01E plus C01D attempt and repository-only hardening changed no production resource, deployment, migration, payment, account, Cron, worker, merge or auto-merge state.
- SCHED-C01D canonicalized the authenticated browser runtime: login synchronization, Supabase defer fulfillment, bootstrap watchdogs, awaited initialization, terminal hydration checks, phase timeouts and bounded cleanup now live in the canonical executor; runtime source rewriting and both preparer scripts were removed without staging access.
- Authorized run 30761292305 failed closed after authentication because a second orders navigation canceled 71 deferred scripts before DOMContentLoaded; cleanup independently verified zero residue across all 13 fixture groups. The repository-only correction now targets the canonical orders URL during login and reuses that document instead of navigating twice.
- SCHED-C01D single-navigation repository validation closed on head 30474a63c87d374e228e4b6520c11fffad72888c: permanent C01D, C01E and C01C gates passed in runs 30761908387, 30761908161 and 30761908428. Remote proof remains incomplete because authorized run 30761292305 completed zero authenticated reads; both exact phrases were consumed and independent cleanup verified zero residue across thirteen groups.

**Bloqueadores:**
- Nenhum.

**Próximas ações:**
- Do not execute another SCHED-C01E plus SCHED-C01D staging canary without fresh exact authorization phrases for both scopes in the same bounded authorization envelope.
- When separately authorized, execute the bounded SCHED-C01E fixture lifecycle plus the bound SCHED-C01D read-only browser canary on one immutable head and require completed authenticated reads plus independent thirteen-group zero-residue verification.
- Keep browser scheduling commands, Cron, workers, production release and pull-request merge under separate explicit authorization.

**Gate de saída:**
- Concurrent booking attempts cannot reserve the same slot.
- Reschedule/cancel rules are audited.
- Agenda reflects remote state across devices.
- Timezone and daylight rules are documented and tested.

### MSG-001 — Mensagens, conversas, presença e anexos

**Objetivo:** Provide durable multi-device conversations tied to orders with authorized attachments and realtime delivery.

**Estado:** maturidade 3/6; UI hybrid; servidor partial; staging staging canary; segurança partial; produção blocked.

**Evidência estática observada:** 7 arquivos no escopo; 8 referências a localStorage; 2 a sessionStorage; 5 referências mock; 55 referências de rede/Supabase; 2 marcadores de implementação pendente.

**Páginas:** `mensagens.html`, `pedidos.html`, `comunidade-interna.html`.

**Tabelas/autoridades de dados:** `conversations`, `messages`, `message_attachments`.

**Evidências:**
- Anexos privados novamente validados com Auth, Edge Functions, Storage e PostgreSQL reais na segunda instância loopback. Upload assinado, isolamento da terceira conta, rollback de confirmação parcial, idempotência de confirmação, expiração efetiva de download e coleta concorrente de órfão passaram. Esse ensaio começou em conversa sintética independente do fluxo de descoberta.
- No Storage e Edge reais em loopback, três identidades de Auth verificaram upload assinado, isolamento, limite de 10 MB e tipo na reserva, rollback do lote incompleto e confirmação concorrente idempotente. Os dois participantes baixaram o arquivo antes do vencimento, e ambos receberam InvalidJWT pelo Storage após o TTL de 2 s. A terceira conta não conseguiu obter link. Um processo auxiliar do mesmo Storage real com TTL de upload de 3 s aceitou PUT antes do vencimento e recusou após o vencimento com InvalidJWT, sem criar objeto na segunda chave. A coleta concorrente removeu um órfão uma vez e preservou o objeto da mensagem. Corrigido o SQLSTATE da intenção vencida de 40001 para P0001, com confirmação retornando HTTP 409 no teste real.
- Mensagens em Chrome a 390, 820 e 1366 px reproduziu 3/3 falhas no contrato de cor do estado pendente. A sondagem funcional isolada com transporte sintético avançou por resposta perdida, timeout, retentativa manual e conflito. Também expôs duas divergências do teste em relação à interface atual, que usa recibo acessível para `confirmed` e oferece interrupção apenas em `recoverable`. O teste original e o visual seguem preservados. A jornada com os serviços reais tem validação separada.
- Backend handlers and staging multi-domain messaging flow exist.
- Messages repository uses remote tables but retains localStorage and mock fallbacks.
- Only notifications is currently published to Supabase Realtime.
- message_attachments now has participant/sender RLS and least-privilege grants; anon access and cross-participant deletion are denied.
- Conversation and message participant policies passed regression canaries after initplan optimization.
- SCHED-C01C makes message order summaries and message order details consume the canonical schedule presenter instead of independently presenting desired date and advertised availability.
- MSG-A01 froze the repository-only authority baseline: the browser retains persistent local conversation/message fallback and localStorage presence, typing and read receipts; the backend Supabase service and participant RLS exist; authenticated browser DML policies remain; conversations and messages are not declared in Supabase Realtime; transaction-attachments retains local pending fallback.
- MSG-A02 implemented the repository-only canonical authority split: authenticated UUID sessions are remote-only and fail closed without Supabase; non-UUID or anonymous fixtures are memory-only; canonical paths no longer merge, persist or synchronize browser-local conversations and messages.
- MSG-A03 repository-only server-owned command boundary: authenticated UUID commands require the dedicated API provider and direct browser Supabase DML is blocked.
- MSG-A04 repository-only participant-scoped Realtime publication/subscription contract: conversations and messages are prepared for RLS-authorized INSERT/UPDATE invalidation signals, feature-flagged off until explicit staging application and canaries.
- MSG-A05 repository-only attachment lifecycle contract: authenticated uploads use server-owned signed intents, direct browser deletes and local pending fallback are removed, and cleanup/retention are frozen without staging activation.
- A validação local posterior removeu o desvio para upload direto do repositório. Com o lifecycle habilitado na fixture, a sessão UUID usa apenas intenção assinada e confirmação no servidor. Testes JavaScript passaram com limite de tipo e tamanho, conta divergente, resposta perdida de confirmação sem novo upload e falha de assinatura de leitura sem apagar o arquivo confirmado. O cliente solicitou TTL de 300 segundos do adaptador. Nenhuma configuração hospedada foi alterada.
- Em PostgreSQL descartável, a migração 20261215235000 conferiu dono, tipo e tamanho do objeto, reverteu a confirmação parcial, aceitou retentativa da mesma intenção, bloqueou confirmação expirada e vinculou anexo confirmado à mensagem em uma única transação. Dois participantes leram o objeto de teste e um terceiro foi bloqueado por RLS. Duas coletas concorrentes reivindicaram o órfão uma vez, e arquivos vinculados a pedido ou mensagem ficaram fora da coleta. Os objetos de Storage foram sintéticos. A expiração dos links HTTP e a execução do coletor no serviço Storage ficaram pendentes naquele ensaio.
- Chrome local com duas sessões sintéticas em contextos independentes passou em 390, 820 e 1366 px para anúncio → solicitação → aceite → mensagem e releitura da outra conta. A API da jornada era sintética. Os cenários separados de entrada no pagamento também passaram. O fluxo único de navegador com upload assinado real, pagamento, conclusão e avaliação permanece pendente. Três verificações de recuperação de mensagens pararam na asserção existente de cor do indicador de entrega.
- MSG-A06 retires localStorage presence, typing and read-receipt authority and prepares private participant-scoped Presence/Broadcast channels behind a disabled feature flag.
- MSG-A07 requires one commandId across bounded retries, validates server acknowledgements, replays through the persistent idempotency store and consumes browser side effects once.
- MSG-A08 freezes a repository-only, fail-closed staging activation order for command reliability, attachments, message Realtime and private Presence without executing remote effects.
- Every remote phase requires fresh explicit authorization, exact-head preflight, synthetic personas, run-scoped evidence and stop-on-first-failure behavior.
- Browser feature flags remain false during resource application and canaries; destructive rollback and routine migration-history rewriting are prohibited.
- PR #566 at fe74f69d1790ba44981c790f2939c29b18bce537 records 49 later staging migration SQL fingerprints in docs/validation/MSG-A05-STAGING-LATER-SQL-FINGERPRINTS-20261025.json: three KYC Storage references and 46 versions without version-identical local source files. Its passing HOLD check proves FORWARD_ONLY_PLAN_ONLY_STAGING_NO_GO, not hosted readiness.
- The supplied kontrat-p31-storage-dependency-update-20261025.md (SHA256 e2ac92b7bfa277ac87bfabd100e20373bf1a17008b38024bb085f25128b2a356) reports 12 Storage policies, four legacy transaction policies and 11 authenticated message UPDATE columns in zwkczgewzbsorbrjuzpb. The companion metadata-only SQL (SHA256 3967e23b3343396c8dd6fc9c104de8fc4d040a1da7b8745582274768de4c18a6) was not reexecuted in P31-GOV-RECERT-001; these are supplied observations, not fresh hosted certification or release authority.

**Bloqueadores:**
- **MSG-B02 · CRITICAL · realtime:** messages and conversations are not in the realtime publication. _(Fase 7)_
- **MSG-B03 · HIGH · authority_split:** Persistent messaging authority is remote/server-owned. Presence and typing now have a repository-only private Realtime Authorization boundary; operational closure still requires policy application and authenticated participant-isolation canaries. _(Fase 7)_
- **MSG-B04 · HIGH · storage:** Read-only metadata supplied on 2026-10-25 maps legacy transaction-attachments policies in zwkczgewzbsorbrjuzpb. Source/environment linkage, current-schema MSG-A05 compatibility and KYC/Analytics noninterference remain uncertified; hosted activation remains blocked. _(Fase 1)_

**Próximas ações:**
- MSG-A07B remains the first activation phase under the mandatory MSG-A08 gate; a generic continuation command does not authorize staging reads, migrations, deployments, Realtime settings or authenticated canaries.
- Execute MSG-A07B first only after fresh explicit staging authorization and record lost-response, replay, conflict and cross-actor evidence.
- Execute MSG-A05B, then MSG-A04B, then MSG-A06B only after the preceding phase passes and each phase receives its own explicit staging authorization.
- Keep attachmentLifecycleEnabled, messagesRealtimeEnabled and messagesPresenceEnabled false until their remote resources and isolation canaries pass.
- Before any later MSG-A05B approval, close the P31 fixture/helper fidelity gap, replace generic 4xx denial assertions with operation-specific HTTP contracts, and prove KYC signed-URL/bucket isolation, Analytics A03/A05 invariants and BEFORE/AFTER UPDATE cooperation in one authorized isolated candidate. Preserve the MSG-A08 activation sequence and all disabled flags.

**Gate de saída:**
- Two devices exchange messages without refresh.
- Unauthorized users cannot list conversations or attachment URLs.
- Read state is durable.
- Retries do not duplicate messages or typed transaction cards.

### NTF-001 — Notificações, e-mail e push

**Objetivo:** Deliver idempotent, prioritized notifications with reliable deep links across channels.

**Estado:** maturidade 3/6; UI hybrid; servidor partial; staging staging canary; segurança blocked; produção blocked.

**Evidência estática observada:** 6 arquivos no escopo; 13 referências a localStorage; 0 a sessionStorage; 7 referências mock; 15 referências de rede/Supabase; 2 marcadores de implementação pendente.

**Páginas:** `notificacoes.html`.

**Tabelas/autoridades de dados:** `notifications`.

**Evidências:**
- notifications is the only current Supabase Realtime publication table.
- Backend and repository contracts exist; localStorage fallback remains.

**Bloqueadores:**
- **NTF-B01 · CRITICAL · rpc_grants:** create_transaction_notification and update_own_notification_state are executable by anon/authenticated. _(Fase 1)_
- **NTF-B02 · HIGH · channel_delivery:** Push and transactional e-mail providers are not production-integrated. _(Fase 7)_
- **NTF-B03 · MEDIUM · authority_split:** Local and remote notification stores can diverge. _(Fase 7)_

**Próximas ações:**
- Harden notification RPCs.
- Make remote notification state canonical.
- Add push/e-mail routing, preferences, retry and delivery receipts.

**Gate de saída:**
- In-app notifications update in realtime.
- Every event key is deduplicated.
- Push/e-mail respect user preferences and quiet hours.
- Deep links resolve to authorized destinations.

### PAY-001 — Pagamentos, cobrança, escrow e webhooks

**Objetivo:** Use a real payment service provider as the authority for charges, refunds and webhook-confirmed state.

**Estado:** maturidade 2/6; UI local; servidor contract only; staging local e2e; segurança blocked; produção blocked.

**Evidência estática observada:** 48 arquivos no escopo; 1 referências a localStorage; 0 a sessionStorage; 2 referências mock; 74 referências de rede/Supabase; 2 marcadores de implementação pendente.

**Páginas:** `pagamento-profissional.html`, `mensagens.html`, `pedidos.html`.

**Tabelas/autoridades de dados:** `payments`, `transactions`, `receipts`, `wallet_receivables`, `private.payment_reconciliation_cases`, `private.payment_reconciliation_audit_events`, `private.payment_reconciliation_leases`, `private.payment_reconciliation_alert_outbox`, `private.payment_reconciliation_metric_rollups`.

**Edge Functions:** `financial-operations`.

**Evidências:**
- Em instância Supabase descartável com ingressos limitados a loopback, a Edge distribuída recusou o ambiente local. Uma cópia estritamente local da Edge, com origem loopback e autorização do PostgREST privado verificada no banco, permitiu testar `pay_quote`, conclusão e liberação com identidades sintéticas emitidas pelo Auth real e orçamento sintético. Anônimo, terceira conta, profissional e origem fora de loopback foram recusados para pagamento. Duas tentativas concorrentes produziram uma cobrança e uma liberação. Banco confirmou pedido concluído, pagamento liberado e uma transação. As guardas versionadas de staging e produção permaneceram intactas.
- Na reconstrução anterior, o pagamento simulado na jornada contínua ficou não executado. O bootstrap parou antes das migrações financeiras. A guarda distribuída continua exigindo staging.
- FLOW-08 e FLOW-09, regressão sintética local em 2026-12-15. Os contratos completos `test-order-completion-release-contract.js` e `test-order-cancellation-dispute-contract.js` passaram. A projeção de contestação usa agora a escrita de pedidos restrita ao mock explícito. Contas canônicas sem autoridade de API não gravam efeitos locais. Decisões administrativas inválidas não chamam a API e a escolha cliente/profissional aciona explicitamente reembolso/liberação.
- `scripts/test-order-completion-postgres.js <porta> <diretório-do-cluster>` passou em PostgreSQL 17.10, em banco descartável e conexões independentes de loopback. A partir de pagamento retido sintético, o comando SQL real de conclusão liberou uma vez, preservando um recebível, um crédito e uma notificação. Foram verificadas duas confirmações simultâneas, retentativa posterior e reversão integral quando a gravação da notificação falhou.
- O mesmo teste PostgreSQL validou a restrição de execução do comando privilegiado, o papel de cada participante e a recusa de valor desatualizado. A contestação manteve pagamento retido e recebível bloqueado, aceitou resposta do profissional e liberou uma única vez em dois encerramentos concorrentes pelo cliente. O teste carrega as rotinas SQL do sandbox sobre esquema reduzido com Vault sintético local.
- Webhook sintético no PostgreSQL 17.10. O verificador e o ledger do backend usaram a tabela real de idempotência via adaptador de teste. Assinatura inválida não criou registro. Concorrência e reenvio do mesmo evento produziram um único efeito sintético. Reuso do ID com outro conteúdo foi rejeitado. Falhas antes do efeito e na gravação do sucesso no ledger permaneceram em estado failed, exigiram conciliação e não repetiram o efeito. O callback financeiro foi sintético e não há evidência de PSP, endpoint hospedado ou movimentação real.
- Conciliação sintética no PostgreSQL 17.10. O comparador real distinguiu paridade de diferença crítica de valor. As tabelas privadas das quatro migrações PAY-A08 foram aplicadas apenas no banco descartável. No adaptador SQL de teste, inserções concorrentes e retentativa mantiveram um caso por chave, uma única revisão e uma entrada de auditoria, sem alterar o saldo. Essa evidência não valida um worker, agendador, integração com PSP ou conciliação hospedada. PAY-001 mantém os bloqueios existentes.
- Financial contracts, ledger-like tables and local beta-launch E2E exist.
- No real PSP, signed webhook, reconciliation job or production card tokenization is connected.
- Browser sessions can no longer create payment rows, receivables or escrow releases through legacy RPCs; remote payment materialization now fails closed until signed PSP authority exists.
- Payment, transaction, receipt and receivable tables are authenticated read-only projections with participant RLS and no anon grants.
- PAY-A01 freezes the repository-only payment authority split across API, the synthetic Supabase staging sandbox and local browser simulation without claiming real-money authority.
- No PSP, signed webhook verifier, provider event ledger or reconciliation worker is operational; browser and sandbox outcomes are not production payment evidence.
- Authenticated UUID receivable materialization and release remain fail-closed when server/provider authority is unavailable, while legacy local flows remain explicitly inventoried for later removal.
- PAY-A02 makes authenticated UUID financial mutations fail closed when API/server or the synthetic staging sandbox is unavailable; local mutation is restricted to non-UUID fixtures.
- Payment command execution now follows the declared API then staging sandbox then non-UUID fixture precedence.
- Wallet, dispute, withdrawal, bank-account and payment-save fallbacks no longer create local financial outcomes for authenticated UUID sessions.
- PAY-A03 defines a PSP-neutral payment-intent envelope with deterministic request hashing, integer minor-unit amounts, authorize-then-hold semantics and recursive rejection of raw card data.
- PAY-A03 verifies HMAC-SHA256 signatures against the untouched raw body before JSON parsing, uses constant-time comparison and enforces a bounded timestamp replay window.
- Verified provider events reuse api_idempotency_keys through a service-role-only ledger keyed by provider and event ID; exact replay is safe, payload drift fails closed and failed events require reconciliation.
- No PSP, account, signing secret, webhook registration, migration, deploy or real-money evidence was introduced by PAY-A03.
- PAY-A04 defines deterministic Doke/provider financial snapshots and classifies identity, state, currency, amount, settlement-reference and event-ledger divergences without automatic money mutation.
- PAY-A04 requires a server-side operator-queue adapter, optimistic concurrency, support/admin roles, rationale, separation of duties and fresh matched comparison before resolution.
- PAY-A04 controlled replay requires an unchanged comparison fingerprint, original verified raw-body hash, payload hash, signature reverification, second-operator approval, idempotency and dry-run before apply.
- PAY-A04 replay envelopes explicitly deny direct payment, wallet, refund and payout mutation; no remote reconciliation store, provider, secret, migration or deploy was introduced.
- PAY-A05 defines a PSP-neutral adapter manifest, required methods and capabilities, deterministic intent replay and an offline fixture-only conformance harness with zero provider-network calls.
- PAY-A05 requires verified webhook normalization, provider snapshot reconciliation through A04, sensitive-data rejection and fail-closed retry classification before an adapter may become a staging candidate.
- PAY-A05 staging readiness requires formal provider selection, legal/accounting approval, sandbox account, server credentials, signed webhook registration, exact head, reconciliation store, operator queue, rollback, evidence and fresh one-shot authorization.
- PAY-A05 cannot execute remote actions, activate a provider or change feature flags; the provider remains unselected and all staging, deployment and money effects remain zero.
- PAY-A06 defines an immutable, fingerprinted and expiring PSP decision packet whose advisory score cannot select a provider and whose candidate identifier remains opaque.
- PAY-A06 requires referenced commercial, fiscal, funds-flow, refund, dispute, payout, KYC, privacy, reconciliation and contingency decisions plus named legal, accounting, finance, security and operations approvals with separation of duties.
- PAY-A06 provider selection requires a fresh resource-bound one-shot authorization matching the exact candidate, packet fingerprint and Git head; generic continuation and prior authorization are rejected.
- PAY-A06 selection authorizes only local provider-specific adapter preparation without secrets or network access; account, billing, webhook, migration, deploy, sandbox money and production remain separately blocked.
- PAY-A06 staging conformance authorization is separately bound to candidate, packet, head, immutable adapter version, staging identity, evidence hash and sandbox/zero-budget constraints, while repository execution authority remains absent.
- PAY-A07 defines the repository-only provider-neutral reconciliation operations contract: server-only persistence, optimistic concurrency, database leases, disabled idempotent scheduler, low-cardinality metrics, atomic sanitized alert outbox, incident runbook and resource-bound one-shot staging authorization; no remote infrastructure or money authority was activated.
- PAY-A08 freezes four provider-neutral private reconciliation migration sources by SHA-256 and defines a SELECT-only schema/migration-history canary that rejects DDL, DML, RPC, scheduler mutation, migration application and automatic drift repair; no remote read or mutation was executed.
- PAY-A09 separates read-only preflight, ordered fail-closed migration application, post-migration verification, forward-only corrective rollback and allowlisted temporary-artifact cleanup into fresh one-shot resource-bound authorizations with distinct approvers; generic continuation, cross-operation nonce reuse, destructive rollback, manual migration-history deletion and repository remote execution remain denied.
- PAY-A10: five inert phase-specific external executor adapters, signed receipt validation and sanitized replay-protected evidence ingestion validated repository-only.
- PAY-A11 freezes five provider-neutral executor protocol manifests and validates 35 deterministic offline conformance cases, including 30 fail-closed negative cases, while preserving zero network, database, subprocess, environment, staging, production and financial effects.
- PAY-A12 defines provider-neutral executor trust bundles, verifies Ed25519 and RSA-PSS-SHA256 detached signatures offline, enforces operation/executor allowlists, bounded rotation grace, immediate revocation rejection and replay protection, while storing no private keys or real trust roots and preserving zero remote effects.
- PAY-A13 repository-only lifecycle-governance validation: docs/validation/PAY-001-A13-EXECUTOR-LIFECYCLE-GOVERNANCE.json
- PAY-A14 signed governance evidence, external identity attestation and immutable lifecycle decision-chain validation: docs/validation/PAY-001-A14-GOVERNANCE-EVIDENCE-CHAIN.json
- PAY-A15: signed issuer lifecycle/status snapshots, stale credential invalidation and hashes-only retention handoff validated repository-only (64/64).
- PAY-A16: provider-neutral status distribution manifests, immutable cache-consistency proofs, bounded degraded mode and independent multi-issuer quorum validated repository-only (72/72).
- PAY-A17: append-only transparency checkpoints, forward-only recovery, hashes-only cache-poisoning incident evidence and blocked operational adoption handoff passed 94/94 repository-only conformance cases.
- PAY-A18: interoperable witness profiles, deterministic inclusion and consistency-proof conformance, synthetic forward-only recovery rehearsal attestation and a blocked pre-provider adoption gate passed 54/54 repository-only cases.
- PAY-B03A commercial-policy decision gate passed 39/39 repository-only cases, records a PSP-managed non-custodial funds-flow proposal and preserves PAY-B03 pending executive, legal, tax and accounting approval.
- PAY-B03B approval-evidence package passed 39/39 repository-only cases, defines four approval scopes and nine pending parameters, requires qualified external legal and tax/accounting review, records zero approvals and preserves PAY-B03 open.

**Bloqueadores:**
- **PAY-B01 · CRITICAL · external_provider:** No PSP integration or signed webhook authority exists. _(Fase 8)_
- **PAY-B03 · CRITICAL · legal_compliance:** Commercial, tax, escrow and refund rules are not legally approved. _(Fase 2)_
- **PAY-B04 · HIGH · reconciliation:** Remote reconciliation infrastructure remains absent. PAY-A08 through PAY-A17 define immutable migrations, phased staging controls, external evidence, executor protocols and trust, issuer status distribution, transparency and forward-only recovery. PAY-A18 adds interoperable witness profiles, inclusion and consistency-proof conformance plus synthetic rehearsal attestation, but no real trust roots, witnesses, transparency log, remote store, lease, scheduler, metrics sink, alert delivery, on-call ownership or staging rehearsal exists. _(Fase 8)_

**Próximas ações:**
- Complete PAY-B03B by obtaining versioned executive, finance/risk, qualified external legal and qualified external tax/accounting approvals for all four scopes and nine parameters; PAY-B03 remains open until real evidence exists and runtime alignment is complete.
- After real approval evidence and parameter values are supplied, execute a separate PAY-B03C runtime-policy alignment sublot without activating provider or production authority.
- Keep PAY-B01 provider selection, account, credentials and provider contact blocked until separate explicit authorization.
- Keep PAY-B04 remote infrastructure, staging execution and production release blocked pending separate design and authorization.

**Gate de saída:**
- No card data is stored by Doke.
- Repeated webhooks do not duplicate ledger effects.
- Provider and Doke states reconcile automatically.
- Refunds and payment failures are E2E tested.

### WAL-001 — Carteira, recebíveis, saldo e saques

**Objetivo:** Maintain a reconciled professional balance and safe withdrawal lifecycle.

**Estado:** maturidade 3/6; UI hybrid; servidor partial; staging staging canary; segurança blocked; produção blocked.

**Evidência estática observada:** 6 arquivos no escopo; 11 referências a localStorage; 0 a sessionStorage; 4 referências mock; 76 referências de rede/Supabase; 4 marcadores de implementação pendente.

**Páginas:** `carteira.html`, `admin.html`.

**Tabelas/autoridades de dados:** `wallets`, `wallet_bank_accounts`, `wallet_receivables`, `transactions`, `withdrawals`, `receipts`.

**Edge Functions:** `financial-operations`.

**Evidências:**
- Backend routes and staging multi-domain wallet flows exist.
- Frontend wallet repository remains localStorage-heavy and real settlement is absent.
- Bank account and withdrawal writes are controlled by role-validated RPCs; support/admin decisions use a JWT-protected Edge Function and service-role-only internal RPCs.
- Withdrawal creation is atomic and idempotent, direct table DML is denied, and remote canaries proved balance reservation and canonical operator validation.

**Bloqueadores:**
- **WAL-B02 · CRITICAL · payment_dependency:** Balances cannot be production-authoritative before PSP and reconciliation are complete. _(Fase 8)_
- **WAL-B03 · HIGH · sensitive_data:** Bank account data needs encryption, masking, retention and support-access policy. _(Fase 1)_
- **WAL-B04 · HIGH · authority_split:** Local wallet projection and remote finance repository coexist. _(Fase 8)_

**Próximas ações:**
- Encrypt or tokenize bank-account fields and define masking, retention and operator-access policy.
- Connect webhook-confirmed ledger entries.
- Implement withdrawal provider transfer and reconciliation.
- Remove local wallet authority from production.

**Gate de saída:**
- Balance is derived from immutable ledger entries.
- Withdrawals are idempotent and auditable.
- Bank details are protected and masked.
- Provider settlement and internal totals reconcile.

### DSP-001 — Cancelamentos, reembolsos, disputas e chargebacks

**Objetivo:** Resolve transaction failures and conflicts through explicit policies and audited state machines.

**Estado:** maturidade 2/6; UI hybrid; servidor partial; staging staging canary; segurança blocked; produção blocked.

**Evidência estática observada:** 5 arquivos no escopo; 10 referências a localStorage; 0 a sessionStorage; 4 referências mock; 58 referências de rede/Supabase; 4 marcadores de implementação pendente.

**Páginas:** `pedidos.html`, `mensagens.html`, `carteira.html`, `admin.html`.

**Tabelas/autoridades de dados:** `payment_disputes`, `dispute_events`, `payments`, `transactions`, `receipts`.

**Edge Functions:** `financial-operations`.

**Evidências:**
- Open/respond/release/refund contracts and audit routes exist.
- Real chargeback/provider dispute integration is absent.
- Client dispute opening and professional response remain authenticated self-service operations with linked-order validation.
- Refund/release decisions are service-role-only behind financial-operations, revalidate an active support/admin actor and write audit events; positive and negative staging canaries passed under rollback.
- Decisão administrativa sintética em PostgreSQL 17.10 com a migração 20261215234500. A RPC revalida o operador, bloqueia o pedido antes do ledger e grava em uma transação o resultado financeiro e o estado do pedido. Liberação conclui o pedido e reembolso o encerra como cancelado. Duas conexões concorrentes e uma repetição com decisão oposta preservaram um resultado financeiro, um evento terminal de pedido, um evento de disputa e um registro administrativo. Falha induzida na transição reverteu saldo, pagamento, recebível e auditoria. Uma retentativa autorizada também recuperou um pedido histórico em disputed com liquidação já compatível, sem movimentar saldo. Outro pagamento pendente bloqueou o encerramento. A evidência local não cobre a Edge Function hospedada, decisão com PSP real ou reconciliação em massa de registros históricos.

**Bloqueadores:**
- **DSP-B01 · CRITICAL · legal_policy:** Cancellation, refund, evidence and appeal policies are not approved. _(Fase 2)_
- **DSP-B03 · HIGH · provider_integration:** Chargebacks and provider dispute webhooks are not integrated. _(Fase 9)_
- **DSP-B04 · HIGH · support_workflow:** General case management, evidence deadlines and escalation queues are incomplete. _(Fase 13)_

**Próximas ações:**
- Approve cancellation, evidence, appeal and refund policy.
- Integrate provider chargebacks and evidence submission.
- Build the general operator queue, deadlines and appeal audit.
- Reconcile provider dispute states with Doke decisions.

**Gate de saída:**
- Every cancellation stage has deterministic financial effects.
- Participants see authorized evidence and deadlines.
- Support decisions are audited and reversible by policy.
- Provider chargeback states reconcile.

### REP-001 — Avaliações, reputação e recompra

**Objetivo:** Create trustworthy reputation from eligible completed orders and keep repeat hiring inside Doke.

**Estado:** maturidade 3/6; UI hybrid; servidor partial; staging staging canary; segurança partial; produção blocked.

**Evidência estática observada:** 3 arquivos no escopo; 4 referências a localStorage; 0 a sessionStorage; 2 referências mock; 2 referências de rede/Supabase; 0 marcadores de implementação pendente.

**Páginas:** `perfil.html`, `perfil-profissional.html`, `perfil-cliente.html`.

**Tabelas/autoridades de dados:** `reviews`, `orders`, `professional_profiles`.

**Evidências:**
- No mesmo ensaio HTTP do pagamento local, a avaliação anônima persistiu após a conclusão e a restrição de unicidade recusou a duplicata. RLS recusou a terceira conta como autora e ocultou a linha anônima na leitura direta. A RPC pública devolveu uma avaliação como Anônimo, sem IDs do autor e do pedido. A jornada contínua de avaliação em navegador permanece pendente.
- Review contracts and UI exist.
- Reviews repository is localStorage-first and reviews has RLS disabled.
- reviews now exposes published rows publicly and permits insertion only by the opposite participant of a completed order; self-review and open-order review canaries are denied.

**Bloqueadores:**
- **REP-B02 · CRITICAL · eligibility:** Remote one-review-per-completed-order constraint and moderation are not proven. _(Fase 10)_
- **REP-B03 · HIGH · reputation_model:** Canonical reputation, fraud resistance and dispute impact model are undefined. _(Fase 10)_
- **REP-B04 · MEDIUM · retention:** Rehire and loyalty economics are not implemented. _(Fase 10)_

**Próximas ações:**
- Prove one-review-per-order uniqueness and moderation lifecycle.
- Define canonical reputation aggregation, fraud resistance and dispute impact.
- Implement rehire flow before points/cashback.

**Gate de saída:**
- Only eligible participants review once per completed order.
- Moderation and appeals are auditable.
- Ratings are recalculated server-side.
- Repeat service flow remains linked to Doke transaction history.

### COM-001 — Comunidades, membros e moderação social

**Objetivo:** Move community membership, roles, posts, chat and sanctions from local browser authority to secure remote state.

**Estado:** maturidade 3/6; UI hybrid; servidor partial; staging staging canary; segurança partial; produção blocked.

**Evidência estática observada:** 7 arquivos no escopo; 53 referências a localStorage; 25 a sessionStorage; 3 referências mock; 7 referências de rede/Supabase; 0 marcadores de implementação pendente.

**Páginas:** `comunidade.html`, `comunidade-interna.html`.

**Tabelas/autoridades de dados:** `communities`, `community_members`, `community_posts`.

**Evidências:**
- Rich local community logic and local runtime domain contracts exist.
- Backend communities module is empty and all three core community tables have RLS disabled.
- Public/private discovery, membership, role management and posts now have server-side RLS with canonical owner membership and 18 rollback canaries.
- Members cannot self-assign moderator/owner, nonmembers cannot read or post in private communities, and owners cannot delete or downgrade the canonical owner row.

**Bloqueadores:**
- **COM-B02 · CRITICAL · server_authority:** Membership, roles, bans, invitations and posts are not server-canonical. _(Fase 11)_
- **COM-B03 · HIGH · realtime:** No community realtime publication or scalable channel policy is active. _(Fase 11)_
- **COM-B04 · HIGH · moderation:** Content reports, sanctions, appeals and media moderation are incomplete. _(Fase 12)_

**Próximas ações:**
- Implement server-canonical invitations, join requests, bans and appeals.
- Add scoped realtime and scalable channel policy.
- Complete content reports, sanctions and media moderation.

**Gate de saída:**
- Community state survives device changes and refreshes.
- Private communities are not enumerable.
- Role and ban actions are server-audited.
- Posts/messages support moderation, rate limits and appeals.

### CONTENT-001 — Workers, publicações, mídia e feed social

**Objetivo:** Provide remotely persisted, moderated and observable social content without weakening marketplace trust.

**Estado:** maturidade 2/6; UI local; servidor contract only; staging local e2e; segurança blocked; produção blocked.

**Evidência estática observada:** 6 arquivos no escopo; 0 referências a localStorage; 0 a sessionStorage; 4 referências mock; 1 referências de rede/Supabase; 0 marcadores de implementação pendente.

**Páginas:** `inicio.html`, `novidades.html`, `perfil.html`, `comunidade-interna.html`.

**Tabelas/autoridades de dados:** `community_posts`, `reports`.

**Evidências:**
- Publication/media/moderation contracts pass in local runtime.
- No canonical remote Workers/publications schema and service boundary is complete.

**Bloqueadores:**
- **CONTENT-B01 · CRITICAL · rls:** community_posts and reports have RLS disabled. _(Fase 1)_
- **CONTENT-B02 · HIGH · data_model:** Workers, before/after and generic publications lack a finalized remote model. _(Fase 12)_
- **CONTENT-B03 · HIGH · media_pipeline:** Video/image processing, limits, moderation and CDN lifecycle are incomplete. _(Fase 12)_

**Próximas ações:**
- Finalize content entity boundaries.
- Implement remote upload and moderation pipeline.
- Add feed pagination, abuse controls and deletion/retention policy.

**Gate de saída:**
- Content is remotely persisted and paginated.
- Uploads are validated and moderated.
- Delete, report and appeal flows are auditable.
- Feed ranking cannot bypass marketplace safety policies.

### ADM-001 — Administração, suporte e moderação

**Objetivo:** Let operators manage users, KYC, services, orders, payments, disputes and content without direct database edits.

**Estado:** maturidade 4/6; UI hybrid; servidor canonical; staging staging operational; segurança partial; produção blocked.

**Evidência estática observada:** 15 arquivos no escopo; 0 referências a localStorage; 0 a sessionStorage; 3 referências mock; 34 referências de rede/Supabase; 5 marcadores de implementação pendente.

**Páginas:** `admin.html`, `admin-verificacao.html`, `admin-anuncio-revisao.html`, `admin-pedidos-operacao.html`.

**Tabelas/autoridades de dados:** `admin_audit_events`, `audit_logs`, `reports`, `verification_events`, `service_moderation_events`.

**Edge Functions:** `order-event-operations`, `professional-verification-operations`, `financial-operations`, `service-moderation-operations`.

**Evidências:**
- Order operations, verification and service moderation admin surfaces exist.
- Generic support case management and unified audit authority are incomplete.
- audit_logs and reports now have operator RLS and least-privilege grants.
- Service moderation decisions moved behind service-moderation-operations with canonical admin/moderator validation and eight operator separation canaries.

**Bloqueadores:**
- **ADM-B03 · HIGH · backoffice_scope:** Users, payments, disputes, communities, content and support tickets are not unified in one operator workflow. _(Fase 13)_
- **ADM-B04 · HIGH · dual_control:** High-risk financial actions need dual approval and separation of duties. _(Fase 13)_

**Próximas ações:**
- Create unified case/audit model across users, payments, disputes, communities and content.
- Add dual-control for high-risk financial and identity actions.
- Implement support queues, notes, SLAs and appeals.

**Gate de saída:**
- Operators can resolve supported cases without SQL access.
- Every action records actor, reason, before/after and correlation ID.
- Sensitive actions require explicit approval rules.
- Support access is least-privilege and time-bounded.

### REL-001 — Observabilidade, incidentes, SLOs e proteção de mudanças

**Objetivo:** Detect, respond to and prevent order-domain degradation while governing risky changes.

**Estado:** maturidade 4/6; UI remote; servidor canonical; staging staging operational; segurança passed; produção candidate.

**Evidência estática observada:** 9 arquivos no escopo; 0 referências a localStorage; 0 a sessionStorage; 0 referências mock; 5 referências de rede/Supabase; 2 marcadores de implementação pendente.

**Páginas:** `admin-pedidos-operacao.html`.

**Tabelas/autoridades de dados:** `private.order_event_worker_runs`, `private.order_operational_alerts`, `private.order_operational_incident_cycles`, `private.order_operational_slo_reports`, `private.order_operational_changes`.

**Edge Functions:** `order-event-worker`, `order-event-operations`.
**Crons:** `doke-order-event-worker`, `doke-order-operational-alerts`, `doke-order-incident-escalation`, `doke-order-slo-daily-report`, `doke-order-change-protection`.

**Evidências:**
- Five operational crons are active.
- Order event operations Edge Function v8 is active with JWT.
- Private operational tables are not readable by anon/authenticated.
- Change decision ledger is immutable.

**Bloqueadores:**
- **REL-B01 · HIGH · scope:** Reliability controls cover orders deeply but not auth, messaging, payments, community and search to the same standard. _(Fase 14)_
- **REL-B02 · MEDIUM · deployment_integration:** CI/CD pipelines are not yet required to consume the change gate. _(Fase 14)_
- **REL-B03 · MEDIUM · telemetry:** Production-grade centralized logs, tracing and alert delivery providers are not connected. _(Fase 14)_

**Próximas ações:**
- Keep current order controls stable.
- Extend health/SLO patterns to critical domains after their server authority is complete.
- Integrate change gate into CI/CD and deployment metadata.

**Gate de saída:**
- Every critical domain has SLOs and actionable alerts.
- Deploys and migrations consume the gate automatically.
- Tracing links user request, event, worker and provider webhook.
- Restore and rollback drills are periodic.

### ANA-001 — Analytics, funil e economia do marketplace

**Objetivo:** Measure liquidity, conversion, retention, GMV and unit economics using trustworthy events.

**Estado:** maturidade 2/6; UI hybrid; servidor partial; staging local e2e; segurança partial; produção blocked.

**Evidência estática observada:** 4 arquivos no escopo; 0 referências a localStorage; 0 a sessionStorage; 0 referências mock; 4 referências de rede/Supabase; 0 marcadores de implementação pendente.

**Tabelas/autoridades de dados:** `service_metric_events`, `quote_template_application_events`, `quote_template_funnel_events`, `private.order_metric_events`.

**Evidências:**
- Service and quote-template metric events exist.
- No complete canonical funnel from acquisition through repeat transaction exists.
- ANA-A03/A05 contracts on PR #488 at 6eb8e55317a20f88f8ecb0f083c00c101b2afc59 belong to another source tree than P31 PR #566. Their earlier staging claims remain scoped to that lineage and do not upgrade this candidate; the ANA baseline 2026-09-26T23:59:00.000Z is not fresh governance authority for P31.

**Bloqueadores:**
- **ANA-B01 · HIGH · event_model:** Product event taxonomy, identity stitching and consent rules are incomplete. _(Fase 15)_
- **ANA-B02 · HIGH · business_metrics:** GMV, take rate, liquidity, retention, CAC and LTV are not consolidated. _(Fase 15)_
- **ANA-B03 · MEDIUM · data_quality:** Reconciliation and late-event contracts exist on ana/ana-001-foundation at 6eb8e55317a20f88f8ecb0f083c00c101b2afc59. Their exact-source integration, source/projection fingerprints and noninterference with this P31 candidate remain unrecertified; no source-domain mutation or maturity promotion is authorized. _(Fase 15)_

**Próximas ações:**
- Define canonical marketplace event taxonomy.
- Build server-side funnel and marketplace health projections.
- Add data quality checks and privacy controls.
- Reconcile only the required ANA-A03 identity, signed-proof and deduplication contracts and ANA-A05 fingerprint, unchanged-recomputation no-op and append-only revision contracts with the P31 isolated candidate. Keep browser activation and canonical source writes disabled; do not import the ANA branch wholesale.

**Gate de saída:**
- Core funnel metrics reconcile with transactional tables.
- Liquidity and retention are segmented by region/category.
- Event duplication and identity changes are handled.
- Metrics have owners and alert thresholds.

### LEGAL-001 — Jurídico, privacidade, confiança e políticas comerciais

**Objetivo:** Translate approved commercial and legal rules into enforceable product contracts.

**Estado:** maturidade 1/6; UI local; servidor none; staging absent; segurança blocked; produção blocked.

**Evidência estática observada:** 307 arquivos no escopo; 75 referências a localStorage; 10 a sessionStorage; 274 referências mock; 8 referências de rede/Supabase; 32 marcadores de implementação pendente.

**Evidências:**
- The master plan identifies legal, privacy and commercial decisions as mandatory.
- No approved legal policy package is present as an executable product authority.

**Bloqueadores:**
- **LEGAL-B01 · CRITICAL · legal:** Terms, Privacy Policy, Community Policy and marketplace intermediary role are not approved. _(Fase 2)_
- **LEGAL-B02 · CRITICAL · financial_policy:** Fees, refunds, escrow, taxation, receipts and chargeback responsibility are undefined legally. _(Fase 2)_
- **LEGAL-B03 · HIGH · privacy:** Consent, export, deletion, retention and anonymization flows are incomplete. _(Fase 2)_
- **LEGAL-B04 · HIGH · trust_safety:** Restricted categories, minors, sanctions and appeals need approved policy. _(Fase 2)_

**Próximas ações:**
- Engage legal/accounting specialists.
- Approve commercial and trust policies before real money.
- Map LGPD data lifecycle and user rights into technical requirements.

**Gate de saída:**
- Approved policies exist for every critical code rule.
- LGPD rights are implemented and tested.
- Payment and dispute policies align with PSP and accounting.
- Content/category rules are enforceable and appealable.

### WEB-001 — Fechamento do web, acessibilidade e performance

**Objetivo:** Remove production mocks, stabilize all page states and meet browser quality gates.

**Estado:** maturidade 3/6; UI hybrid; servidor partial; staging local e2e; segurança partial; produção blocked.

**Evidência estática observada:** 1017 arquivos no escopo; 280 referências a localStorage; 104 a sessionStorage; 238 referências mock; 565 referências de rede/Supabase; 11 marcadores de implementação pendente.

**Páginas:** `inicio.html`, `resultados.html`, `detalhe-anuncio.html`, `pedidos.html`, `mensagens.html`, `notificacoes.html`, `carteira.html`, `perfil.html`, `comunidade.html`.

**Evidências:**
- Extensive visual, lifecycle and responsive contracts exist.
- Global audit is still blocked by one pre-existing Home button contract failure.
- Runtime defaults remain mock/network-disabled.

**Bloqueadores:**
- **WEB-B01 · HIGH · runtime_cleanup:** Production paths still include mocks, localStorage fallbacks and provider query overrides. _(Fase 16)_
- **WEB-B02 · MEDIUM · governance:** Home Alterar CEP button violates canonical button contract. _(Fase 0)_
- **WEB-B03 · HIGH · quality:** Full real-data browser E2E and accessibility evidence is not consolidated for every core flow. _(Fase 16)_

**Próximas ações:**
- Complete domain authorities before removing fallbacks.
- Resolve known governance failure.
- Run real-data Playwright, accessibility, Lighthouse and browser compatibility gates.

**Gate de saída:**
- No production mock fallback exists in critical flows.
- All pages expose loading, empty, error, offline and retry states.
- Target viewports and accessibility gates pass.
- Performance budgets and browser support are documented.

### APP-001 — Aplicativos Android e iOS

**Objetivo:** Ship mobile apps using the same versioned backend authority as web.

**Estado:** maturidade 0/6; UI local; servidor none; staging absent; segurança blocked; produção blocked.

**Evidência estática observada:** 3485 arquivos no escopo; 723 referências a localStorage; 215 a sessionStorage; 939 referências mock; 1100 referências de rede/Supabase; 106 marcadores de implementação pendente.

**Evidências:**
- The repository contains responsive web and mobile shell work, but no native/cross-platform app project.

**Bloqueadores:**
- **APP-B01 · HIGH · implementation:** No Android/iOS application codebase, signing pipeline or store configuration exists. _(Fase 17)_
- **APP-B02 · HIGH · backend_dependency:** Versioned production API and push/deep-link contracts must be stable first. _(Fase 17)_

**Próximas ações:**
- Select mobile architecture after core API stabilizes.
- Define push, deep links, secure storage, offline and telemetry contracts.
- Create signed build and store review pipeline.

**Gate de saída:**
- Android and iOS builds pass device testing.
- Auth, payments, messages and deep links use the same server rules as web.
- Crash, performance and release telemetry are operational.
- Store policies and privacy disclosures are approved.

### BETA-001 — Beta fechado, operação regional e lançamento

**Objetivo:** Operate a controlled regional beta with real users, support, limits, evidence and go/no-go decisions.

**Estado:** maturidade 1/6; UI local; servidor contract only; staging static contract; segurança blocked; produção blocked.

**Evidência estática observada:** 39 arquivos no escopo; 3 referências a localStorage; 0 a sessionStorage; 17 referências mock; 3 referências de rede/Supabase; 0 marcadores de implementação pendente.

**Evidências:**
- Backend, product and launch readiness validators and static audits now exist.
- No real closed-beta cohort, operator rehearsal or go/no-go evidence exists yet.

**Bloqueadores:**
- **BETA-B01 · CRITICAL · core_dependencies:** Security, payments, messaging realtime, community authority and legal gates are incomplete. _(Fase 18)_
- **BETA-B02 · HIGH · real_evidence:** No supervised real-user beta evidence exists. _(Fase 18)_
- **BETA-B03 · HIGH · operations:** Support staffing, incident rota, category/region scope and financial limits are not finalized. _(Fase 18)_

**Próximas ações:**
- Do not schedule beta until mandatory dependencies pass.
- Start with one region and selected categories.
- Define support, limits, fraud review and rollback playbook.

**Gate de saída:**
- Go/no-go gate has real evidence and named approvers.
- Core flows complete with real accounts and controlled money.
- Support and incident response meet SLA.
- Expansion is driven by liquidity and retention metrics.

## Regras de atualização

1. Atualizar primeiro `config/domain-completion-matrix.json`.
2. Regenerar com `npm run write:domain-completion-matrix`.
3. Validar com `npm run audit:domain-completion-matrix`.
4. Um domínio só sobe de maturidade quando o gate de saída tiver evidência vinculada.
5. Snapshot de staging deve ser regenerado após migrations, grants, realtime, storage ou Edge Functions relevantes.
6. Relatórios históricos não podem promover maturidade sozinhos; o runtime e o staging atuais vencem.

## Próximo lote obrigatório

**SEC-001 — Segurança, RLS, grants e autoridade dos dados.** A execução deve começar por inventário e hardening em lotes pequenos, com testes negativos por persona e sem ativar mais escrita real antes do fechamento da superfície exposta.

_Documento gerado de forma determinística a partir de `config/domain-completion-matrix.json`. Baseline: 2026-09-21T22:01:28-03:00._
