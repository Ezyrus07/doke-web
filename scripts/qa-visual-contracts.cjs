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
  { id: 'resultados', page: 'resultados', control: 'button[data-results-submit], button[type="submit"]', cardSelector: '[data-results-grid] .doke-ad-card--results' },
  { id: 'detalhe', page: 'detalhe-anuncio', expose: '[data-detail-hydration-ready]', control: '[data-favorite-toggle]', pair: ['#ad-detail-title','.ad-detail-provider-line'] },
  { id: 'gestao-anuncio', page: 'detalhe-anuncio', expose: '[data-detail-hydration-ready],[data-detail-owner-dashboard],[data-detail-owner-actions]', role: 'owner', control: '[data-detail-owner-edit]', auth: true },
  { id: 'perfil', page: 'meu-perfil', expose: '[data-profile-hydration-ready]', control: '[data-profile-media-trigger=avatar]', auth: true },
  { id: 'configuracoes', page: 'configuracoes', expose: '[data-settings-hydration-ready],[data-settings-nav]', control: '#settings-sidebar-search', auth: true },
  { id: 'mensagens', page: 'mensagens', expose: '[data-messages-hydration-ready]', control: '[data-messages-composer-input]', chat: 'direct', auth: true },
  { id: 'pedidos', page: 'pedidos', expose: '[data-orders-hydration-ready=list],[data-orders-hydration-ready=filters-entry]', control: '[data-orders-filter-toggle]', auth: true },
  { id: 'agenda', page: 'pedidos', expose: '[data-orders-hydration-ready=planner]', control: '[data-orders-calendar-summary], [data-orders-month-next]', auth: true },
  { id: 'comunidades', page: 'comunidade', control: '[data-community-code-trigger]' },
  { id: 'comunidade-interna', page: 'comunidade-interna', expose: '[data-community-room],[data-community-hydration-content]', control: '[data-community-composer-input]', chat: 'room', auth: true },
  { id: 'notificacoes', page: 'notificacoes', expose: '[data-notifications-hydration-ready]', control: '[data-notifications-filters-toggle], [data-notification-action]', cardSelector: '.notification-card--order', auth: true },
  { id: 'pagamento', page: 'pagamento-profissional', expose: '[data-payment-hydration-ready]', control: '[data-payment-submit]', keyboardControl: 'input[name=payment-method]:checked', auth: true },
  { id: 'carteira', page: 'carteira', expose: '[data-wallet-hydration-ready]', control: '#wallet-statement-search', auth: true, redact: true },
  { id: 'ajuda', page: 'ajuda', control: '#help-center-search-input', cardSelector: '.help-topic-card[data-help-card]' },
  { id: 'orcamento', page: 'orcamento', expose: '[data-budget-hydration-ready]', control: '[data-step-next]', auth: true },
  { id: 'anunciar', page: 'anunciar-servico', expose: '[data-post-service-guard-ready]', control: '[data-step-next]', auth: true },
  { id: 'onboarding', page: 'tornar-profissional', expose: '[data-professional-onboarding-hydration-ready]', control: '[data-step-next]', auth: true },
  { id: 'login', page: 'auth/login', control: '[data-auth-submit]', authView: 'login' },
  { id: 'cadastro', page: 'auth/cadastro', control: '[data-auth-submit]', authView: 'signup' },
  { id: 'cadastro-confirmacao', page: 'auth/cadastro', control: '[data-confirmation-panel] a', authView: 'confirmation' },
  { id: 'recuperacao', page: 'auth/esqueci-senha', control: '[data-auth-password-recovery] [data-auth-submit]', authView: 'request' },
  { id: 'recuperacao-validando', page: 'auth/esqueci-senha', control: '[data-auth-password-reset] .auth-footer a', authView: 'checking' },
  { id: 'recuperacao-pronta', page: 'auth/esqueci-senha', control: '[data-auth-password-reset] [data-auth-submit]', authView: 'ready' },
  { id: 'recuperacao-invalida', page: 'auth/esqueci-senha', control: '[data-auth-reset-invalid] a', authView: 'invalid' },
  { id: 'modal', page: 'index', dialog: '[data-home-address-modal]', control: '[data-home-address-modal] button[aria-label]' },
  { id: 'worker', page: 'index', expose: '[data-home-hydration-ready]', control: '[data-worker-trigger]', cardSelector: '[data-worker-trigger]' },
  { id: 'publicacoes', page: 'index', expose: '[data-home-hydration-ready]', control: '[data-before-after-trigger]', cardSelector: '.publication-card--photo[data-before-after-trigger]' },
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
    if(['worker','publicacoes'].includes(s.id)){
      const host=document.querySelector('[data-state-boundary="index"]');
      if(host) host.dataset.pageHydration='ready';
    }
    if(s.id==='perfil'){
      const host=document.querySelector('[data-state-boundary="meu-perfil"]');
      if(host){
        host.dataset.viewState='ready';
        host.dataset.pageHydration='ready';
        host.dataset.ownerProfileConfirmed='true';
      }
    }
    const detail=document.querySelector('[data-detail-page-root]');
    if(detail){
      detail.dataset.pageHydration='ready';
      detail.dataset.viewState='ready';
      detail.dataset.detailLayoutState='service-view';
      detail.dataset.viewerRelation=s.role||'visitor';
    }

    if(s.id==='configuracoes'){
      const panels=document.querySelector('[data-settings-hydration-ready]');
      panels.removeAttribute('data-settings-panel-skeleton');
      panels.inert=false;
    }
    if(s.id==='notificacoes'){
      const ready=document.querySelector('[data-notifications-hydration-ready]');
      document.querySelector('[data-notifications-hydration-skeleton]').hidden=true;
      // Local synthetic rows follow the page renderer's common feed anatomy.
      for(const [index,title] of ['Pedido recebido','Pedido atualizado'].entries()){
        const row=document.createElement('article');
        row.className='notification-card notification-card--order doke-card doke-notification-card';
        row.dataset.notificationId='visual-fixture-'+index;
        row.innerHTML='<span class="notification-card__icon doke-avatar">K</span>'
          +'<div class="notification-card__body"><h3 class="notification-card__title">'+title+'</h3>'
          +'<p class="notification-card__summary">Atualizacao do seu pedido.</p>'
          +'<div class="notification-card__meta"><span>Pedido</span><time>Hoje</time></div>'
          +'<button class="notification-card__primary doke-btn doke-btn--soft doke-btn--sm" type="button" data-notification-action>Abrir pedido</button></div>';
        ready.append(row);
      }
    }
    if(s.id==='pagamento'){
      const host=document.querySelector('[data-payment-page]');
      host.dataset.pageHydration='ready';
      host.dataset.viewState='ready';
      document.body.dataset.pageHydration='ready';
      host.querySelector('[data-payment-hydration-skeleton]').hidden=true;
    }
    if(s.authView==='confirmation') document.querySelector('[data-confirmation-panel]').classList.remove('is-hidden');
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

  if(scenario.id==='resultados'){
    await page.addScriptTag({content:await readFile(path.join(root,'assets/js/components/public-service-card.js'),'utf8')});
    await page.evaluate(()=>{
      const layout=document.querySelector('[data-results-layout]');
      const grid=document.querySelector('[data-results-grid]');
      layout.hidden=false;
      grid.hidden=false;
      layout.dataset.resultsMode=grid.dataset.resultsMode='services';
      for(const [index,title] of ['Pintura residencial','Reparo de paredes','Pintura de fachada'].entries()){
        const service={id:'visual-service-'+index,title,professionalName:'Profissional de teste',city:'Salvador',state:'BA'};
        grid.append(window.Doke.publicServiceCard.create(service,{results:true}));
      }
    });
  }
  if(scenario.id==='pedidos'){
    await page.evaluate(()=>{
      const user={id:'visual-client',role:'client'};
      window.Doke={session:{getCurrentUser:()=>user}};
      const orders=['Pintura residencial','Pintura residencial, reparo de paredes e acabamento de fachada para condominio'].map((serviceTitle,index)=>({
        id:'visual-order-'+index,clientId:user.id,serviceTitle,status:'pending',
        statusLabel:'Aguardando resposta',providerName:'Profissional de teste',location:'Salvador, BA',
        createdAt:'2026-12-01T12:00:00.000Z'
      }));
      window.DokeOrders={experience:{load:async()=>({data:orders})}};
    });
    await page.addScriptTag({content:await readFile(path.join(root,'assets/js/pages/pedidos-local-orders.js'),'utf8')});
    const rows=await page.evaluate(async ()=>{
      const orders=await window.DokeHydrateLocalOrders({accessGranted:true});
      document.querySelectorAll('[data-orders-hydration-skeleton]').forEach(element=>element.hidden=true);
      return {data:orders.length,cards:document.querySelectorAll('.orders-list .order-card').length};
    });
    if(rows.data!==2||rows.cards!==2) throw new Error('Orders fixture did not render its two cards');
  }
  if(scenario.page==='auth/esqueci-senha'){
    await page.evaluate(state=>{
      const reset=state!=='request';
      window.DOKE_AUTH_RECOVERY_BOOT={requested:reset};
      window.DokeAuth={
        passwordAuthority:{getRecoveryState:()=>({status:state,active:state==='ready'})},
        initializePasswordRecovery:()=>Promise.resolve(),
        requestPasswordRecovery:()=>{throw Error('Network disabled in visual audit');},
        completePasswordRecovery:()=>{throw Error('Network disabled in visual audit');},
      };
    },scenario.authView);
    await page.addScriptTag({content:await readFile(path.join(root,'assets/js/pages/auth-password-pages.js'),'utf8')});
  }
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
  push('collision',!s.pair?'not_applicable':pair?.every(Boolean)?(overlap(...pair.map(rect))?'alert':'pass'):'unmeasured',!s.pair?{reason:'no configured collision pair'}:!pair?.every(Boolean)?{reason:'collision target not visible'}:{});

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
  }else push('cta',control?'not_applicable':'unmeasured',{reason:control?'sample is a form field':'sample control not visible'});

  const field=(control?.matches('input[placeholder],textarea[placeholder]')&&control)||get('main input[placeholder],main textarea[placeholder]');
  if(field){
    const st=css(field),ctx=document.createElement('canvas').getContext('2d');
    ctx.font=st.font;
    const available=field.clientWidth-parseFloat(st.paddingLeft)-parseFloat(st.paddingRight);
    const required=ctx.measureText(field.placeholder).width;
    const multiline=field.tagName==='TEXTAREA'&&st.whiteSpace!=='nowrap'&&field.rows>1;
    push('placeholder',multiline?'not_applicable':available+1<required?'alert':'pass',{available,required,selector:field.id||s.control});
  }else push('placeholder','unmeasured',{reason:'no visible placeholder sample'});

  const ring=s.chat&&control?control.closest('.doke-chat-composer__field'):null;
  if(ring){
    const a=css(ring),b=css(control);
    push('borders',parseFloat(a.borderLeftWidth)>0&&parseFloat(b.borderLeftWidth)>0?'alert':'pass',
      {outer:a.borderLeftWidth,inner:b.borderLeftWidth,separation:rect(control).left-rect(ring).left});
  }else push('borders',s.chat?'unmeasured':'not_applicable',{reason:s.chat?'chat field wrapper not visible':'not a chat composer'});

  const cards=[...document.querySelectorAll(s.cardSelector||'.orders-list .order-card,.service-card,[data-public-service-card]')].filter(visible);
  const first=cards[0], second=cards.find(e=>e!==first&&(s.cardSelector||e.className===first?.className)&&e.parentElement===first.parentElement);
  if(first&&second){
    const firstStyle=css(first), secondStyle=css(second);
    const properties=['padding','fontSize','borderRadius','borderTopWidth','boxShadow'];
    if(parseFloat(firstStyle.borderTopWidth)>0||parseFloat(secondStyle.borderTopWidth)>0)
      properties.push('borderTopColor');
    const differences=properties.filter(property=>firstStyle[property]!==secondStyle[property])
      .map(property=>({property,first:firstStyle[property],second:secondStyle[property]}));
    push('card',differences.length?'alert':'pass',{differences});
  }else push('card','unmeasured',{reason:'no comparable visible card pair'});
  if(control){
    const label=control.matches('input,textarea,select')?[...(control.labels||[])].find(e=>visible(e)&&e.contains(control)):null;
    const bounds=dims(control), hitBounds=label?dims(label):bounds;
    push('dimensions',hitBounds[2]<24||hitBounds[3]<24?'alert':'pass',{bounds,hitBounds,sampleMinimum:24});
  }else push('dimensions','unmeasured',{reason:'sample control not visible'});
  return rows;
}

