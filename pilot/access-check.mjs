// Exercise real route handlers against isolated fake session and database boundaries.
import {registerHooks} from 'node:module';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
const src=resolve('apps/web/src');
let session=null;
const rows=[], audit=[];
let n=0;
const db={
  growerLot:{
    findMany:({where})=>rows.filter(v=>v.growerId===where.growerId),
    create:({data})=>{
      const v={...data,id:'lot'+(++n),version:1};rows.push(v);return v;
    },
    update:({where,data})=>{
      const v=rows.find(r=>Object.keys(where).every(k=>r[k]===where[k]));
      if(!v)throw Error('Missing');
      return Object.assign(v,{...data,version:v.version+1});
    }
  },
  lotAudit:{create:({data})=>audit.push(data)},
  $transaction:async fn=>fn(db)
};
globalThis.shopTest={db,get:()=>session};
const modules={
  'next-auth':'export const getServerSession=async()=>globalThis.shopTest.get()',
  'next-auth/providers/credentials':'export default options=>({options})',
  'prisma':'export const getPrisma=()=>globalThis.shopTest.db',
};
registerHooks({
  resolve(spec,context,next){
    const name=spec.endsWith('/prisma')?'prisma':spec;
    if(Object.hasOwn(modules,name)) return {url:'data:text/javascript,'+encodeURIComponent(modules[name]),shortCircuit:true};
    if(spec.startsWith('.') && context.parentURL?.startsWith(pathToFileURL(src).href)){
      const url=new URL(spec+'.ts',context.parentURL);
      if(existsSync(url))return {url:url.href,shortCircuit:true};
    }
    return next(spec,context);
  }
});
const issuer='https://shop-id.invalid';
const people=[{sub:'a',role:'GROWER',alias:'alpha',growerId:'one',version:'1'},{sub:'b',role:'GROWER',alias:'beta',growerId:'two',version:'1'},{sub:'c',role:'ADMIN',alias:'owner',version:'1'}];
Object.assign(process.env,{SHOP_AUTH:'oidc',SHOP_ISSUER:issuer,SHOP_MFA_ACR:'mfa',SHOP_CLIENT_ID:'test',SHOP_CLIENT_SECRET:'fake',
 SHOP_STAFF:JSON.stringify(people),NEXTAUTH_URL:'https://shop.invalid',AUTH_SECRET:'a'.repeat(48),DATABASE_URL:'postgresql://unused.invalid/test',SHOP_MODE:'manual'});
const {authOptions}=await import('../apps/web/src/lib/auth-options.ts');
const {GET,POST}=await import('../apps/web/src/app/api/grower/lots/route.ts');
const orders=await import('../apps/web/src/app/api/admin/orders/route.ts');
const webhook=await import('../apps/web/src/app/api/payments/webhook/route.ts');
const request=(body,origin='https://shop.invalid')=>new Request('https://shop.invalid/api/grower/lots',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
const sample={label:'Lot 1',region:'Pilot',harvestYear:2025,pack:'12 seeds',notes:'Test'};
async function login(sub,acr='mfa'){
 const profile={sub,acr,iss:issuer};
 const token=await authOptions.callbacks.jwt({token:{},account:{provider:'shop-staff',providerAccountId:sub},profile});
 return authOptions.callbacks.session({session:{},token});
}
test('staff login callbacks require MFA assurance and reject legacy role cookies',async()=>{
 assert.deepEqual(authOptions.providers.map(p=>p.id),['shop-staff']);
 await assert.rejects(login('a','single'));
 await assert.rejects(login('unknown'));
 const old=await authOptions.callbacks.session({session:{},token:{role:'ADMIN'}});
 assert.equal(old.role,undefined);
 assert.equal((await login('c')).role,'ADMIN');
});
test('guest, admin, editor and growers have distinct API permissions',async()=>{
 for(const member of [null,await login('c'),{role:'EDITOR'}]){
  session=member;
  assert.equal((await GET()).status,403);
  assert.equal((await POST(request(sample))).status,403);
 }
 session=await login('a');
 assert.equal((await orders.GET()).status,403);
 assert.equal((await orders.POST(request({action:'confirmed'}))).status,403);
 assert.equal((await POST(request(sample,'https://foreign.invalid'))).status,403);
 assert.equal((await POST(request({...sample,growerId:'two'}))).status,400);
 const {id,version}=await (await POST(request(sample))).json();
 assert.ok(id);
 session=await login('b');
 assert.deepEqual((await (await GET()).json()).lots,[]);
 assert.equal((await POST(request({...sample,id,version}))).status,409);
 session=await login('a');
 assert.equal((await POST(request({...sample,id,version}))).status,200);
 assert.equal((await POST(request({...sample,id,version}))).status,409);
 assert.deepEqual(audit.map(x=>[x.actor,x.action]),[['alpha','create'],['alpha','edit']]);
});
test('grower writes are rate limited and the sandbox webhook defaults to closed',async()=>{
 session=await login('b');
 for(let i=0;i<30;i++)await POST(request({}));
 assert.equal((await POST(request(sample))).status,429);
 delete process.env.SHOP_PAYMENTS;
 assert.equal((await webhook.POST(request({}))).status,404);
});
