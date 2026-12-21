'use strict';
const assert = require('node:assert/strict');
const { createGateway } = require('../api/staging-gateway');
const host = 'doke-web-git-codex-kontrat-integration-001-experim-05cf6f-doke1.vercel.app';
const origin = 'https://' + host;
const api = 'https://kontrat-staging-api-runtime-git-codex-kontrat-inte-98c5d1-doke1.vercel.app';
const branch = 'codex/kontrat-integration-001-experimental-local';
const env = { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: branch, DOKE_STAGING_GATEWAY_BYPASS: 'synthetic-test-secret' };
const requests = [];
const fetchImpl = async (url, options) => {
  requests.push({ url, options });
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json', 'Set-Cookie': 'never-forward', 'x-doke-runtime-contract': 'ord-a08-staging-release-v1' } });
};
const handler = createGateway({env, fetchImpl});
function input(path='/orders', method='GET', headers={}) {
  return { url: '/api/staging-gateway?path='+encodeURIComponent(path), method, headers: { host, authorization: 'Bearer synthetic-session', 'sec-fetch-site':'same-origin', ...headers }};
}
async function call(req, fn=handler) {
  const res = { headers:{}, setHeader(k,v){this.headers[k.toLowerCase()]=v}, end(body){this.body=body} };
  await fn(req,res);
  return res;
}
(async()=>{
  let r = await call(input('/orders?status=open'));
  assert.equal(r.statusCode,200);
  assert.equal(requests[0].url,api+'/orders?status=open');
  assert.equal(requests[0].options.headers.authorization,'Bearer synthetic-session');
  assert.equal(requests[0].options.headers['x-vercel-protection-bypass'],'synthetic-test-secret');
  assert.equal(requests[0].options.headers.Origin,origin);
  assert.equal(requests[0].options.redirect,'manual');
  assert.equal(r.headers['set-cookie'],undefined);
  assert.equal(r.headers['cache-control'],'no-store');
  assert.equal(r.headers['x-doke-runtime-contract'],'ord-a08-staging-release-v1');
  const post = input('/orders','POST',{origin,'content-type':'application/json','x-idempotency-key':'id-1','x-doke-request-nonce':'nonce-1','x-doke-request-issued-at':'fresh','cookie':'sso-cookie','x-vercel-protection-bypass':'spoof','x-forwarded-host':'spoof'});
  post.body={serviceId:'test'};
  r=await call(post);
  assert.equal(r.statusCode,200);
  assert.equal(requests[1].options.body,JSON.stringify(post.body));
  assert.equal(requests[1].options.headers['x-idempotency-key'],'id-1');
  assert.equal(requests[1].options.headers['x-doke-request-nonce'],'nonce-1');
  assert.equal(requests[1].options.headers['x-doke-request-issued-at'],'fresh');
  assert.equal(requests[1].options.headers.cookie,undefined);
  assert.equal(requests[1].options.headers['x-forwarded-host'],undefined);
  assert.equal(requests[1].options.headers['x-vercel-protection-bypass'],'synthetic-test-secret');
  for (const action of ['accept', 'decline', 'proposal/approve']) {
    const command = input('/orders/abc/'+action,'POST',{origin,'content-type':'application/json','x-idempotency-key':'id-'+action});
    command.body = {};
    assert.equal((await call(command)).statusCode,200,action);
    assert.equal(requests.at(-1).url,api+'/orders/abc/'+action);
  }
  const localHandler = createGateway({env:{...env,DOKE_ENABLE_LOCAL_ORDER_GATEWAY:'1'},fetchImpl});
  const localPost = (path) => ({...input(path,'POST',{origin:'http://127.0.0.1:5501','content-type':'application/json','sec-fetch-site':'cross-site'}),body:{}});
  assert.equal((await call(localPost('/orders/abc/accept'),localHandler)).statusCode,200);
  assert.equal((await call(localPost('/orders/abc/proposal/approve'),localHandler)).statusCode,200);
  assert.equal((await call(localPost('/orders/abc/remove-from-list'),localHandler)).statusCode,200);
  for (const path of ['/orders/abc/charge','/orders/abc/complete','/orders/abc/status','/orders/abc']) {
    assert.equal((await call(localPost(path),localHandler)).statusCode,403,path);
  }
  for (const path of ['/orders/abc/conversation','/conversations/abc/messages','/conversations/abc/read']) {
    assert.equal((await call(localPost(path),localHandler)).statusCode,200,path);
    assert.equal(requests.at(-1).url,api+path);
  }
  for (const path of ['/conversations/abc/order','/conversations/abc/messages/remove','/conversations/abc','/conversations']) {
    assert.equal((await call(localPost(path),localHandler)).statusCode,403,path);
  }
  const forwarded = requests.length;
  for(const [req,status] of [
    [input('/orders/abc/accept','POST',{origin:'https://attacker.example'}),403],
    [input('/orders/abc/status','POST',{origin}),403],
    [input('/orders','GET',{host:'unknown.example'}),404],
    [input('/orders','GET',{authorization:''}),401],
    [input('/orders','POST'),403],
    [input('/orders','POST',{origin:'https://attacker.example'}),403],
    [input('/orders','GET',{'sec-fetch-site':'cross-site'}),403],
    [input('/admin/audit-events'),403],
    [input('/wallet/bank-account','POST',{origin}),403],
    [input('/orders/abc/charge','POST',{origin}),403],
    [input('/orders/abc','DELETE',{origin}),405],
    [input('//attacker.example/orders'),400],
    [input('/orders/../admin'),400],
    [input('/orders/%2Fadmin'),400],
    [input('/orders#fragment'),400],
    [{...input(),url:'/api/staging-gateway?path=%2Forders&path=%2Fadmin'},400],
    [{...input(),url:'/api/staging-gateway?path=%2Forders&unexpected=1'},400],
    [{...post,headers:{...post.headers,'content-type':'text/plain'}},415],
    [{...post,body:'{invalid'},400],
    [{...post,body:{x:'a'.repeat(1024*1024)}},413],
  ]) assert.equal((await call(req)).statusCode,status,req.url);
  assert.equal(requests.length,forwarded,'blocked requests must never reach upstream');
  for(const [overrides,status] of [[{VERCEL_ENV:'production'},404],[{VERCEL_GIT_COMMIT_REF:'other'},404],[{DOKE_STAGING_GATEWAY_BYPASS:''},503]]) {
    assert.equal((await call(input(),createGateway({env:{...env,...overrides},fetchImpl}))).statusCode,status);
  }
  const redirect = createGateway({env,fetchImpl:async()=>new Response('',{status:302,headers:{Location:'https://attacker.example'}})});
  assert.equal((await call(input(),redirect)).statusCode,502);
  const html = createGateway({env,fetchImpl:async()=>new Response('<html>login</html>',{status:200,headers:{'Content-Type':'text/html'}})});
  assert.equal((await call(input(),html)).statusCode,502);
  const errorResponse = createGateway({env,fetchImpl:async()=>new Response('{"ok":false,"error":{"code":"DOKE_UNAUTHORIZED"}}',{status:401,headers:{'Content-Type':'application/json'}})});
  r=await call(input(),errorResponse);assert.equal(r.statusCode,401);assert.equal(JSON.parse(r.body).error.code,'DOKE_UNAUTHORIZED');
  console.log('Staging gateway security and forwarding tests passed (zero external requests).');
})().catch(e=>{console.error(e);process.exitCode=1});
