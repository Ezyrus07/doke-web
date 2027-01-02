'use strict';

const assert = require('node:assert/strict');

const quote = value => "'" + String(value).replaceAll("'", "''") + "'";

async function testAttachmentAuthority(sql, migration, { client, professional, outsider }) {
  await sql(`
    alter table public.messages add column attachments jsonb default '[]';
    alter table storage.objects add column owner_id text, add column metadata jsonb;
    grant usage on schema storage to authenticated;
    grant select, insert on storage.objects to authenticated;
  `);
  await migration('20260802220000_msg_a05_transaction_attachment_lifecycle_contract.sql');
  await migration('20261215235000_transaction_attachment_signed_authority.sql');
  const order = await sql("select id from orders where external_id = 'catalog-authority-order';");
  const conversation = await sql(`select id from conversations where order_id = '${order}';`);
  assert.match(order, /^[a-f0-9-]{36}$/);
  assert.match(conversation, /^[a-f0-9-]{36}$/);

  const files = [{ name: 'photo.png', type: 'image/png', size: 100 }];
  const prepare = async (actor, kind, id, manifest = files) => JSON.parse(await sql(`
    set role service_role;
    select public.prepare_transaction_attachment_uploads_internal(
      '${actor}', '${kind}', '${id}', ${quote(JSON.stringify(manifest))}::jsonb);
  `)).items;
  const confirm = async (actor, items) => JSON.parse(await sql(String.raw`
    \set VERBOSITY verbose
    set role service_role;
    select public.confirm_transaction_attachment_uploads_internal('${actor}', array[
      ${items.map(item => quote(item.attachmentId) + '::uuid').join(', ')}
    ]);
  `)).items;
  const materialize = (actor, item, metadata = { size: item.size, mimetype: item.type }) => sql(`
    insert into storage.objects(bucket_id, name, owner_id, metadata) values
      ('transaction-attachments', ${quote(item.path)}, '${actor}', ${quote(JSON.stringify(metadata))}::jsonb);
  `);
  const status = item => sql(`select status from private.transaction_attachment_lifecycle where id = '${item.attachmentId}';`);
  const storageAccess = (actor, item) => sql(String.raw`
    set role authenticated;
    select set_config('request.jwt.claim.sub', '${actor}', false) \gset
    select count(*) from storage.objects where name = ${quote(item.path)};
  `);

  await assert.rejects(prepare(outsider, 'conversation', conversation), /DOKE_ATTACHMENT_RESOURCE_FORBIDDEN/);
  for (const [bad, code] of [
    [{ ...files[0], size: 0 }, 'SIZE_INVALID'],
    [{ ...files[0], size: 10485761 }, 'SIZE_INVALID'],
    [{ ...files[0], type: 'text/html' }, 'MIME_INVALID'],
    [{ ...files[0], type: 'audio/webm' }, 'MIME_INVALID']
  ]) {
    await assert.rejects(prepare(client, 'order', order, [bad]), new RegExp('DOKE_ATTACHMENT_' + code));
  }
  const [one, two] = await prepare(client, 'conversation', conversation, [...files, ...files]);
  await materialize(client, one);
  await assert.rejects(confirm(client, [one, two]), /DOKE_ATTACHMENT_UPLOAD_NOT_FOUND/);
  assert.equal(await status(one), 'pending', 'A partial batch must roll back confirmation.');
  await materialize(client, two, { size: 101, mimetype: 'text/html' });
  await assert.rejects(confirm(client, [one, two]), /DOKE_ATTACHMENT_UPLOAD_METADATA_MISMATCH/);
  assert.equal(await status(one), 'pending');
  await assert.rejects(confirm(professional, [one]), /DOKE_ATTACHMENT_NOT_FOUND/);
  const confirmed = await Promise.all([confirm(client, [one]), confirm(client, [one])]);
  assert.deepEqual(confirmed[0], confirmed[1], 'Lost confirmation must not require a new upload.');
  assert.equal(await storageAccess(client, one), '1');
  assert.equal(await storageAccess(professional, one), '1');
  assert.equal(await storageAccess(outsider, one), '0');

  const insertMessage = actor => sql(`insert into public.messages(conversation_id, sender_id, body, status, attachments)
    values ('${conversation}', '${actor}', 'Synthetic attachment', 'sent', ${quote(JSON.stringify([{ path: one.path }]))}::jsonb);`);
  await assert.rejects(insertMessage(professional), /DOKE_ATTACHMENT_MESSAGE_BINDING_INVALID/);
  await insertMessage(client);
  await assert.rejects(insertMessage(client), /DOKE_ATTACHMENT_MESSAGE_BINDING_INVALID/);
  assert.equal(await status(one), 'attached');
  await assert.rejects(sql(`select public.authorize_transaction_attachment_removal_internal('${client}', '${one.attachmentId}', 'message_removed');`),
    /DOKE_ATTACHMENT_ATTACHED_REMOVAL_FORBIDDEN/);

  const [attachedOrderFile] = await prepare(client, 'order', order);
  await materialize(client, attachedOrderFile);
  await confirm(client, [attachedOrderFile]);
  assert.equal(await status(attachedOrderFile), 'attached');
  await sql(`update private.transaction_attachment_lifecycle
    set intent_expires_at = now() - interval '1 minute' where id = '${two.attachmentId}';`);
  await assert.rejects(confirm(client, [two]), /P0001: DOKE_ATTACHMENT_UPLOAD_INTENT_EXPIRED/);
  const collect = () => sql('select attachment_id from public.list_transaction_attachment_cleanup_candidates_internal(100);');
  const collected = (await Promise.all([collect(), collect()])).filter(Boolean);
  assert.deepEqual(collected, [two.attachmentId]);
  assert.equal(await status(two), 'expired');
  await sql(`delete from storage.objects where name = ${quote(two.path)};
    select public.mark_transaction_attachment_cleanup_result_internal('${two.attachmentId}', true, null);`);
  assert.equal(await status(two), 'removed');
  assert.equal(await status(attachedOrderFile), 'attached');
  console.log('PostgreSQL: attachment authority, participant isolation, metadata, rollback, intent expiry and cleanup claim passed.');
}

module.exports = { testAttachmentAuthority };
