import { checkout, testConfig } from '../../../../shop/stripe-test.mjs';
import { run } from '../../../../shop/transaction';
import { requireAdminSession } from '../../../../lib/admin-auth';
import { isSameOriginMutation } from '../../../../lib/security';
import { getPrisma } from '../../../../lib/prisma';
import { checkRateLimit } from '../../../../lib/rate-limit';
import { apply, OrderError } from '../../../../shop/orders.mjs';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };
const fail = (error: string, status: number) => Response.json({ error }, { headers, status });

export async function GET() {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;
  if (process.env.SHOP_MODE !== 'manual') return fail('Disabled.', 404);
  try {
    const rows = await getPrisma().manualRequest.findMany({ orderBy: { updatedAt: 'desc' } });
    return Response.json({ orders: rows.map(row => row.snapshot), sandbox: !!testConfig(process.env) }, { headers });
  } catch {
    return fail('Order database unavailable.', 503);
  }
}

export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;
  if (process.env.SHOP_MODE !== 'manual') return fail('Disabled.', 404);
  if (!isSameOriginMutation(request)) return fail('Cross-origin write blocked.', 403);
  const actor = auth.session.staffAlias || auth.session.user?.email || 'admin-session';
  if (!checkRateLimit('orders:' + actor, { limit: 60, windowMs: 60000 }).allowed) return fail('Try again later.', 429);
  const body = await request.json().catch(() => null);
  if (!body) return fail('Invalid request.', 400);
  try {
    const config = testConfig(process.env);
    if (body.action === 'fulfilled') {
      const saved = await getPrisma().manualRequest.findUnique({where:{id:body.id}});
      if (saved?.snapshot && typeof saved.snapshot === 'object' && 'payment' in saved.snapshot) {
        if (!config) return fail('Test configuration required for this order.',409);
        await checkout(run,body.id,actor,config);
      }
    }
    const result = body.action === 'checkout' || body.action === 'refresh'
      ? await checkout(run,body.id,actor,config,body.action === 'checkout')
      : await run(tx=>apply(tx,body,actor));
    return Response.json(result, { headers });
  } catch (error) {
    if (error instanceof OrderError) return fail(error.message, 409);
    if (error && typeof error === 'object' && 'code' in error && ['P2034','P2002'].includes(String(error.code))) {
      return fail('Another order changed. Refresh and retry.', 409);
    }
    return fail('Order database unavailable. Refresh before retrying.', 503);
  }
}
