'use strict';

// Diagnostic audit. Network and writes stay blocked; mounted states use synthetic data.
const { readFile, mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { performance } = require('node:perf_hooks');

const origin = 'http://qa.invalid';
const widths = [390, 608, 810, 1024, 1366, 1920];
const scenarios = [
  { id: 'home', page: 'index', control: '[data-home-location-add]', expose: '[data-home-location-menu]' },
  { id: 'resultados', page: 'resultados', control: 'button[data-results-submit], button[type="submit"]' },
  { id: 'detalhe', page: 'detalhe-anuncio', expose: '[data-detail-hydration-ready]', control: '[data-favorite-toggle]', pair: ['#ad-detail-title','.ad-detail-provider-line'] },
  { id: 'gestao-anuncio', page: 'detalhe-anuncio', expose: '[data-detail-hydration-ready],[data-detail-owner-dashboard]', role: 'owner', control: '[data-detail-owner-edit]', auth: true },
  { id: 'perfil', page: 'meu-perfil', expose: '[data-profile-hydration-ready]', control: '[data-profile-media-trigger=avatar]', auth: true },
  { id: 'configuracoes', page: 'configuracoes', expose: '[data-settings-hydration-ready]', control: '#settings-sidebar-search', auth: true },
  { id: 'mensagens', page: 'mensagens', expose: '[data-messages-hydration-ready]', control: '[data-messages-composer-input]', chat: 'direct', auth: true },
  { id: 'pedidos', page: 'pedidos', expose: '[data-orders-hydration-ready=list]', control: '[data-orders-filter], [data-order-context-toggle]', auth: true },
  { id: 'agenda', page: 'pedidos', expose: '[data-orders-hydration-ready=planner]', control: '[data-orders-calendar-summary], [data-orders-month-next]', auth: true },
  { id: 'comunidades', page: 'comunidade', control: '[data-community-code-trigger]' },
  { id: 'comunidade-interna', page: 'comunidade-interna', expose: '[data-community-room],[data-community-hydration-content]', control: '[data-community-composer-input]', chat: 'room', auth: true },
  { id: 'notificacoes', page: 'notificacoes', expose: '[data-notifications-hydration-ready]', control: '[data-filter=all]', auth: true },
  { id: 'carteira', page: 'carteira', expose: '[data-wallet-hydration-ready]', control: '#wallet-statement-search', auth: true, redact: true },
  { id: 'ajuda', page: 'ajuda', control: '#help-center-search-input' },
  { id: 'orcamento', page: 'orcamento', expose: '[data-budget-hydration-ready]', control: '[data-step-next]', auth: true },
  { id: 'anunciar', page: 'anunciar-servico', expose: '[data-post-service-guard-ready]', control: '[data-step-next]', auth: true },
  { id: 'onboarding', page: 'tornar-profissional', expose: '[data-professional-onboarding-hydration-ready]', control: '[data-step-next]', auth: true },
  { id: 'modal', page: 'index', dialog: '[data-home-address-modal]', control: '[data-home-address-modal] button[aria-label]' },
  { id: 'worker', page: 'index', control: '[data-worker-trigger]' },
  { id: 'publicacoes', page: 'index', control: '[data-before-after-trigger]' },
  { id: 'kontrat-ia', page: 'pedidos', expose: '[data-orders-hydration-ready]', control: '#orders-assistant-dialog [data-close]', auth: true },
];

const mime = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.jpg':'image/jpeg', '.png':'image/png', '.svg':'image/svg+xml', '.webp':'image/webp', '.woff2':'font/woff2',
};

