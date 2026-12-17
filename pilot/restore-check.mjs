// Verify backup recovery using only a temporary copy, never the operator's SQLite file.
import {mkdtempSync,mkdirSync,copyFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {test} from 'node:test';
test('restore an isolated SQLite backup after a later edit and process restart',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'shop-test-'));
  try {
    for(const file of ['pilot/server.mjs','pilot/examples.mjs','apps/web/src/lib/variety-input.ts','apps/web/src/shop/orders.mjs']){
      mkdirSync(join(dir,dirname(file)),{recursive:true});
      copyFileSync(file,join(dir,file));
    }
    const db=join(dir,'pilot','pilot.sqlite'), saved=join(dir,'copy.sqlite');
    for(const [expected,change] of [['SHOP','Backup'],['Backup','Later'],['Backup',null]]){
      const child=spawn(process.execPath,['pilot/server.mjs','--check'],{cwd:dir});
      try{
        const url=new URL(String((await once(child.stdout,'data',{signal:AbortSignal.timeout(5000)}))[0]).trim().split('\n').pop());
        const {profile}=await (await fetch(url.origin+'/data')).json();
        assert.equal(profile.name,expected);
        if(change)assert.equal((await fetch(url.origin+'/edit',{method:'POST',headers:{
          Origin:url.origin,Authorization:'Bearer '+url.hash.slice(1),'Content-Type':'application/json'
        },body:JSON.stringify({...profile,action:'profile',name:change})})).status,200);
      }finally{if(child.exitCode===null){const exit=once(child,'exit');child.kill();await exit;}}
      if(change==='Backup')copyFileSync(db,saved);
      if(change==='Later')copyFileSync(saved,db);
    }
  } finally {rmSync(dir,{recursive:true,force:true});}
});
