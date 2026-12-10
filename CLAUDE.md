@AGENTS.md

## Deploy

### Runtime de API do staging (obrigatório após cada push)

O runtime `kontrat-staging-api-runtime` só atende quando `DOKE_STAGING_RELEASE_SHA` é igual ao commit publicado. Todo push em `codex/kontrat-integration-001-experimental-local` gera um deploy novo e, até o release ser declarado, pedidos respondem `503 DOKE_STAGING_RELEASE_NOT_READY`. Essa trava é intencional: não a remova do runtime.

Depois do push, rode:

```bash
npm run release:staging-runtime
```

O comando espera o deploy do commit publicado, atualiza as três variáveis (`DOKE_STAGING_RELEASE_SHA`, `DOKE_STAGING_RELEASE_ID`, `DOKE_STAGING_ROLLBACK_RELEASE_ID`), reimplanta o runtime e só termina com sucesso quando uma leitura com token inválido responde `401`.

- Para ver o que mudaria sem alterar nada: `npm run release:staging-runtime -- --dry-run`.
- Requer a Vercel CLI logada com acesso ao time `doke1`.
- O comando altera a Vercel de staging: exige autorização para ser executado, como qualquer deploy.