async function mount(page, root, scenario) {
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin || !['GET','HEAD'].includes(req.method())) return route.abort();
    const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!file.startsWith(root + path.sep)) return route.abort();
    const ext = path.extname(file);
    if (ext === '.js') return route.abort();
    try {
      const data = await readFile(file);
      const body = ext === '.html' ? data.toString().replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '') : data;
      return route.fulfill({ body, contentType: mime[ext] || 'application/octet-stream' });
    } catch {
      return route.fulfill({status:404,body:''});
    }
  });
  await page.goto(origin+'/'+scenario.page+'.html',{waitUntil:'load'});
  await page.evaluate(s => {
    const html = document.documentElement;
    html.dataset.authGuard='authorized';
    html.dataset.authRouteDecision='authorized';
    document.querySelectorAll('[data-doke-document-preloader],.doke-page-hydration-skeleton').forEach(e=>e.hidden=true);
    if (s.expose) document.querySelectorAll(s.expose).forEach(e=>{e.hidden=false; e.removeAttribute('aria-hidden');});
    const detail=document.querySelector('[data-detail-page-root]');
    if(detail){
      detail.dataset.pageHydration='ready';
      detail.dataset.viewState='ready';
      detail.dataset.detailLayoutState='service-view';
      detail.dataset.viewerRelation=s.role||'visitor';
    }
    if(s.id==='anunciar') html.dataset.professionalAccessState='allowed';
    if(s.chat==='direct'){
      const app=document.querySelector('.messages-app');
      if(app){
        app.dataset.messagesThreadState='selected';
        app.classList.add('messages-app--thread-open');
        document.body.classList.add('messages-thread-is-open');
        document.querySelector('[data-messages-thread-empty]')?.setAttribute('hidden','');
      }
    }
    if(s.chat==='room'){
      const app=document.querySelector('.community-room-layout');
      if(app) app.dataset.mobileView='thread';
    }
    if(s.chat){
      const field=document.querySelector(s.control);
      if(field) field.closest('form').hidden=false;
    }
    if(s.redact) document.querySelectorAll('[data-wallet-balance], [data-wallet-balance-value]').forEach(e=>e.textContent='—');
    if(s.dialog){
      const d=document.querySelector(s.dialog);
      if(d?.showModal){d.hidden=false;d.showModal();}
    }
  },scenario);
  if(scenario.id==='kontrat-ia'){
    await page.evaluate(()=>{
      const card=document.createElement('article');
      const order={card,id:'visual-fixture',title:'Pedido da bancada',status:'accepted',statusLabel:'Aceito',viewerRole:'professional'};
      const orderPage=document.querySelector('.orders-page');
      if(orderPage) orderPage.dataset.viewState='ready';
      window.DokeOrders={
        data:{clean:value=>String(value||'').trim(),readOrders:()=>[order]},
        intelligence:{classifyOrder:entry=>entry},
      };
    });
    await page.addScriptTag({content:await readFile(path.join(root,'assets/js/pages/pedidos/orders-ai-assistant.js'),'utf8')});
    await page.evaluate(()=>{
      document.dispatchEvent(new CustomEvent('doke:orders-list-hydrated'));
      window.DokeOrders.aiAssistant.open();
    });
  }
}

function measure(s) {
  const rect=e=>e.getBoundingClientRect();
  const css=e=>getComputedStyle(e);
  const visible=e=>Boolean(e?.getClientRects().length)&&css(e).visibility==='visible'&&!e.closest('[hidden],[inert]');
  const get=selector=>selector?[...document.querySelectorAll(selector)].find(visible):null;
  const dims=e=>{const b=rect(e);return [b.x,b.y,b.width,b.height].map(x=>Math.round(x*100)/100);};
  const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
  const rows=[];
  const push=(id,state,data={})=>rows.push({id,state,...data});
  const width=document.documentElement.scrollWidth;
  push('overflow',width>innerWidth+1?'alert':'pass',{delta:width-innerWidth});

  const pair=s.pair?.map(get);
  push('collision',pair?.every(Boolean)?(overlap(...pair.map(rect))?'alert':'pass'):'unmeasured');

  const control=get(s.control);
  const target=control&&!control.matches('input,textarea,select')?control:null;
  if(target){
    const b=rect(target);
    const clip=[];
    for(let ancestor=target.parentElement;ancestor&&ancestor!==document.body;ancestor=ancestor.parentElement){
      const host=rect(ancestor), style=css(ancestor);
      if(style.display!=='contents'&&host.width>0&&host.height>0&&/^(hidden|clip)$/.test(style.overflowX)&&(b.left<host.left-1||b.right>host.right+1))clip.push(ancestor.getAttribute('role')||ancestor.tagName);
    }
    push('cta',clip.length||b.left<-1||b.right>innerWidth+1?'alert':'pass',{clip,bounds:dims(target)});
  }else push('cta','unmeasured');

  const field=(control?.matches('input[placeholder],textarea[placeholder]')&&control)||get('main input[placeholder],main textarea[placeholder]');
  if(field){
    const st=css(field),ctx=document.createElement('canvas').getContext('2d');
    ctx.font=st.font;
    const available=field.clientWidth-parseFloat(st.paddingLeft)-parseFloat(st.paddingRight);
    const required=ctx.measureText(field.placeholder).width;
    const multiline=field.tagName==='TEXTAREA'&&st.whiteSpace!=='nowrap'&&field.rows>1;
    push('placeholder',multiline?'unmeasured':available+1<required?'alert':'pass',{available,required,selector:field.id||s.control});
  }else push('placeholder','unmeasured');

  const ring=s.chat&&control?control.closest('.doke-chat-composer__field'):null;
  if(ring){
    const a=css(ring),b=css(control);
    push('borders',parseFloat(a.borderLeftWidth)>0&&parseFloat(b.borderLeftWidth)>0?'alert':'pass',
      {outer:a.borderLeftWidth,inner:b.borderLeftWidth,separation:rect(control).left-rect(ring).left});
  }else push('borders','unmeasured');

  const cards=[...document.querySelectorAll('.orders-list .order-card,.service-card,[data-public-service-card]')].filter(visible);
  const first=cards[0], second=cards.find(e=>e!==first&&e.className===first?.className&&e.parentElement===first.parentElement);
  push('card',first&&second?(css(first).padding===css(second).padding&&css(first).fontSize===css(second).fontSize?'pass':'alert'):'unmeasured');
  if(control){
    const label=control.matches('input,textarea,select')?[...(control.labels||[])].find(e=>visible(e)&&e.contains(control)):null;
    const bounds=dims(control), hitBounds=label?dims(label):bounds;
    push('dimensions',hitBounds[2]<24||hitBounds[3]<24?'alert':'pass',{bounds,hitBounds,sampleMinimum:24});
  }else push('dimensions','unmeasured');
  return rows;
}

