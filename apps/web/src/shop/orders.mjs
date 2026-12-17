// Both adapters run this entire operation inside one write transaction.
export class OrderError extends Error {}
const check = (ok, message) => { if (!ok) throw new OrderError(message); };
export const money = n => '£' + (n / 100).toFixed(2);
export function unit(v) {
  if (v.price == null) return null;
  const p = Math.round(Number(v.price) * 100);
  return Number.isSafeInteger(p) && p >= 0 && p <= 1000000 ? p : null;
}
export function readCode(code) {
  check(typeof code === 'string' && code.length < 8000, 'Paste the request code.');
  const [id, ...parts] = code.trim().split('|');
  check(/^S-[a-f0-9]{32}$/.test(id) && parts.length && parts.length <= 30, 'Invalid request code.');
  const seen = new Set();
  const items = parts.map(part => {
    const match = /^([A-Za-z0-9_-]{1,150}):([1-9]\d?):(\d{1,7})$/.exec(part);
    check(match && !seen.has(match[1]), 'Invalid or repeated item.');
    seen.add(match[1]);
    return {id:match[1], qty:Number(match[2]), pence:Number(match[3])};
  });
  return {id,items};
}
export async function apply(tx, body, actor, expiredByProvider=false) {
  const action = body?.action;
  const input = action === 'import' ? readCode(body.code) : null;
  const id = input?.id ?? body?.id;
  check(typeof id === 'string' && /^S-[a-f0-9]{32}$/.test(id), 'Invalid reference.');
  const old = await tx.find(id);
  if (old && input) {
    check(old.code === body.code.trim(), 'Reference already used for another request.');
    return old;
  }
  const event = {actor, action, at:new Date().toISOString()};
  if (input) {
    const items = [];
    for (const line of input.items) {
      const v = await tx.product(line.id);
      check(v?.published && line.pence === unit(v), 'Item withdrawn or price changed. Request a fresh basket.');
      items.push({...line,name:v.name,slug:v.slug});
    }
    const order = {id,code:body.code.trim(),items,total:items.reduce((a,x)=>a+x.qty*x.pence,0),status:'pending',events:[event]};
    await tx.insert(order);
    return order;
  }
  check(old, 'Unknown order.');
  if (old.payment) {
    check((expiredByProvider && action==='cancelled') ||
      (action==='fulfilled' && old.payment.state==='paid'), 'Reconcile payment before changing this order.');
  }
  const allowed = {pending:['confirmed','cancelled'],confirmed:['fulfilled','cancelled']};
  if (old.status === action) return old;
  check(allowed[old.status]?.includes(action), 'Order has changed. Refresh before continuing.');
  const delta = action === 'confirmed' ? -1 : action === 'cancelled' && old.status === 'confirmed' ? 1 : 0;
  const movements = [];
  if (delta) for (const line of [...old.items].sort((a,b)=>a.id.localeCompare(b.id))) {
    const v = await tx.product(line.id);
    check(v && Number.isInteger(v.stock) && v.slug === line.slug, 'Check product identity and stock count.');
    if (delta < 0) check(v.published && v.name === line.name && unit(v) === line.pence, 'Listing changed. Cancel and request a new basket.');
    const after = v.stock + delta * line.qty;
    check(after >= 0 && after <= 1000000, 'Check stock for ' + line.name + '. No changes made.');
    await tx.count(v.id,v.stock,after);
    movements.push({id:v.id,before:v.stock,after});
  }
  const order = {...old,status:action,events:[...old.events,{...event,movements}]};
  await tx.update(order);
  return order;
}
