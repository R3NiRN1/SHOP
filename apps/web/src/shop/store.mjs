import {money, unit} from './orders.mjs';

const esc = s => String(s ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const button = (title, key, i) => `<button type="button" data-${key}="${i}">${title}</button>`;
const themes = ['forest','ocean','plum'];
export function mount(root, data) {
  const {profile:p, products, pilot, admin} = data;
  root.className = 'market ' + (themes.includes(p.theme) ? p.theme : 'forest');
  const $ = q => root.querySelector(q);
  const available = v => v.stock > 0 && unit(v) !== null;
  const stock = v => v.stock == null ? 'Stock TBC' : !v.stock ? 'Sold out' : v.stock <= 5 ? 'Only '+v.stock+' left' : v.stock+' available';
  const cart = new Map();
  let ref, message = '';
  const identity = () => 'S-'+globalThis.crypto.randomUUID().replaceAll('-','');
  let storage;
  try { storage = root.ownerDocument.defaultView.sessionStorage; }
  catch { message='Local storage unavailable. Keep this page open.'; }
  const key = 'shop:'+p.name;
  try {
    const saved = JSON.parse(storage.getItem(key));
    if (saved && /^S-[a-f0-9]{32}$/.test(saved.ref)) {
      ref = saved.ref;
      for (const [id,n,price] of saved.lines) {
        const i = products.findIndex(v=>v.id===id);
        if (i>=0 && available(products[i]) && unit(products[i])===price && n<=products[i].stock && Number.isInteger(n) && n>0 && n<=99) cart.set(i,n);
        else { ref=null; message='Availability changed. Check your basket.'; }
      }
    }
  } catch { cart.clear(); }
  const shell = `<header><span class="mark" aria-hidden="true">✳</span><strong>${esc(p.name)}</strong>
    ${pilot?'<small>Local pilot · test data only</small>':''}<a href="${pilot?'/':data.desk?'/':'/admin'}">${pilot||data.desk?'Storefront':'Admin'}</a>
    ${admin?'<button data-desk>Manage shop</button>':''}</header>
    <p role="alert" id="error"></p>`;
  function storefront() {
    root.innerHTML = shell+`<section class="intro"><div><small>${esc(p.label)}</small><h1>${esc(p.title)}</h1><p>${esc(p.intro)}</p></div>
    <a href="#basket" id="jump">Basket</a></section>
    <div class="tools"><input type="search" aria-label="Search catalogue" placeholder="Search names and descriptions"><label><input type="checkbox"> Available only</label><span id="results" role="status"></span></div>
    <div class="split"><section aria-label="Products" id="cards"></section><aside id="basket" tabindex="-1"></aside></div>
    <footer>${esc(p.policy)} ${p.email?' · '+esc(p.email):''}</footer>`;
    $('input').oninput = cards;
    $('input[type=checkbox]').onchange = cards;
    cards(); basket();
  }
  function cards() {
    const q = $('input').value.trim().toLowerCase();
    const filtered = products.map((v,i)=>({v,i})).filter(({v})=>
      (!$('input[type=checkbox]').checked || available(v)) && [v.name,v.species,v.description].join(' ').toLowerCase().includes(q));
    $('#results').textContent = filtered.length + ' listed';
    $('#cards').innerHTML = filtered.map(({v,i})=>`<article><small>${esc(v.species||p.label)}</small>
      <h2>${esc(v.name)}</h2><p>${esc(v.description)}</p><div class="price"><b>${unit(v)===null?'Enquire':unit(v)===0?'No charge':money(unit(v))}</b> · ${stock(v)}</div>
      ${available(v)?button('Add to basket','add',i):p.email?`<a href="mailto:${esc(p.email)}?subject=${encodeURIComponent(v.name)}">Enquire</a>`:''}</article>`).join('') || '<p>No matches. Try a different search or clear the availability filter.</p>';
  }
  function basket() {
    let total=0, count=0;
    ref ||= identity();
    const lines = [...cart].map(([i,n])=>[products[i].id,n,unit(products[i])]);
    try {storage.setItem(key,JSON.stringify({ref,lines}));} catch { message='Basket storage unavailable.'; }
    const code = [ref,...lines.map(l=>l.join(':'))].join('|');
    const list = [...cart].map(([i,n])=>{
      const v=products[i], sum=unit(v)*n;
      total+=sum; count+=n;
      return `<div class="line"><strong>${esc(v.name)}</strong><div>${button('−','minus',i)} ${n} ${button('+','add',i)} <b>${money(sum)}</b></div></div>`;
    }).join('');
    const summary = [...cart].map(([i,n])=>n+' × '+products[i].name).join('\n')+'\nSubtotal '+money(total)+'\n\n'+code;
    const link = 'mailto:'+p.email+'?subject=Order%20request&body='+encodeURIComponent(summary);
    $('#jump').textContent='Basket ('+count+')';
    $('#basket').innerHTML=`<h2>Basket</h2><div role="status">${esc(message)}</div>${list||'<p>Your basket is empty.</p>'}
      ${count?`<h3>Subtotal · ${money(total)}</h3>
      <p>${pilot?'Test only. Review the request in Orders, then choose Import request.':'Send a request for confirmation. Stock is not reserved. Delivery and payment are agreed separately.'}</p>
      ${!pilot && p.email && link.length<1900?`<a class="send" href="${esc(link)}">Open email request</a>`:''}
      <label>${pilot?'Test request code':'Include this code in your email to '+esc(p.email)}<textarea readonly rows="3">${esc(code)}</textarea></label>
      ${pilot&&admin?'<button data-transfer>Review in Orders</button> ':''}<button data-copy>Copy code</button> <button data-clear>Clear</button>`:''}`;
    $('#basket').querySelectorAll('.line').forEach((el,j)=>{
      const name=[...cart.keys()][j];
      el.querySelectorAll('button').forEach((b,k)=>b.setAttribute('aria-label',(k?'Add one ':'Remove one ')+products[name].name));
    });
  }
  async function api(payload) {
    const res=await (data.request || globalThis.fetch)('/api/admin/orders',payload?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{cache:'no-store'});
    const result=await res.json();
    if(!res.ok) throw new Error(result.error||'Could not load orders.');
    return result;
  }
  async function desk() {
    root.innerHTML=shell+'<p>Loading…</p>';
    const {orders,sandbox}=await api();
    function controls(o){
      if(o.payment){
        const pay=o.payment;
        const link=pay.url && pay.url.startsWith('https://checkout.stripe.com/') ? `<a rel="noreferrer" target="_blank" href="${esc(pay.url)}">Open Stripe test checkout</a>`:'';
        return `<p>Test payment · ${esc(pay.state)} · ${money(pay.refunded||0)} refunded</p>${link}
          ${sandbox?button('Check test payment',pay.state==='creating'?'checkout':'refresh',o.id):''}
          ${sandbox&&pay.state==='paid'&&o.status==='confirmed'?button('Mark fulfilled','fulfilled',o.id):''}`;
      }
      if(!['pending','confirmed'].includes(o.status))return '';
      return button(o.status==='pending'?'Confirm':'Mark fulfilled',o.status==='pending'?'confirmed':'fulfilled',o.id)
        +' '+button('Cancel order','cancelled',o.id)
        +(sandbox && o.status==='pending' && o.total>=100 ? button('Reserve for Stripe test','checkout',o.id):'');
    }
    root.innerHTML=shell+`<h1>Orders</h1><p>Import a request, check the lines, then confirm to deduct stock. Confirming does not mark it paid. Cancelling a confirmed order returns all items to stock.</p>
    <form id="import"><label>Request code<textarea name="code" required></textarea></label><button>Import request</button></form>
    <div class="orders">${orders.map(o=>`<article><small>${esc(o.status)} · ${esc(o.id)}</small><h2>${money(o.total)}</h2>
    ${o.items.map(l=>`<p>${l.qty} × ${esc(l.name)} · ${money(l.pence)} each</p>`).join('')}
    <details><summary>History</summary>${o.events.map(e=>`<p>${esc(e.at)} · ${esc(e.actor)} · ${esc(e.action)} ${(e.movements||[]).map(m=>esc(m.id)+' '+m.before+' → '+m.after).join(', ')}</p>`).join('')}</details>
    ${controls(o)}</article>`).join('')||'<p>No orders yet.</p>'}</div>
    ${pilot?'<div id="settings"></div>':'<a href="/admin/varieties">Manage varieties</a>'}`;
    root.querySelector('h1').scrollIntoView();
    $('#import').onsubmit=async e=>{
      e.preventDefault();
      try {await api({action:'import',code:e.target.elements.code.value});await desk();} catch(err){fail(err);}
    };
    if(pilot) data.settings($('#settings'),esc,fail);
  }
  function fail(err){ $('#error').textContent=err.message; $('#error').scrollIntoView(); }
  root.onclick=async e=>{
    const b=e.target.closest('button');
    if(!b) return;
    const d=b.dataset;
    try {
      if ('desk' in d) return await desk();
      if ('transfer' in d) {
        const code=$('#basket textarea').value;
        await desk();
        $('#import textarea').value=code;
        $('#import textarea').focus();
        return;
      }
      for(const action of ['confirmed','fulfilled','cancelled','checkout','refresh']) if(d[action]){
        if(!globalThis.confirm(b.textContent+'?')) return;
        await api({action,id:d[action]});return await desk();
      }
      if ('copy' in d) {await globalThis.navigator.clipboard.writeText($('#basket textarea').value);b.textContent='Copied';return;}
      if ('clear' in d) {cart.clear();message='Basket cleared.';}
      else if ('add' in d || 'minus' in d) {
        const i=Number(d.add??d.minus), v=products[i], n=(cart.get(i)||0)+('add' in d?1:-1);
        if(n>Math.min(99,v.stock)||(!cart.has(i)&&cart.size>=30)) {message='Stock or basket limit reached.';basket();return;}
        if(n)cart.set(i,n);else cart.delete(i);
        message=v.name+' · '+n+' in basket';
      } else return;
      ref=null; basket();
      if(!b.isConnected) ($('#basket').querySelector('button')||$('#basket')).focus();
    }catch(err){fail(err);}
  };
  if(data.desk) desk().catch(fail);else storefront();
  return ()=>{root.onclick=null;root.replaceChildren();};
}