async function keyboard(page, selector) {
  if(!selector) return {id:'keyboard',state:'not_applicable',reason:'no configured control'};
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
  if(probe===null) return {id:'keyboard',state:'unmeasured',reason:'no visible enabled control'};
  await page.keyboard.press('Tab');
  return page.evaluate(()=>{
    const found=document.activeElement.hasAttribute('data-qa-tab-target');
    if(found) document.activeElement.blur();
    document.querySelector('[data-qa-tab-start]').remove();
    document.querySelector('[data-qa-tab-target]').removeAttribute('data-qa-tab-target');
    return {id:'keyboard',state:found?'pass':'alert'};
  });
}

async function skeleton(page, scenario) {
  const listSurfaces={
    pedidos:['[data-orders-hydration-skeleton="list"]','[data-orders-hydration-ready="list"]','.orders-card-skeleton','.order-card'],
    resultados:['[data-results-hydration-skeleton]','[data-results-hydration-ready]','.results-hydration-skeleton__card','.doke-ad-card--results']
  };
  if(listSurfaces[scenario.id]) return page.evaluate(([pendingSelector,readySelector,placeholderSelector,cardSelector])=>{
    const pending=document.querySelector(pendingSelector);
    const ready=document.querySelector(readySelector);
    const read=element=>{
      const bounds=element.getBoundingClientRect();
      const style=getComputedStyle(element);
      return {x:bounds.x,width:bounds.width,height:bounds.height,radius:style.borderRadius,
        border:style.borderTopWidth==='0px'||style.borderTopColor==='rgba(0, 0, 0, 0)'?'none':style.borderTop,
        shadow:style.boxShadow};
    };
    const loaded=read(ready.querySelector(cardSelector));
    const orderHeights=cardSelector==='.order-card'?[...ready.querySelectorAll(cardSelector)].map(card=>card.getBoundingClientRect().height):[];
    const pendingWasHidden=pending.hidden;
    const readyWasHidden=ready.hidden;
    let waiting;
    try{
      ready.hidden=true;
      pending.hidden=false;
      waiting=read(pending.querySelector(placeholderSelector));
    }finally{
      pending.hidden=pendingWasHidden;
      ready.hidden=readyWasHidden;
    }
    if(!loaded.width||!waiting.width)
      return {id:'skeleton',state:'unmeasured',reason:'a comparison card is not visible',waiting,loaded};
    const matches=Math.abs(loaded.x-waiting.x)<=2&&Math.abs(loaded.width-waiting.width)<=2
      &&loaded.radius===waiting.radius&&loaded.border===waiting.border&&loaded.shadow===waiting.shadow;
    const heightDeltas=orderHeights.map(height=>Math.round((waiting.height-height)*100)/100);
    // Allow a single compact control of variance for the two representative order titles.
    const heightMatches=heightDeltas.every(delta=>Math.abs(delta)<=32);
    const scope=orderHeights.length?'card surface, horizontal geometry and sample height':'card surface and horizontal geometry';
    return {id:'skeleton',state:matches&&heightMatches?'pass':'alert',scope,waiting,loaded,
      ...(orderHeights.length?{orderHeights,heightDeltas,allowedHeightDelta:32}:{})};
  },listSurfaces[scenario.id]);

  if(scenario.id==='notificacoes'||scenario.id==='configuracoes') return page.evaluate(id=>{
    const notification=id==='notificacoes';
    const pending=document.querySelector(notification?'[data-notifications-hydration-skeleton]':'[data-settings-hydration-pending]');
    const ready=document.querySelector(notification?'[data-notifications-hydration-ready]':'[data-settings-hydration-ready]');
    const pendingRow=notification?pending.querySelector('.notifications-hydration-state__row'):pending;
    const loadedRow=ready.querySelector(notification?'.notification-card':'.settings-panel.is-active .settings-card');
    const sample=element=>{
      const {width,x}=element.getBoundingClientRect();
      const style=getComputedStyle(element);
      return {width,x,radius:style.borderRadius,borderWidth:style.borderTopWidth,borderColor:style.borderTopColor,shadow:style.boxShadow};
    };
    const loaded=sample(loadedRow);
    const original={pending:pending.hidden,ready:ready.hidden};
    let waiting;
    try{
      ready.hidden=true;
      pending.hidden=false;
      waiting=sample(pendingRow);
    }finally{
      pending.hidden=original.pending;
      ready.hidden=original.ready;
    }
    if(!notification&&innerWidth<1181&&!waiting.width)
      return {id:'skeleton',state:'not_applicable',reason:'desktop bootstrap panel is hidden at this viewport'};
    if(!loaded.width||!waiting.width)
      return {id:'skeleton',state:'unmeasured',reason:'a comparison surface is not visible',waiting,loaded};
    const surfaceMatches=Math.abs(loaded.x-waiting.x)<=2&&Math.abs(loaded.width-waiting.width)<=2
      &&loaded.radius===waiting.radius&&loaded.borderWidth===waiting.borderWidth
      &&loaded.borderColor===waiting.borderColor&&loaded.shadow===waiting.shadow;
    return {id:'skeleton',state:surfaceMatches?'pass':'alert',scope:'surface chrome and horizontal geometry',waiting,loaded};
  },scenario.id);

  if(scenario.id==='pagamento') return page.evaluate(async ()=>{
    const host=document.querySelector('[data-payment-page]');
    const ready=[...host.querySelectorAll('[data-payment-hydration-ready]')];
    const pending=host.querySelector('[data-payment-hydration-skeleton]');
    const selectors=[
      ['.payment-method-card','.payment-hydration-skeleton__card--method'],
      ['.payment-review','.payment-hydration-skeleton__card--review'],
      ['.payment-summary__card','.payment-hydration-skeleton__summary']
    ];
    const settle=async ()=>{
      host.getBoundingClientRect();
      await Promise.allSettled(host.getAnimations({subtree:true}).filter(a=>a instanceof CSSTransition).map(a=>a.finished));
    };
    const read=column=>selectors.map(pair=>{
      const el=host.querySelector(pair[column]),r=el.getBoundingClientRect(),c=getComputedStyle(el);
      return {x:r.x,y:r.y,w:r.width,h:r.height,radius:c.borderRadius,border:c.borderTopColor,shadow:c.boxShadow};
    });
    await settle();
    const loaded=read(0);
    let waiting;
    try{
      ready.forEach(e=>e.hidden=true);
      pending.hidden=false;
      document.body.dataset.pageHydration=host.dataset.pageHydration='hydrating';
      host.dataset.viewState='loading';
      await settle();
      waiting=read(1);
    }finally{
      pending.hidden=true;
      ready.forEach(e=>e.hidden=false);
      document.body.dataset.pageHydration=host.dataset.pageHydration='ready';
      host.dataset.viewState='ready';
    }
    // Text-dependent checkout heights permit one small spacing unit of drift.
    const state=loaded.some((a,i)=>!a.w||!waiting[i].w)?'unmeasured':loaded.some((a,i)=>{
      const b=waiting[i];
      return Math.abs(a.x-b.x)>2||Math.abs(a.w-b.w)>2||Math.abs(a.y-b.y)>12||Math.abs(a.h-b.h)>12||a.radius!==b.radius||a.border!==b.border||a.shadow!==b.shadow;
    })?'alert':'pass';
    return {id:'skeleton',state,waiting,loaded};
  });
  if(scenario.id!=='detalhe') return {id:'skeleton',state:'unmeasured',reason:'no skeleton parity probe implemented for scenario'};
  return page.evaluate(async ()=>{
    const host=document.querySelector('[data-detail-page-root]');
    const ready=host?.querySelector('[data-detail-hydration-ready]');
    const pending=host?.querySelector('[data-detail-hydration-skeleton]');
    const stages=[pending?.querySelector('.ad-gallery__stage'),ready?.querySelector('.ad-gallery__stage')];
    if(!ready||!pending||!stages.every(Boolean)) return {id:'skeleton',state:'unmeasured'};
    async function settledSize(stage) {
      // Flush layout so a breakpoint change schedules its CSS transitions before sampling.
      stage.getBoundingClientRect();
      const transitions = [];
      for (let element = stage; element; element = element.parentElement) {
        transitions.push(...element.getAnimations().filter(animation => animation instanceof CSSTransition));
      }
      await Promise.allSettled(transitions.map(transition => transition.finished));
      const { width, height } = stage.getBoundingClientRect();
      return [width, height, getComputedStyle(stage).borderTopLeftRadius];
    }
    const loaded = await settledSize(stages[1]);
    ready.hidden = true;
    pending.hidden = false;
    host.dataset.pageHydration = 'hydrating';
    let waiting;
    try {
      waiting = await settledSize(stages[0]);
    } finally {
      pending.hidden = true;
      ready.hidden = false;
      host.dataset.pageHydration = 'ready';
    }
    const state=!waiting[0]||!loaded[0]?'unmeasured':(Math.abs(loaded[0]-waiting[0])>2||Math.abs(loaded[1]-waiting[1])>2||loaded[2]!==waiting[2])?'alert':'pass';
    return {id:'skeleton',state,waiting,loaded};
  });
}

