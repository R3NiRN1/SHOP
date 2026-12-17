import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {randomBytes,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {fictionalPilotCatalogue} from './examples.mjs';
import {apply,OrderError} from '../apps/web/src/shop/orders.mjs';
import {parseVarietyMutation} from '../apps/web/src/lib/variety-input.ts';

const db=new DatabaseSync(process.argv.includes('--temporary')?':memory:':new URL('./pilot.sqlite',import.meta.url));
db.exec('CREATE TABLE IF NOT EXISTS records (kind TEXT,id TEXT,body TEXT NOT NULL,PRIMARY KEY(kind,id))');
const get=(kind,id)=>JSON.parse(db.prepare('SELECT body FROM records WHERE kind=? AND id=?').get(kind,id)?.body??'null');
const all=kind=>db.prepare('SELECT body FROM records WHERE kind=? ORDER BY rowid DESC').all(kind).map(x=>JSON.parse(x.body));
const save=(kind,v)=>db.prepare('INSERT INTO records VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET body=excluded.body').run(kind,v.id,JSON.stringify(v));
if(!get('profile','main')){
  db.exec('BEGIN IMMEDIATE');
  save('profile',{id:'main',name:'SHOP',title:'The seed shelf',label:'Seed catalogue',intro:'Browse the collection and build a test order.',policy:'Fictional stock. No payments or deliveries.',theme:'forest'});
  for(const v of fictionalPilotCatalogue().reverse())save('item',{...v,id:v.slug,version:1});
  db.exec('COMMIT');
}
const tx={
  find:id=>get('order',id),product:id=>get('item',id),
  count(id,before,after){
    const v=get('item',id);
    if(v.stock!==before)throw new OrderError('Stock changed.');
    save('item',{...v,stock:after,version:v.version+1});
  },
  insert:o=>save('order',o),update:o=>save('order',o)
};
function edit(body){
  if(body.action==='profile'){
    const p=get('profile','main');
    for(const k of ['name','title','label','intro','policy','theme']){
      if(typeof body[k]!=='string'||!body[k].trim()||body[k].length>600)throw new OrderError('Check profile fields.');
      p[k]=body[k].trim();
    }
    save('profile',p);return;
  }
  const parsed=parseVarietyMutation(body);
  if(!parsed.ok)throw new OrderError(parsed.error);
  const old=body.id?get('item',body.id):null;
  if(body.id&&(!old||old.version!==Number(body.version)))throw new OrderError('Reload to see recent changes.');
  const v={...parsed.value,id:old?.id??randomUUID(),version:(old?.version??0)+1};
  if(old)v.slug=old.slug;
  if(all('item').some(x=>x.id!==v.id&&x.slug===v.slug))throw new OrderError('Use a distinct product name.');
  if(old&&old.stock!==v.stock&&all('order').some(o=>o.status==='confirmed'&&o.items.some(i=>i.id===old.id)))throw new OrderError('Resolve confirmed orders before recounting.');
  save('item',v);
}
const token=randomBytes(32).toString('hex');
const files={'/store.mjs':'../apps/web/src/shop/store.mjs','/orders.mjs':'../apps/web/src/shop/orders.mjs','/market.css':'../apps/web/src/shop/market.css','/browser.mjs':'browser.mjs'};
let origin;
let busy=false;
const server=createServer(async(req,res)=>{
  const send=(status,data,type='application/json')=>{
    res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
    res.end(type==='application/json'?JSON.stringify(data):data);
  };
  if('http://'+req.headers.host!==origin)return send(403,{});
  const path=req.url;
  const admin=req.headers.authorization==='Bearer '+token;
  if(req.method==='GET'){
    if(path==='/')return send(200,'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SHOP pilot</title><link rel="stylesheet" href="/market.css"><body><main>Starting SHOP…</main><script type="module" src="/browser.mjs"></script></body></html>','text/html');
    if(Object.hasOwn(files,path))return send(200,readFileSync(new URL(files[path],import.meta.url)),path.endsWith('css')?'text/css':'text/javascript');
    if(path==='/data')return send(200,{profile:get('profile','main'),products:all('item').filter(x=>x.published),admin,items:admin?all('item'):[]});
    if(admin&&path==='/api/admin/orders')return send(200,{orders:all('order')});
    return send(404,{});
  }
  if(!admin||req.headers.origin!==origin||req.method!=='POST'||!['/api/admin/orders','/edit'].includes(path)||req.headers['content-type']!=='application/json')return send(403,{});
  const chunks=[];let length=0;
  for await(const chunk of req){length+=chunk.length;if(length>32000)return send(413,{});chunks.push(chunk);}
  if(busy)return send(409,{error:'Retry this change.'});
  busy=true;
  try{
    db.exec('BEGIN IMMEDIATE');
    const body=JSON.parse(Buffer.concat(chunks).toString());
    const result=path==='/edit'?edit(body):await apply(tx,body,'Local operator');
    db.exec('COMMIT');send(200,result??{});
  }catch(e){
    if(db.isTransaction)db.exec('ROLLBACK');
    send(409,{error:e instanceof OrderError?e.message:'Check your input and retry.'});
  }finally{busy=false;}
});
server.listen(0,'127.0.0.1',()=>{
  origin='http://127.0.0.1:'+server.address().port;
  const url=origin+'/#'+token;
  console.log('SHOP local pilot. Keep this operator link private. Close this window to stop.\n'+url);
  if(process.platform==='win32'&&!process.argv.includes('--temporary')&&!process.argv.includes('--check'))spawn('explorer.exe',[url]);
});
