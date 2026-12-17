const {chromium}=require('playwright'),{spawn}=require('node:child_process'),assert=require('node:assert/strict');
(async()=>{
 const child=spawn(process.execPath,['pilot/server.mjs','--temporary']);
 let browser;
 try{
 const url=await new Promise(resolve=>child.stdout.once('data',b=>resolve(String(b).trim().split('\n').pop())));
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 const page=await browser.newPage();
 page.setDefaultTimeout(3500);
 const errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(url);
 const $=x=>page.locator(x).first(), click=x=>$(x).click();
 await $('article').waitFor();
 assert.equal(await page.locator('article').count(),15);
 for(const width of [1280,375,320]){
  await page.setViewportSize({width,height:810});
  assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
 }
 await $('input').fill('Cloud Ladder');
 await click('[data-add]');
 await click('[data-add]');
 await page.reload();
 const code=await $('#basket textarea').inputValue();
 assert(code.endsWith(':2:350'));
 await click('[data-desk]');
 await $('#import textarea').fill(code);
 await click('#import button');
 page.on('dialog',d=>d.accept());
 await click('[data-confirmed]');
 await $('[data-fulfilled]').waitFor();
 await click('[data-cancelled]');
 await page.getByText(/^cancelled ·/i).waitFor();
 await $('input[name=name]').fill('Workshop shop');
 await click('#profile button');
 await page.getByText('Workshop shop',{exact:true}).waitFor();
 await click('[data-desk]');
 await $('#item input[name=name]').fill('Test exchange');
 await $('#item input[name=price]').fill('0');
 await $('#item input[name=stock]').fill('10');
 await click('#item input[name=published]');
 await click('#item button');
 await page.getByText('Test exchange',{exact:true}).waitFor();
 assert.equal(await page.locator('article').count(),16);
 const guest=await browser.newPage();
 await guest.goto(url.split('#')[0]);
 await guest.locator('article').first().waitFor();
 assert.equal(await guest.locator('[data-desk]').count(),0);
 assert.equal((await guest.request.get(new URL('/api/admin/orders',url).href)).status(),404);
 assert.deepEqual(errors,[]);
 console.log('Browser pass: desktop, phone, search, basket, reload, import, confirm, cancel, branding, new listing, guest.');
 }finally{child.kill();await browser?.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
