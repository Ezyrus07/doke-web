const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');

const imp=/^\s*@import\s+url\((["'])([^"'\n]+)\1\)\s*([^;\n]*);[ \t]*/gm;
const urlRE=/url\(\s*(?:"([^"]*)"|'([^']*)'|([^()\s]+))\s*\)/gi;
function compile(entry,root=process.cwd()){
 const stats={files:0,conditional:0,urls:0};
 function recur(file,stack){
  if(stack.includes(file))throw Error('cycle '+file);
  stats.files++;
  const source=fs.readFileSync(path.join(root,file),'utf8');
  const matches=[...source.matchAll(imp)];
  let out='',last=0;
  function rebase(text){
   if(/@import\s|@charset\s/i.test(text.replace(/\/\*[\s\S]*?\*\//g,'')))throw Error('unsupported at-rule '+file);
   return text.replace(urlRE,(all,a,b,c)=>{
    const raw=a??b??c;
    if(!raw||/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(raw))return all;
    if(raw.includes('\\'))throw Error('escaped url '+file);
    const target=path.posix.normalize(path.posix.join(path.posix.dirname(file),raw));
    if(target.startsWith('../'))throw Error('out of repo '+target);
    const rel=path.posix.relative(path.posix.dirname(entry),target);
    stats.urls++;
    return 'url("'+rel+'")';
   });
  }
  for(const m of matches){
   out+=rebase(source.slice(last,m.index));
   // O navegador ignora @import depois da primeira regra; o arquivo único também precisa ignorar.
   const before=source.slice(0,m.index).replace(/\/\*[\s\S]*?\*\//g,'').replace(imp,'').replace(/@(?:charset|layer)\s[^;{]*;/g,'');
   if(before.trim()){last=m.index+m[0].length;continue;}
   const target=path.posix.normalize(path.posix.join(path.posix.dirname(file),m[2].split('?')[0]));
   if(!target.startsWith('assets/css/')||!target.endsWith('.css'))throw Error('unsupported import '+target);
   let content=recur(target,[...stack,file]);const condition=m[3].trim();
   if(condition){if(!/^(?:screen|print|all)(?:\s+and\s+\([^{};]+\))*$/.test(condition))throw Error('unsupported import condition '+condition);stats.conditional++;content='@media '+condition+' {\n'+content+'\n}';}
   out+='\n/* expanded '+target+' */\n'+content+'\n';
   last=m.index+m[0].length;
  }
  return out+rebase(source.slice(last));
 }
 const css=recur(entry,[]);
 return {css,stats,sha256:crypto.createHash('sha256').update(css).digest('hex')};
}

const root=path.resolve(process.argv[2]||process.cwd());
if(process.env.VERCEL!=='1' && !(process.argv[3]==='--isolated' && !fs.existsSync(path.join(root,'.git'))))throw Error('Only a disposable Vercel build or isolated export may be transformed');
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
// Cada folha com @import ligada por uma página vira um arquivo só: sem a cascata de
// pedidos, a página nunca aparece com parte do CSS.
const SKIP=new Set(['node_modules','.git','.vercel']);
function htmlPages(dir=''){
 return fs.readdirSync(path.join(root,dir),{withFileTypes:true}).flatMap(entry=>{
  const file=dir?dir+'/'+entry.name:entry.name;
  if(entry.isDirectory())return SKIP.has(entry.name)?[]:htmlPages(file);
  return file.endsWith('.html')?[file]:[];
 });
}
const hasImport=f=>/@import\s/.test(fs.readFileSync(path.join(root,f),'utf8').replace(/\/\*[\s\S]*?\*\//g,''));
const manifest={schema:2,roots:{},updatedHtml:[]};
const pending=new Map();
const sourceHashes=new Map();
function bundle(f){
 if(manifest.roots[f])return manifest.roots[f];
 const bytes=fs.readFileSync(path.join(root,f));sourceHashes.set(f,digest(bytes));
 const result=compile(f,root);
 const tag='css-build-'+result.sha256.slice(0,16);
 const generated=f.replace(/\.css$/,'.'+tag+'.css');
 if(fs.existsSync(path.join(root,generated)))throw Error('Generated CSS already exists '+generated);
 pending.set(generated,result.css);
 return manifest.roots[f]={...result.stats,sha256:result.sha256,version:tag,generated,bytes:Buffer.byteLength(result.css)};
}
// O Safari do iPhone desenha a página antes de o CSS chegar. A página começa invisível (só o
// fundo) e é a própria folha principal que a revela: sem CSS aplicado, não há o que mostrar.
// :where() não tem especificidade, então a regra da folha vence em qualquer ordem. A animação
// revela depois de 10s para uma falha de rede não deixar a tela vazia para sempre.
const GATE='<style>html{background:#eef4f9}:where(body){opacity:0;animation:doke-css-wait 0s 10s forwards}@keyframes doke-css-wait{to{opacity:1}}</style>';
const RELEASE='\nbody{opacity:1;animation:none}\n';
const released=new Set();
for(const name of htmlPages()){
 let main=null;
 const original=fs.readFileSync(path.join(root,name),'utf8');
 const next=original.replace(/<link\b[^>]*>/gi,tag=>{
  if(!/\brel\s*=\s*["']stylesheet["']/i.test(tag))return tag;
  return tag.replace(/(\bhref\s*=\s*)(["'])([^"']+)\2/i,(all,prefix,quote,href)=>{
   const clean=href.split('?')[0];
   if(/^(?:[a-z]+:|\/\/)/i.test(clean))return all;
   const key=clean.startsWith('/')?clean.slice(1):path.posix.normalize(path.posix.join(path.posix.dirname(name),clean));
   if(!key.startsWith('assets/css/')||!fs.existsSync(path.join(root,key))||!hasImport(key))return all;
   const entry=bundle(key),generated=entry.generated;
   if(!main||entry.bytes>main.bytes)main=entry;
   const target=clean.startsWith('/')?'/'+generated:path.posix.relative(path.posix.dirname(name),generated);
   return prefix+quote+target+quote;
  });
 });
 if(next===original)continue;
 if(!/<meta\s+charset[^>]*>/i.test(next))throw Error('Missing charset meta '+name);
 if(!released.has(main.generated)){released.add(main.generated);pending.set(main.generated,pending.get(main.generated)+RELEASE);}
 pending.set(name,next.replace(/<meta\s+charset[^>]*>/i,meta=>meta+GATE));manifest.updatedHtml.push(name);
}
for(const [f,value] of pending)fs.writeFileSync(path.join(root,f),value);
for(const [f,hash] of sourceHashes)if(digest(fs.readFileSync(path.join(root,f)))!==hash)throw Error('Modular source changed '+f);
console.log(JSON.stringify({pages:manifest.updatedHtml.length,stylesheets:Object.keys(manifest.roots).length}));