// Synthetic control states only: no payment callbacks or credentials are loaded.
async function paymentControls(page, scenario) {
  if(scenario.id!=='pagamento') return [];
  const control=page.locator('.payment-method:not(.is-selected)').first();
  const initial=await control.evaluate(e=>getComputedStyle(e).backgroundColor);
  await control.hover();
  const hovered=await control.evaluate(e=>getComputedStyle(e).backgroundColor);
  await page.mouse.move(0,0);
  const result=await page.evaluate(async ()=>{
    const q=s=>document.querySelector(s),region=q('[data-card-fields]'),field=q('#card-number');
    const method=q('.payment-method.is-selected'),radio=method.querySelector('input'),check=q('[data-payment-confirm-input]'),review=check.closest('label'),sw=q('[data-points-input]'),track=sw.nextElementSibling,submit=q('[data-payment-submit]');
    const state={hidden:region.hidden,invalid:field.getAttribute('aria-invalid'),checked:check.checked,points:sw.checked};
    const read=e=>{const c=getComputedStyle(e);return {bg:c.backgroundColor,border:c.borderTopColor,shadow:c.boxShadow,outline:c.outlineStyle,outlineWidth:c.outlineWidth}};
    const resolveToken=(element,token)=>{
      const probe=document.createElement('span');probe.style.color='var('+token+')';element.append(probe);const color=getComputedStyle(probe).color;probe.remove();return color;
    };
    const settle=async e=>{e.getBoundingClientRect();await Promise.allSettled(e.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished));};
    const tests={};
    try {
      region.hidden=false;
      const normal=read(field);
      tests.tonal=normal.border==='rgba(0, 0, 0, 0)'&&normal.shadow==='none';
      field.focus({preventScroll:true});await settle(field);
      tests.focus=read(field).outline==='solid'&&parseFloat(read(field).outlineWidth)>=2;
      field.blur();field.setAttribute('aria-invalid','true');await settle(field);
      tests.error=read(field).border===resolveToken(region,'--doke-state-danger-border-strong');
      const offCheck=read(check),offSwitch=read(track);
      check.checked=true;sw.checked=true;await settle(check);await settle(track);await settle(review);
      tests.selection=read(method).bg===read(review).bg&&read(method).border===read(review).border;
      tests.checkbox=read(check).bg!==offCheck.bg;
      tests.switch=read(track).bg!==offSwitch.bg;
      tests.disabled=submit.disabled;
      radio.focus({preventScroll:true});await settle(method);
      tests.radioFocus=read(method).outline==='solid';
    }finally{
      radio.blur();field.blur();region.hidden=state.hidden;
      if(state.invalid===null)field.removeAttribute('aria-invalid');else field.setAttribute('aria-invalid',state.invalid);
      check.checked=state.checked;sw.checked=state.points;
    }
    return tests;
  });
  result.hover=initial!==hovered;
  return [{id:'payment-controls',state:Object.values(result).every(Boolean)?'pass':'alert',checks:result}];
}

