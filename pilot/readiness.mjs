import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {apply} from '../apps/web/src/shop/orders.mjs';
import {testConfig, signedEvent, checkout} from '../apps/web/src/shop/stripe-test.mjs';
import {identify, current, growerScope, staffConfig,lotInput} from '../apps/web/src/shop/staff.mjs';
const entries=[{sub:'A',alias:'first',role:'GROWER',growerId:'one',version:'1'},
  {sub:'B',alias:'second',role:'GROWER',growerId:'two',version:'1'},
  {sub:'C',alias:'owner',role:'ADMIN',version:'1'}];
const env={SHOP_AUTH:'oidc',SHOP_ISSUER:'https://issuer.invalid',SHOP_CLIENT_ID:'test',SHOP_CLIENT_SECRET:'local',
  SHOP_MFA_ACR:'required-assurance',SHOP_STAFF:JSON.stringify(entries)};
const staff=staffConfig(env);
const claims={iss:env.SHOP_ISSUER,sub:'A',acr:env.SHOP_MFA_ACR,role:'ADMIN',growerId:'two'};
test('staff requires configured issuer, subject and exact MFA class; external roles ignored',()=>{
  for(const bad of [{iss:'other'},{sub:'unknown'},{acr:'basic'},{acr:undefined}])assert.equal(identify(staff,{...claims,...bad}),null);
  assert.equal(identify(staff,claims).role,'GROWER');
  assert.equal(identify(staff,claims).growerId,'one');
  assert.equal(staffConfig({...env,SHOP_STAFF:JSON.stringify([...entries,entries[0]])}),null);
  assert.equal(staffConfig({...env,SHOP_ISSUER:'http://bad.invalid'}),null);
});
test('session revocation on removal, reassignment, version bump or auth change',()=>{
  const {stamp}=identify(staff,claims);
  assert.equal(current(staff,'A',stamp).alias,'first');
  for(const e of [[],[{...entries[0],growerId:'two'}],[{...entries[0],version:'2'}]]){
    assert.equal(current(staffConfig({...env,SHOP_STAFF:JSON.stringify(e)}),'A',stamp),null);
  }
  assert.equal(staffConfig({...env,SHOP_ISSUER:'https://*.invalid'}),null);
  assert.equal(current(staffConfig({...env,SHOP_CLIENT_ID:'different'}),'A',stamp),null);
  assert.equal(current(staffConfig({...env,SHOP_MFA_ACR:'different'}),'A',stamp),null);
  assert.equal(current(staffConfig({...env,SHOP_ISSUER:'https://other.invalid'}),'A',stamp),null);
  const annotated=staffConfig({...env,SHOP_STAFF:JSON.stringify([{...entries[0],extra:'private-value'}])});
  assert.equal(identify(annotated,claims).stamp,stamp);
  assert.equal(current(null,'A',stamp),null);
  assert.equal(current(staff,'B',stamp),null);
});
test('server derives scope, rejects extra lot ownership and publication fields',()=>{
  const session={role:'GROWER',staffAlias:'first',growerId:'one'};
  assert.deepEqual(growerScope(session),{growerId:'one',actor:'first'});
  for(const role of ['ADMIN','EDITOR',null])assert.equal(growerScope({...session,role}),null);
  const lot={label:'A',region:'Test',pack:'10 seeds',notes:'',harvestYear:2025};
  assert.deepEqual(lotInput(lot),lot);
  for(const bad of [{growerId:'two'},{published:true},{id:'existing'},{pack:''},{harvestYear:1}])assert.equal(lotInput({...lot,...bad}),null);
});
const cfgEnv={SHOP_MODE:'manual',SHOP_PAYMENTS:'stripe-test',STRIPE_TEST_KEY:'sk_test_'+'a'.repeat(24),
  STRIPE_TEST_WEBHOOK_SECRET:'whsec_'+'b'.repeat(32),NEXTAUTH_URL:'https://shop.invalid'};
