import {spawn} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test,after} from 'node:test';
const child=spawn(process.execPath,['pilot/server.mjs','--temporary']);
after(()=>child.kill());
const url=new URL(String((await once(child.stdout,'data'))[0]).trim().split('\n').pop());
const auth={Authorization:'Bearer '+url.hash.slice(1)};
const request=(path,body,headers=auth,origin=url.origin)=>fetch(url.origin+path,{method:body?'POST':'GET',headers:{...headers,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
const post=(body,headers,origin)=>request('/api/admin/orders',body,headers,origin);
const data=async(headers={})=>(await request('/data',undefined,headers)).json();
const stock=async(id)=>(await data()).products.find(v=>v.id==='pilot-fictional-'+id).stock;
const code=lines=>'S-'+randomUUID().replaceAll('-','')+'|'+lines.split('|').map(s=>'pilot-fictional-'+s).join('|');
async function create(lines){
 const c=code(lines),res=await post({action:'import',code:c});
 assert.equal(res.status,200);
 return res.json();
}
test('guest and origin boundaries',async()=>{
 assert.equal((await data()).products.length,15);
 assert.equal((await data()).items.length,0);
 assert.equal((await data(auth)).items.length,18);
 assert.equal((await post({},{})).status,403);
 assert.equal((await post({},auth,'https://example.org')).status,403);
 for(const path of ['/','/market.css','/store.mjs','/orders.mjs','/browser.mjs'])assert.equal((await request(path)).status,200);
});
test('invalid price, duplicate, draft, missing price and quantity',async()=>{
 for(const s of ['bean:1:5','bean:1:325|bean:1:325','pea:1:300','runner:1:0','bean:0:325'])assert.equal((await post({action:'import',code:code(s)})).status,409);
});
test('replay, no early deduction and exact reversal',async()=>{
 const o=await create('bean:2:325');assert.equal(o.total,650);assert.equal(await stock('bean'),12);
 for(const action of ['confirmed','confirmed','import']){
   assert.equal((await post({action,id:o.id,code:o.code})).status,200);
   assert.equal(await stock('bean'),10);
 }
 for(let i=0;i<2;i++)assert.equal((await post({action:'cancelled',id:o.id})).status,200);
 assert.equal(await stock('bean'),12);
 assert.equal((await post({action:'confirmed',id:o.id})).status,409);
});
test('rollback when second line is unavailable',async()=>{
 const o=await create('bean:3:325|onion:1:295');
 assert.equal((await post({action:'confirmed',id:o.id})).status,409);
 assert.equal(await stock('bean'),12);
});
test('two requests for final packet and terminal fulfilment',async()=>{
 const orders=await Promise.all([create('collard:1:280'),create('collard:1:280')]);
 const replies=await Promise.all(orders.map(({id})=>post({id,action:'confirmed'})));
 assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
 assert.equal(await stock('collard'),0);
 const {id}=orders[replies.findIndex(r=>r.ok)];
 assert.equal((await post({id,action:'fulfilled'})).status,200);
 assert.equal((await post({id,action:'cancelled'})).status,409);
});
test('branding, new item, stale update',async()=>{
 const profile=(await data()).profile;
 assert.equal((await request('/edit',{...profile,action:'profile',name:'New shop'})).status,200);
 assert.equal((await data()).profile.name,'New shop');
 assert.equal((await request('/edit',{name:'Exchange',stock:5,price:0,published:true})).status,200);
 const item=(await data()).products.find(v=>v.name==='Exchange');
 assert.equal((await request('/edit',{...item,stock:2})).status,200);
 assert.equal((await request('/edit',{...item,stock:9})).status,409);
});
