const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');

const roots=['assets/css/core/index.css','assets/css/pages/app-shell.css','assets/css/pages/home.css','assets/css/pages/search-results.css'];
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
const manifest={schema:1,roots:{},updatedHtml:[]};
const pending=new Map();
const sourceHashes=new Map();
for(const f of roots){
 const bytes=fs.readFileSync(path.join(root,f));sourceHashes.set(f,digest(bytes));
 const result=compile(f,root);
 const tag='css-build-'+result.sha256.slice(0,16);
 const generated=f.replace(/\.css$/,'.'+tag+'.css');
 manifest.roots[f]={...result.stats,sha256:result.sha256,version:tag,generated,bytes:Buffer.byteLength(result.css)};
 if(fs.existsSync(path.join(root,generated)))throw Error('Generated CSS already exists '+generated);
 pending.set(generated,result.css);
}
const pages={'index.html':[roots[0],roots[1],roots[2]],'resultados.html':[roots[0],roots[1],roots[3]]};
for(const [name,expected] of Object.entries(pages)){
 const original=fs.readFileSync(path.join(root,name),'utf8');
 const found=[];
 const next=original.replace(/<link\b[^>]*>/gi,tag=>{
  if(!/\brel\s*=\s*["']stylesheet["']/i.test(tag))return tag;
  return tag.replace(/(\bhref\s*=\s*)(["'])([^"']+)\2/i,(all,prefix,quote,href)=>{
   const clean=href.split('?')[0];
   if(/^(?:[a-z]+:|\/\/)/i.test(clean))return all;
   const key=path.relative(root,path.resolve(root,clean)).split(path.sep).join('/');
   if(!expected.includes(key))return all;
   found.push(key);
   return prefix+quote+manifest.roots[key].generated+quote;
  });
 });
 if(found.length!==expected.length||expected.some(f=>!found.includes(f)))throw Error('Unexpected stylesheet contract '+name+' '+found.join(','));
 pending.set(name,next);manifest.updatedHtml.push(name);
}
for(const [f,value] of pending)fs.writeFileSync(path.join(root,f),value);
for(const [f,hash] of sourceHashes)if(digest(fs.readFileSync(path.join(root,f)))!==hash)throw Error('Modular source changed '+f);
console.log(JSON.stringify(manifest));
