// Additional staging checks using the same in-memory session and Prisma boundaries.
import './access-check.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
const db=globalThis.shopTest.db;
const actor={role:'ADMIN',staffAlias:'owner',user:{}};
const make=(body,headers={})=>new Request('https://shop.invalid/api/admin/orders',{method:'POST',headers:{origin:'https://shop.invalid','content-type':'application/json',...headers},body:JSON.stringify(body)});
test('staging health fails closed on missing configuration or schema',async t=>{
 const ready=await import('../apps/web/src/app/api/ready/route.ts');
 Object.assign(process.env,{SHOP_CONTACT_EMAIL:'orders@shop.test',NODE_ENV:'production'});
 db.$queryRaw=async()=>[{ok:1}];
 const stub={findFirst:async()=>null};
 for(const name of ['growerLot','lotAudit','manualRequest','requestProduct'])db[name]={...db[name],...stub};
 assert.equal((await ready.GET()).status,200);
 const log=t.mock.method(console,'error',()=>{});
 db.manualRequest.findFirst=async()=>{throw Error('test unavailable')};
 const r=await ready.GET();
 assert.equal(r.status,503);
 assert.deepEqual(await r.json(),{ready:false,kind:'readiness'});
 assert.equal(log.mock.calls.length,1);
 db.manualRequest.findFirst=stub.findFirst;
 for(const [key,value] of [['SHOP_CLIENT_SECRET',''],['SHOP_MFA_ACR',''],['SHOP_CONTACT_EMAIL',''],['SHOP_PAYMENTS','live'],['NEXTAUTH_URL','http://shop.test'],['NEXTAUTH_URL','https://shop.invalid/path'],['NEXTAUTH_URL','https://']]){
   if(process.env[key]===value)continue;
   const old=process.env[key];process.env[key]=value;
   assert.equal((await ready.GET()).status,503,key);
   if(old===undefined)delete process.env[key];else process.env[key]=old;
 }
});
test('gateway rejects incorrect signatures, old events, oversized payloads and non-test mode',async()=>{
 Object.assign(process.env,{SHOP_PAYMENTS:'stripe-test',STRIPE_TEST_KEY:'sk_test_'+'a'.repeat(30),STRIPE_TEST_WEBHOOK_SECRET:'whsec_'+'b'.repeat(30)});
 const webhook=await import('../apps/web/src/app/api/payments/webhook/route.ts');
 const ts=Math.floor(Date.now()/1000);
 function sign(obj,t=ts){
   const signature=createHmac('sha256',process.env.STRIPE_TEST_WEBHOOK_SECRET).update(t+'.'+JSON.stringify(obj)).digest('hex');
   return {'stripe-signature':'t='+t+',v1='+signature};
 }
 const event={type:'test',livemode:false};
 const live={...event,livemode:true};
 for(const [data,headers,expected] of [[event,{},400],[live,sign(live),400],[event,sign(event,ts-500),400],[event,sign(event),204],[{f:'x'.repeat(270000)},{},413]]){
  assert.equal((await webhook.POST(make(data,headers))).status,expected);
 }
});
test('admin request through signed payment receipt, duplicate delivery, fulfilment and partial refund',async t=>{
 const orders=await import('../apps/web/src/app/api/admin/orders/route.ts');
 const hook=await import('../apps/web/src/app/api/payments/webhook/route.ts');
 t.mock.method(globalThis.shopTest,'get',()=>actor);
 const id='S-'+'3'.repeat(32);
 let record,stock=2,provider;
 db.manualRequest={
  findUnique:()=>structuredClone(record),create:({data})=>record=structuredClone(data),
  update:({data})=>record=structuredClone(data)
 };
 db.variety={findUnique:()=>({id:'v1',slug:'lot',name:'Test',price:3.25,published:true,stock}),
  updateMany:({where,data})=>{assert.equal(where.stock,stock);stock=data.stock;return {count:1}}};
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  assert.equal(new URL(url).origin,'https://api.stripe.com');
  if(opts.method==='POST')provider={id:'cs_test_123456789',url:'https://checkout.stripe.com/c/pay/fixture',client_reference_id:id,metadata:{shop_request:id},
   amount_total:650,currency:'gbp',mode:'payment',livemode:false,expires_at:Number(opts.body.get('expires_at')),status:'open',payment_status:'unpaid'};
  return Response.json(provider);
 });
 const post=async action=>orders.POST(make({id,action,code:id+'|v1:2:325'}));
 assert.equal((await orders.POST(make({id,action:'checkout'},{origin:'https://other.invalid'}))).status,403);
 assert.equal((await post('import')).status,200);assert.equal(stock,2);
 assert.equal((await post('checkout')).status,200);assert.equal(stock,0);
 assert.equal((await post('fulfilled')).status,409);
 Object.assign(provider,{status:'complete',payment_status:'paid',object:'checkout.session',payment_intent:{status:'succeeded',amount_received:650,currency:'gbp',latest_charge:{paid:true,amount:650,currency:'gbp',amount_refunded:0,disputed:false}}});
 const evt={type:'checkout.session.completed',livemode:false,data:{object:provider}};
 const ts=Math.floor(Date.now()/1000);
 const sig=createHmac('sha256',process.env.STRIPE_TEST_WEBHOOK_SECRET).update(ts+'.'+JSON.stringify(evt)).digest('hex');
 for(let i=0;i<2;i++)assert.equal((await hook.POST(make(evt,{'stripe-signature':'t='+ts+',v1='+sig}))).status,204);
 assert.equal(record.snapshot.events.filter(e=>e.action==='Stripe test: paid').length,1);
 assert.equal((await post('fulfilled')).status,200);
 provider.payment_intent.latest_charge.amount_refunded=150;
 assert.equal((await post('refresh')).status,200);assert.equal(record.snapshot.payment.state,'partial refund');assert.equal(stock,0);
});
test('doctor recognises staff configuration without legacy credentials and never prints secrets',async()=>{
 const {execFileSync}=await import('node:child_process');
 const check=overrides=>execFileSync(process.execPath,['scripts/doctor.mjs'],{
   encoding:'utf8',env:{...process.env,ADMIN_EMAIL:'',ADMIN_PASSWORD:'',SHOP_CLIENT_SECRET:'never-print-this-value',...overrides}
 });
 const good=check({});
 assert.match(good,/OIDC staff: configuration present/);
 assert.doesNotMatch(good,/ADMIN_PASSWORD: missing|never-print-this-value/);
 assert.match(check({SHOP_STAFF:'[]'}),/OIDC staff: check issuer/);
 assert.match(check({SHOP_PAYMENTS:'live'}),/Payments: invalid settings/);
});
