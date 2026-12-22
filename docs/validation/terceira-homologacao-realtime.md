# Realtime de Mensagens na terceira homologação

Na configuração publicada, `messagesRealtimeEnabled` está desativado. A consulta ao projeto de staging encontrou apenas `community_posts` e `notifications` na publicação `supabase_realtime`. Mensagens consulta a API a cada oito segundos. No candidato local, também relê a decisão da proposta vigente da conversa ativa enquanto ela estiver pendente. A autorização continua na API e no banco.

O repositório realtime já usa Postgres Changes como sinal para reler os dados canônicos. A inscrição de conversas filtra pelo participante, mas a inscrição de mensagens não filtra por conversa. A aprovação sem alteração no estado do pedido continua invisível para esses sinais. A simples ativação das flags deixa essas duas lacunas.

## Solução para homologação futura

1. Manter um canal privado para a conversa ativa, com participação verificada no servidor e autorização RLS da inscrição. Fazer a leitura inicial e a ressincronização pela API das conversas com os mesmos filtros de acesso já existentes. Revisar a revogação de acesso e a troca de conta.
2. Emitir sinais sem corpo de mensagem, valores ou dados privados. Servem apenas para invalidar leituras de mensagens e de estado financeiro. Vincular a aprovação sem mudança de status ao evento canônico de aprovação. A UI obtém o estado financeiro apenas pelas leituras autorizadas.
3. Reutilizar a inscrição da conversa ativa. Desinscrever ao trocar de conversa, ao desmontar o controller, ao sair da conta e ao voltar à lista. Ignorar callbacks de uma geração anterior, inclusive quando a sessão muda com uma chamada em curso.
4. Relê-los ao entrar e ao reconectar, deduplicando notificações concorrentes e preservando a ordem pelos timestamps canônicos. Manter polling quando o canal estiver indisponível e nas verificações de integridade. Medir o custo da leitura periódica antes de mudar sua frequência.

## Evidência e aprovação

Homologar primeiro com os três papéis e um terceiro sem vínculo, incluindo entrega duplicada, sessão renovada, troca de conta, queda, reconexão e encerramento de canal. Medir latência ponta a ponta, chamadas à API, conexões simultâneas e carga de autorização em amostras repetidas. O teste precisa de transporte websocket real e das regras instaladas no projeto descartável. A ativação da publicação, das policies e da configuração de staging exige autorização específica.

Reversão operacional pela flag, com retorno imediato ao polling. Remover publicações e objetos incrementais somente após confirmar que nenhum consumidor ativo depende deles. Os dados e comandos financeiros permanecem na autoridade existente.
