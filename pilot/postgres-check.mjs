// Manual only. Refuses external URLs. A fresh disposable Docker container per invocation.
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {existsSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
const name='shop-check-'+randomBytes(8).toString('hex');
const env={...process.env,POSTGRES_PASSWORD:randomBytes(24).toString('hex')};
if (!existsSync('apps/web/package.json') || !existsSync('pnpm-lock.yaml')) throw Error('Apply the patch inside the complete SHOP checkout first.');
for (const k of ['DATABASE_URL','DIRECT_URL','SHADOW_DATABASE_URL','PRISMA_ACCELERATE_URL','SHOP_AUTH','SHOP_PAYMENTS','SHOP_MODE']) {
  if (env[k]) throw Error('Use a clean test shell with no database or shop configuration.');
}
for (const f of ['.env','.env.local','apps/web/.env','apps/web/.env.local','apps/web/.env.test','apps/web/.env.test.local','apps/web/prisma/.env']) {
  if (existsSync(f)) throw Error('Use a fresh checkout without local environment files.');
}
const call=(cmd,args,pipe=false)=>{
  const r=spawnSync(cmd,args,{env,encoding:'utf8',stdio:pipe?'pipe':'inherit',shell:process.platform==='win32'&&cmd==='pnpm'});
  if (r.status!==0) throw Error(cmd+' failed. Verify dependencies and the Docker service.');
  return r.stdout?.trim();
};
const docker=(...args)=>call('docker',args,true);
const pnpm=(...args)=>call('pnpm',['-C','apps/web',...args]);
if(docker('context','inspect','--format','{{.Endpoints.docker.Host}}').match(/^(tcp|ssh|https?):/i)||env.DOCKER_HOST) throw Error('Use a local Docker context.');
try {
  docker('run','--rm','-d','--name',name,'-p','127.0.0.1::5432','-e','POSTGRES_USER=shop_test',
    '-e','POSTGRES_DB=shop_test','-e','POSTGRES_PASSWORD','postgres:17.6');
  const address=docker('port',name,'5432/tcp');
  if(!/^127\.0\.0\.1:\d+$/.test(address))throw Error('Unexpected address');
  env.DATABASE_URL='postgresql://shop_test:'+env.POSTGRES_PASSWORD+'@'+address+'/shop_test';
  env.RUN_POSTGRES_INTEGRATION='true';
  Object.assign(env,{AUTH_SECRET:randomBytes(32).toString('hex'),ADMIN_EMAIL:'admin@shop.test',ADMIN_PASSWORD:'integration-admin-password',SHOP_CONTACT_EMAIL:'orders@shop.test',READINESS_DETAILS:'false'});
  delete env.NEXTAUTH_URL;
  for(let i=0;i<60;i++){
    try{docker('exec',name,'pg_isready','-h','127.0.0.1','-U','shop_test');break;}
    catch{if(i===59)throw Error('Database unavailable');await delay(500);}
  }
  pnpm('exec','prisma','generate');
  pnpm('exec','prisma','migrate','deploy');
  pnpm('test:integration');
} finally {
  const stopped=spawnSync('docker',['rm','-f',name],{stdio:'ignore'});
  if(stopped.status!==0)console.warn('Check whether temporary container still exists:',name);
}
