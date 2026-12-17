import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { getPrisma } from '../src/lib/prisma';

test('manual basket, private desk, stock confirmation, replay and reversal', async ({page,request})=>{
  const url = new URL(process.env.DATABASE_URL || '');
  if (!['127.0.0.1','localhost'].includes(url.hostname) || url.pathname !== '/shop_test' ||
      url.username !== 'shop_test' || [...url.searchParams.keys()].some(key=>key !== 'schema')) {
    throw new Error('Manual order check requires the isolated local shop_test database.');
  }
  const prisma = getPrisma();
  const slug = 'test-'+randomUUID();
  const item = await prisma.variety.create({data:{name:slug,slug,price:'3.25',stock:2,published:true}});
  let orderId = '';
  const stock = async ()=>(await prisma.variety.findUniqueOrThrow({where:{id:item.id}})).stock;
  try {
    await page.setViewportSize({width:375,height:812});
    await page.goto('/');
    await expect(page.getByRole('heading',{name:'Disposable order test'})).toBeVisible();
    await page.getByRole('searchbox').fill(slug);
    const add=page.getByRole('button',{name:'Add to basket'});
    await add.click();
    await add.click();
    await expect(page.locator('#basket')).toContainText('£6.50');
    await page.reload();
    const code = await page.locator('#basket textarea').inputValue();
    expect(code).toMatch(/^S-[a-f0-9]{32}\|/);
    expect(code.endsWith('|'+item.id+':2:325')).toBe(true);
    orderId=code.split('|')[0];
    expect((await request.get('/api/admin/orders')).status()).toBe(401);
    await page.goto('/admin');
    await page.locator('input[name=email]').fill('admin@shop.test');
    await page.locator('input[name=password]').fill('browser-test-admin-password');
    await page.locator('button[type=submit]').click();
    await page.getByRole('link',{name:'Orders',exact:true}).click();
    await page.getByLabel('Request code').fill(code);
    await page.getByRole('button',{name:'Import request'}).click();
    const order=page.locator('.orders article').filter({hasText:slug});
    await expect(order.locator('small')).toContainText(/pending/i);
    expect(await stock()).toBe(2);
    await expect(order.getByText('Reserve for Stripe test')).toHaveCount(0);
    page.on('dialog',dialog=>dialog.accept());
    await order.getByRole('button',{name:'Confirm'}).click();
    await expect(order.locator('small')).toContainText(/confirmed/i);
    expect(await stock()).toBe(0);
    const replay=await page.request.post('/api/admin/orders',{
      headers:{origin:'http://127.0.0.1:3001'},data:{id:orderId,action:'confirmed'},
    });
    expect(replay.status()).toBe(200);
    expect(await stock()).toBe(0);
    await order.getByRole('button',{name:'Cancel order'}).click();
    await expect(order.locator('small')).toContainText(/cancelled/i);
    expect(await stock()).toBe(2);
  } finally {
    if (orderId) {
      await prisma.requestProduct.deleteMany({where:{requestId:orderId,varietyId:item.id}});
      await prisma.manualRequest.deleteMany({where:{id:orderId}});
    }
    await prisma.variety.delete({where:{id:item.id}});
    await prisma.$disconnect();
  }
});
