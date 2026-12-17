import { URL, URLSearchParams } from 'node:url';
import { Buffer } from 'node:buffer';
// Server-only. A test Checkout Session may be issued only by an administrator.
import {createHmac, timingSafeEqual} from 'node:crypto';
import {apply, OrderError} from './orders.mjs';
const ensure = (ok, message) => { if (!ok) throw new OrderError(message); };
const unix = () => Math.floor(Date.now()/1000);
const sessionId = s => typeof s==='string' && /^cs_test_[a-zA-Z0-9_]{8,240}$/.test(s);
export function testConfig(env) {
  if (env.SHOP_MODE!=='manual' || env.SHOP_PAYMENTS!=='stripe-test' ||
      !/^sk_test_[a-zA-Z0-9]{16,}$/.test(env.STRIPE_TEST_KEY) ||
      !/^whsec_[a-zA-Z0-9]{16,}$/.test(env.STRIPE_TEST_WEBHOOK_SECRET)) return null;
  try {
    const url=new URL(env.NEXTAUTH_URL);
    if(url.protocol!=='https:' || url.origin!==env.NEXTAUTH_URL) return null;
    return {key:env.STRIPE_TEST_KEY,secret:env.STRIPE_TEST_WEBHOOK_SECRET,origin:url.origin};
  } catch { return null; }
}
export function signedEvent(raw, header, config, now=unix()) {
  const fields=(header||'').split(',').map(x=>x.trim().split('='));
  const times=fields.filter(([k])=>k==='t');
  const t=times[0]?.[1];
  ensure(times.length===1 && /^\d{10}$/.test(t) && Math.abs(now-Number(t))<=300,'Invalid timestamp.');
  const expected=createHmac('sha256',config.secret).update(t+'.').update(raw).digest();
  ensure(fields.some(([k,v])=>k==='v1' && /^[0-9a-f]{64}$/.test(v) && timingSafeEqual(expected,Buffer.from(v,'hex'))),'Invalid signature.');
  const event=JSON.parse(raw.toString('utf8'));
  ensure(event.livemode===false && !event.account,'Sandbox events only.');
  if(!['checkout.session.completed','checkout.session.expired'].includes(event.type)) return null;
  const s=event.data?.object;
  if(!s?.metadata?.shop_request) return null;
  ensure(s.object==='checkout.session' && sessionId(s.id) && /^S-[0-9a-f]{32}$/.test(s.metadata.shop_request),'Invalid event.');
  return {id:s.metadata.shop_request,session:s.id};
}
async function stripe(config, path, options, transport) {
  const response=await transport('https://api.stripe.com/v1/checkout/sessions'+path,{
    redirect:'error',signal:globalThis.AbortSignal.timeout(10000), ...options,
    headers:{Authorization:'Bearer '+config.key,...options.headers},
  });
  ensure(response.ok,'Test provider unavailable. Check the dashboard before retrying.');
  return response.json();
}
async function issue(config,o,transport) {
  const params=new URLSearchParams({
    mode:'payment','payment_method_types[0]':'card',client_reference_id:o.id,
    'metadata[shop_request]':o.id,expires_at:String(o.payment.expires),
    success_url:o.payment.origin+'/?test=return',cancel_url:o.payment.origin+'/?test=cancel',
    'line_items[0][quantity]':'1','line_items[0][price_data][currency]':'gbp',
    'line_items[0][price_data][unit_amount]':String(o.total),
    'line_items[0][price_data][product_data][name]':'SHOP test order '+o.id,
  });
  return stripe(config,'',{method:'POST',headers:{'Idempotency-Key':'shop-test-'+o.id},body:params},transport);
}
function validate(s,o) {
  ensure(sessionId(s.id) && s.livemode===false && s.mode==='payment' &&
    s.client_reference_id===o.id && s.metadata?.shop_request===o.id &&
    s.amount_total===o.total && s.currency==='gbp' && s.expires_at===o.payment.expires &&
    (!o.payment.session || o.payment.session===s.id),'Payment details do not match. Review manually.');
}
function link(s) {
  if(s.status!=='open') return null;
  const u=new URL(s.url);
  ensure(u.origin==='https://checkout.stripe.com' && !u.username && !u.password,'Unexpected checkout host.');
  return u.href;
}
// run(callback) uses a serializable transaction. Never hold a DB lock across a network request.
export async function checkout(run, id, actor, config, start=false, eventSession=null, transport=globalThis.fetch) {
  ensure(config && /^S-[a-f0-9]{32}$/.test(id),'Test checkout disabled or invalid order.');
  const before=await run(async tx=>{
    const old=await tx.find(id);
    ensure(old,'Request missing.');
    if(old.payment) return old;
    ensure(start && old.status==='pending' && old.total>=100 && old.total<=99999999,'Check pending order and total (£1 minimum).');
    const held=await apply(tx,{action:'confirmed',id},actor);
    held.events.at(-1).action='reserve for test payment';
    held.payment={state:'creating',expires:unix()+3600,origin:config.origin};
    await tx.update(held);
    return held;
  });
  if(eventSession) ensure(eventSession===before.payment.session,'Session is not linked yet.');
  if(before.payment.state==='expired') return before;
  let s;
  if(!before.payment.session) {
    ensure(start && before.payment.expires>unix(),'Unresolved creation. Reconcile in the Stripe test dashboard.');
    s=await issue(config,before,transport);
  } else {
    s=await stripe(config,'/'+encodeURIComponent(before.payment.session)+'?expand%5B%5D=payment_intent.latest_charge',{},transport);
  }
  validate(s,before);
  return run(async tx=>{
    const old=await tx.find(id);
    validate(s,old);
    const prev=old.payment.state;
    if(prev==='expired')return old;
    let state='review', refunded=0;
    if(s.status==='expired' && s.payment_status==='unpaid')state='expired';
    if(s.status==='open' && s.payment_status==='unpaid')state='awaiting';
    if(s.status==='complete' && s.payment_status==='paid'){
      const intent=s.payment_intent, charge=intent?.latest_charge;
      if(intent?.status==='succeeded' && intent.amount_received===old.total && intent.currency==='gbp' &&
        charge?.paid===true && charge.amount===old.total && charge.currency==='gbp' && charge.disputed===false &&
        Number.isSafeInteger(charge.amount_refunded) && charge.amount_refunded>=0 && charge.amount_refunded<=old.total){
        refunded=charge.amount_refunded;
        state=refunded===old.total?'refunded':refunded?'partial refund':'paid';
      }
    }
    if((prev==='paid'||old.payment.refunded>0||old.status==='fulfilled') && ['expired','awaiting'].includes(state))return old;
    if((old.payment.refunded||0)>refunded && state!=='review')return old;
    if(prev==='review' && ['awaiting','expired'].includes(state))return old;
    const url=state==='awaiting'?link(s):null;
    if(prev===state && old.payment.session===s.id && old.payment.refunded===refunded)return old;
    const payment={...old.payment,state,session:s.id,url,
      refunded:Math.max(refunded,old.payment.refunded||0)};
    const result=state==='expired'?await apply(tx,{action:'cancelled',id},actor,true):old;
    const updated={...result,payment,events:[...result.events,{actor,action:'Stripe test: '+state,at:new Date().toISOString()}]};
    await tx.update(updated);
    return updated;
  });
}