async function keyboard(page, selector) {
  if(!selector) return {id:'keyboard',state:'unmeasured'};
  const probe=await page.evaluate(s=>{
    const e=[...document.querySelectorAll(s)].find(n=>n.getClientRects().length&&getComputedStyle(n).visibility==='visible'&&!n.matches(':disabled')&&!n.closest('[hidden],[inert]'));
    if(!e) return null;
    const start=document.createElement('button');
    e.before(start);
    start.dataset.qaTabStart='';
    start.setAttribute('aria-label','Prova de foco local');
    e.dataset.qaTabTarget='';
    start.focus({preventScroll:true});
    return e.tabIndex;
  },selector);
  if(probe===null) return {id:'keyboard',state:'unmeasured'};
  await page.keyboard.press('Tab');
  return page.evaluate(()=>{
    const found=document.activeElement.hasAttribute('data-qa-tab-target');
    document.querySelector('[data-qa-tab-start]').remove();
    document.querySelector('[data-qa-tab-target]').removeAttribute('data-qa-tab-target');
    return {id:'keyboard',state:found?'pass':'alert'};
  });
}

async function skeleton(page, scenario) {
  if(scenario.id!=='detalhe') return {id:'skeleton',state:'unmeasured'};
  return page.evaluate(()=>{
    const host=document.querySelector('[data-detail-page-root]');
    const ready=host?.querySelector('[data-detail-hydration-ready]');
    const pending=host?.querySelector('[data-detail-hydration-skeleton]');
    const stages=[pending?.querySelector('.ad-gallery__stage'),ready?.querySelector('.ad-gallery__stage')];
    if(!ready||!pending||!stages.every(Boolean)) return {id:'skeleton',state:'unmeasured'};
    const size=e=>[e.getBoundingClientRect().width,e.getBoundingClientRect().height,getComputedStyle(e).borderTopLeftRadius];
    const loaded=size(stages[1]);
    ready.hidden=true;
    pending.hidden=false;
    host.dataset.pageHydration='hydrating';
    const waiting=size(stages[0]);
    pending.hidden=true;
    ready.hidden=false;
    host.dataset.pageHydration='ready';
    const state=!waiting[0]||!loaded[0]?'unmeasured':(Math.abs(loaded[0]-waiting[0])>2||Math.abs(loaded[1]-waiting[1])>2||loaded[2]!==waiting[2])?'alert':'pass';
    return {id:'skeleton',state,waiting,loaded};
  });
}

function summary(rows){
  const stats={pass:0,alert:0,unmeasured:0};
  for(const row of rows)for(const probe of row.probes)stats[probe.state]++;
  return stats;
}
async function run(root, output) {
  const start=performance.now();
  await mkdir(output,{recursive:true});
  const browser=await chromium.launch({
    executablePath:process.env.QA_CHROMIUM||undefined,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],
  });
  const rows=[];
  try {
    for(const scenario of scenarios){
      const context=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce'});
      const page=await context.newPage();
      page.setDefaultTimeout(4000);
      await page.setViewportSize({width:390,height:844});
      await mount(page,root,scenario);
      for(const width of widths){
        const height=width===390&&['modal','kontrat-ia'].includes(scenario.id)?430:[608,1024].includes(width)?480:width<1024?844:900;
        await page.setViewportSize({width,height});
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const probes=await page.evaluate(measure,scenario);
        probes.push(await skeleton(page,scenario),await keyboard(page,scenario.control));
        const reports=probes.filter(p=>p.state==='alert');
        const capture=reports.length?scenario.id+'-'+width+'.jpg':null;
        if(capture) await page.screenshot({path:path.join(output,capture),type:'jpeg',quality:68});
        rows.push({page:scenario.id,width,height,authRequired:!!scenario.auth,mode:'dom-fixture',probes,capture});
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  const report={elapsedMs:Math.round(performance.now()-start),summary:summary(rows),rows};
  await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({...report.summary,states:rows.length,elapsedMs:report.elapsedMs}));
}

if(require.main===module){
  if(!process.argv[2]||!process.argv[3]) throw Error('Use: node scripts/qa-visual-contracts.cjs <copia-efetiva> <diretorio-de-resultados>');
  run(path.resolve(process.argv[2]),path.resolve(process.argv[3])).catch(e=>{console.error(e);process.exitCode=1;});
}
