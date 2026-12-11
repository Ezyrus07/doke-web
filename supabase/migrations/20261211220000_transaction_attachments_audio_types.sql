-- Mensagens: libera formatos de áudio no balde privado transaction-attachments.
--
-- Contexto: o servidor de mensagens passou a aceitar áudio gravado no navegador
-- (audio/webm, audio/mp4, audio/ogg, audio/mpeg). O balde hoje só lista imagem,
-- PDF e vídeo, então o armazenamento recusaria o envio.
--
-- Escopo: só a lista de tipos do balde. Não altera política de acesso, limite de
-- tamanho (10 MB), visibilidade (privado) nem nenhum outro balde. Idempotente.
--
-- Desfazer (remove só os quatro tipos de áudio, mantendo o resto):
--   update storage.buckets
--      set allowed_mime_types = array(
--        select t from unnest(allowed_mime_types) as t
--         where t not in ('audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg'))
--    where id = 'transaction-attachments';
-- Atenção: depois de desfazer, arquivos de áudio já gravados continuam no balde
-- (não são apagados), mas novos envios de áudio voltam a ser recusados.

update storage.buckets
   set allowed_mime_types = array(
     select distinct t
       from unnest(coalesce(allowed_mime_types, array[]::text[])
                   || array['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg']) as t
      order by t)
 where id = 'transaction-attachments'
   and public = false;