const cfg=testConfig(cfgEnv);
const id='S-'+'a'.repeat(32),session='cs_test_1234567890';
test('sandbox cannot be enabled with live keys, HTTP or incomplete config',()=>{
  assert.ok(cfg);
  for(const change of [{SHOP_PAYMENTS:'live'},{SHOP_MODE:''},{STRIPE_TEST_KEY:'sk_live_x'},{NEXTAUTH_URL:'http://localhost'},{STRIPE_TEST_WEBHOOK_SECRET:''}])assert.equal(testConfig({...cfgEnv,...change}),null);
});
test('signature verification covers raw bytes, recency, event mode and rotated signatures',()=>{
  const t=1700000000;
  const event={type:'checkout.session.expired',livemode:false,data:{object:{object:'checkout.session',id:session,metadata:{shop_request:id}}}};
  const raw=Buffer.from(JSON.stringify(event));
  const header=x=>'t='+t+',v1=bad,v1='+createHmac('sha256',cfg.secret).update(t+'.').update(x).digest('hex');
  assert.deepEqual(signedEvent(raw,header(raw),cfg,t),{id,session});
  for(const [b,h,time] of [[raw,header(raw),t-301],[raw,header(raw),t+301],[Buffer.concat([raw,Buffer.from(' ')]),header(raw),t],[raw,'',t]])assert.throws(()=>signedEvent(b,h,cfg,time));
  const live=Buffer.from(JSON.stringify({...event,livemode:true}));
  assert.throws(()=>signedEvent(live,header(live),cfg,t));
});
async function example(){
  let db={stock:1},queue=Promise.resolve();
  function run(callback){
    const promise=queue.then(async()=>{
      const d=structuredClone(db);
      const result=await callback({find:()=>structuredClone(d.order),insert:o=>d.order=structuredClone(o),update:o=>d.order=structuredClone(o),
        count:(k,old,n)=>{assert.equal(old,d.stock);d.stock=n;},
        product:()=>({name:'Test',slug:'test',stock:d.stock,price:'3.50',published:true})});
      db=d;return result;
    });
    queue=promise.catch(()=>{});return promise;
  }
  await run(tx=>apply(tx,{action:'import',code:id+'|test:1:350'},'test'));
  const response={id:session,url:'https://checkout.stripe.com/c/pay/test',metadata:{shop_request:id},client_reference_id:id,mode:'payment',
    currency:'gbp',amount_total:350,status:'open',payment_status:'unpaid',livemode:false};
  const keys=[];
  const provider=async(url,opts)=>{
    if(opts.method==='POST'){
      keys.push(opts.headers['Idempotency-Key']);
      assert.equal(opts.body.get('line_items[0][price_data][unit_amount]'),'350');
      response.expires_at=Number(opts.body.get('expires_at'));
    }
    return Response.json(response);
  };
  const go=(start=false,event=null,send=provider)=>checkout(run,id,'operator',cfg,start,event,send);
  return {go,response,keys,state:()=>db,manual:action=>run(tx=>apply(tx,{action,id},'test'))};
}
test('concurrent sandbox requests reuse one reservation; duplicate expiry releases once',async()=>{
  const x=await example();
  await Promise.all([x.go(true),x.go(true)]);
  assert.equal(x.state().stock,0);assert.equal(new Set(x.keys).size,1);
  await assert.rejects(x.manual('cancelled'));await assert.rejects(x.manual('fulfilled'));
  x.response.status='expired';
  await Promise.all([x.go(false,session),x.go(false,session)]);
  assert.equal(x.state().stock,1);assert.equal(x.state().order.status,'cancelled');
});
test('provider interruption holds stock, retry is safe and unrelated events cannot reconcile',async()=>{
  const x=await example();
  await assert.rejects(x.go(true,null,async()=>{throw new Error('offline')}));
  assert.equal(x.state().stock,0);
  await x.go(true);assert.equal(x.state().order.payment.state,'awaiting');
  await assert.rejects(x.go(false,'cs_test_different'));
  for(const patch of [{amount_total:1},{livemode:true},{currency:'usd'},{url:'https://example.org'}]){
    const saved={...x.response};Object.assign(x.response,patch);
    await assert.rejects(x.go());Object.assign(x.response,saved);
  }
});
function paid(x){
  Object.assign(x.response,{status:'complete',payment_status:'paid',payment_intent:{status:'succeeded',amount_received:350,currency:'gbp',
    latest_charge:{paid:true,amount:350,currency:'gbp',disputed:false,amount_refunded:0}}});
}
test('payment replay, fulfilment, late expiry and refunds do not double deduct or restock',async()=>{
  const x=await example();await x.go(true);paid(x);
  await x.go(false,session);const n=x.state().order.events.length;
  await x.go(false,session);assert.equal(x.state().order.events.length,n);
  await x.manual('fulfilled');
  x.response.status='expired';x.response.payment_status='unpaid';await x.go(false,session);
  assert.equal(x.state().order.payment.state,'paid');
  paid(x);
  for(const [amount,state] of [[100,'partial refund'],[350,'refunded']]){
    x.response.payment_intent.latest_charge.amount_refunded=amount;
    await x.go();assert.equal(x.state().order.payment.state,state);
  }
  assert.equal(x.state().stock,0);
});
test('disputed charge requires review and blocks fulfilment',async()=>{
  const x=await example();await x.go(true);paid(x);
  x.response.payment_intent.latest_charge.disputed=true;
  await x.go();assert.equal(x.state().order.payment.state,'review');
  await assert.rejects(x.manual('fulfilled'));
});
