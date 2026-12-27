'use strict';
// "Profissionais em destaque" não pode sumir só porque a biblioteca do banco chegou depois da página.
const assert=require('assert');
const fs=require('fs'),http=require('http'),path=require('path');const{chromium}=require('playwright');const root=process.cwd();
const T={'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.json':'application/json'};
// Banco simulado com um profissional; o que muda é só o tempo de chegada da biblioteca.
const SDK=`window.supabase={createClient:()=>{const data={public_profile_role_projection:[{user_id:'p1',role:'professional'}],user_profiles:[{user_id:'p1',display_name:'Carlos',username:'carlos'}]};const q=n=>{const p=new Proxy({},{get:(_,k)=>k==='then'?(a,b)=>Promise.resolve({data:data[n]||[],error:null}).then(a,b):()=>p});return p};return{from:q,rpc:()=>q('_'),auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:null}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},channel:()=>{const c={on:()=>c,subscribe:()=>c};return c},removeChannel(){},functions:{invoke:async()=>({data:null})}}}};`;
(async()=>{const server=http.createServer((req,res)=>{const f=path.join(root,decodeURIComponent(req.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);return res.end()}res.writeHead(200,{'content-type':T[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res)});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;const b=await chromium.launch();
const failures=[];
// [caso, atraso da biblioteca, biblioteca falha, há profissional, a seção fica]
for(const [name,delay,broken,people,stays,lateCode=0] of [['biblioteca na hora',0,false,true,true],['biblioteca atrasada',1500,false,true,true],['mais de 4,5 s',6000,false,true,true],['biblioteca não baixa',0,true,true,false],['não baixa antes de o código da seção chegar',0,true,true,false,1500],['não baixa e o código chega depois de 4,5 s',0,true,true,false,6000],['ninguém para mostrar',300,false,false,false]]){
const c=await b.newContext({viewport:{width:1280,height:800}});await c.route('**/*',async r=>{const u=r.request().url();if(lateCode&&u.includes('follows-repository'))await new Promise(x=>setTimeout(x,lateCode));if(u.startsWith(base))return r.continue();if(u.includes('supabase-js')){if(broken)return r.abort();await new Promise(x=>setTimeout(x,delay));return r.fulfill({status:200,contentType:'text/javascript',body:people?SDK:SDK.replace("[{user_id:'p1',role:'professional'}]",'[]')})}return r.fulfill({status:200,contentType:'text/javascript',body:''})});
const p=await c.newPage();await p.goto(base+'/inicio.html',{waitUntil:'domcontentloaded'});await p.waitForTimeout(delay+500);
const check=async where=>{
// Espera o estado esperado em vez do relógio: com a máquina carregada ele demora mais.
await (stays?p.locator('#professional-showcase-track:visible',{hasText:'Carlos'}).first().waitFor({timeout:15000}):p.locator('[data-home-list-region="professionals"]').first().waitFor({state:'detached',timeout:15000})).catch(()=>{});
const card=await p.locator('#professional-showcase-track:visible',{hasText:'Carlos'}).count()>0;const region=await p.locator('[data-home-list-region="professionals"]').count()>0;if(stays?!card:region)failures.push(name+' ('+where+'): '+(region?'seção sem o perfil':'seção removida'))};
await check('abrindo direto');
if(name==='biblioteca atrasada'){await p.evaluate(()=>window.DokeNavigate('resultados.html'));await p.waitForURL(/resultados/);await p.waitForTimeout(1500);await p.evaluate(()=>window.DokeNavigate('inicio.html'));await p.waitForURL(/inicio/);await p.waitForTimeout(3000);await check('voltando pela navegação');}
await c.close()}
{ // A busca de pessoas usa a mesma consulta.
const c=await b.newContext({viewport:{width:1280,height:800}});await c.route('**/*',async r=>{const u=r.request().url();if(u.startsWith(base))return r.continue();if(u.includes('supabase-js')){await new Promise(x=>setTimeout(x,1500));return r.fulfill({status:200,contentType:'text/javascript',body:SDK})}return r.fulfill({status:200,contentType:'text/javascript',body:''})});
const p=await c.newPage();await p.goto(base+'/resultados.html?type=users',{waitUntil:'domcontentloaded'});await p.locator('.results-user-card:visible',{hasText:'Carlos'}).waitFor({timeout:8000}).catch(()=>failures.push('busca de pessoas: não mostra o perfil'));await c.close()}
assert.deepStrictEqual(failures,[]);console.log('PASS profissionais em destaque: esperam a biblioteca');
await b.close();server.close()})().catch(e=>{console.error(e.message);process.exit(1)});