async function authControls(page,scenario) {
  if(!scenario.authView) return [];
  const checks=await page.evaluate(async view=>{
    const q=s=>document.querySelector(s);
    const visible=e=>Boolean(e?.getClientRects().length)&&getComputedStyle(e).visibility==='visible';
    const cards=[...document.querySelectorAll('.auth-card')].filter(visible);
    const card=cards[0];
    const result={oneCard:cards.length===1};
    if(!card)return result;
    const r=card.getBoundingClientRect();
    result.cardBounds=r.left>=-1&&r.right<=innerWidth+1&&r.top+scrollY>=-1;
    const controls=[...card.querySelectorAll('input,button,a')].filter(visible);
    result.controlsContained=controls.every(e=>{const b=e.getBoundingClientRect();return b.left>=r.left-1&&b.right<=r.right+1;});
    const field=controls.find(e=>e.matches('.doke-input'));
    if(field){
      const shell=field.parentElement;
      result.tonal=getComputedStyle(shell).borderTopColor==='rgba(0, 0, 0, 0)'&&getComputedStyle(shell).boxShadow==='none';
      field.focus({preventScroll:true});result.focus=getComputedStyle(shell).outlineStyle==='solid';
      field.blur();
    }
    if(['request','checking','ready','invalid'].includes(view)){
      const fields=q('[data-auth-reset-fields]'),save=q('[data-auth-password-reset] [data-auth-submit]'),invalid=q('[data-auth-reset-invalid]');
      result.recoveryFields=visible(fields)===(view==='ready');
      result.recoverySave=visible(save)===(view==='ready');
      result.recoveryRetry=visible(invalid)===(view==='invalid');
      if(view==='ready'){
        const toggle=fields.querySelector('[data-toggle-password]'),input=fields.querySelector('input[type=password]');
        toggle.click();result.passwordToggle=input.type==='text'&&toggle.getAttribute('aria-label')==='Ocultar senha';
        toggle.click();result.passwordRestored=input.type==='password';
      }
    }
    if(['login','signup','confirmation','request'].includes(view)){
      const feedback=card.querySelector('[data-auth-feedback]'),submit=card.querySelector('[data-auth-submit]');
      const initial={cls:feedback.className,text:feedback.textContent,disabled:submit.disabled,busy:submit.getAttribute('aria-busy')};
      try {
        feedback.className='auth-feedback auth-feedback--error';
        feedback.textContent='Synthetic validation message.';
        result.errorFeedback=visible(feedback)&&getComputedStyle(feedback).backgroundColor!==getComputedStyle(card).backgroundColor;
        submit.disabled=true;submit.setAttribute('aria-busy','true');
        result.loading=submit.disabled&&getComputedStyle(submit).opacity==='0.58'&&getComputedStyle(submit).cursor==='wait';
      } finally {
        feedback.className=initial.cls;feedback.textContent=initial.text;submit.disabled=initial.disabled;
        if(initial.busy===null)submit.removeAttribute('aria-busy');else submit.setAttribute('aria-busy',initial.busy);
      }
    }
    if(view==='confirmation')result.confirmation=visible(q('[data-confirmation-panel]'));
    return result;
  },scenario.authView);
  return [{id:'auth-controls',state:Object.values(checks).every(Boolean)?'pass':'alert',checks}];
}

function summary(rows){
  const stats={pass:0,alert:0,unmeasured:0,not_applicable:0};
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
        // Each viewport starts from the initial rail position, not a previous Tab scroll.
        await page.evaluate(()=>{
          window.scrollTo(0,0);
          document.querySelectorAll('[data-rail-track],.doke-scroll-rail,.page__content').forEach(e=>{e.scrollLeft=0;e.scrollTop=0;});
        });
        const probes=await page.evaluate(measure,scenario);
        probes.push(await skeleton(page,scenario),await keyboard(page,scenario.keyboardControl||scenario.control));
        probes.push(...await paymentControls(page,scenario),...await authControls(page,scenario));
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
