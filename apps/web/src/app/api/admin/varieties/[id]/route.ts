import { serializeVariety } from '../../../../../lib/catalog';
import { requireAdminSession } from '../../../../../lib/admin-auth';
import { getPrisma } from '../../../../../lib/prisma';
import { checkRateLimit } from '../../../../../lib/rate-limit';
import { isSameOriginMutation } from '../../../../../lib/security';
import { parseVarietyMutation } from '../../../../../lib/variety-input';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

const noStoreHeaders = { 'Cache-Control': 'no-store' };
const prismaErrorCode = (error: unknown) =>
  error && typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code) : null;

const requireMutationAccess = async (request: Request) => {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth;
  if (!isSameOriginMutation(request)) {
    return {
      ok: false as const,
      response: Response.json(
        { error: 'Cross-origin writes are not allowed.' },
        { status: 403, headers: noStoreHeaders },
      ),
    };
  }

  const adminKey = auth.session.staffAlias ?? auth.session.user?.email ?? 'admin-session';
  const rate = checkRateLimit(`admin-write:${adminKey}`, { limit: 60, windowMs: 60_000 });
  if (!rate.allowed) {
    return {
      ok: false as const,
      response: Response.json(
        { error: 'Too many write requests.' },
        { status: 429, headers: { ...noStoreHeaders, 'Retry-After': String(rate.retryAfterSeconds) } },
      ),
    };
  }

  return auth;
};

export async function PATCH(request: Request, { params }: Context) {
  const auth = await requireMutationAccess(request);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = parseVarietyMutation(body);
  if (parsed.ok === false) return Response.json({ error: parsed.error }, { status: 400, headers: noStoreHeaders });

  const { id } = await params;
  try {
    const prisma = getPrisma();
    const manual = process.env.SHOP_MODE === 'manual';
    if (manual && !(body.originalStock === null || Number.isInteger(body.originalStock))) {
      return Response.json({ error: 'Reload the current stock first.' }, { status: 409, headers: noStoreHeaders });
    }
    if (manual && parsed.value.stock === null && body.originalStock !== null) {
      return Response.json({ error: 'Keep a numeric count for tracked items. Unpublish to pause sales.' }, { status: 409, headers: noStoreHeaders });
    }
    const variety = await prisma.variety.update({
      where: manual ? { id, stock: body.originalStock, slug: parsed.value.slug } : { id },
      data: parsed.value,
    });
    return Response.json(serializeVariety(variety), { headers: noStoreHeaders });
  } catch (error) {
    const code = prismaErrorCode(error);
    if (code === 'P2002') {
      return Response.json({ error: 'Slug already exists.' }, { status: 409, headers: noStoreHeaders });
    }
    if (code === 'P2025' && process.env.SHOP_MODE === 'manual') {
      return Response.json({ error: 'Reload before editing. Keep the original slug in manual mode.' }, { status: 409, headers: noStoreHeaders });
    }
    if (code === 'P2025') {
      return Response.json({ error: 'Variety not found.' }, { status: 404, headers: noStoreHeaders });
    }
    console.error('Admin catalogue update failed', error);
    return Response.json({ error: 'Catalogue database is unavailable.' }, { status: 503, headers: noStoreHeaders });
  }
}

export async function DELETE(request: Request, { params }: Context) {
  const auth = await requireMutationAccess(request);
  if (!auth.ok) return auth.response;

  const { id } = await params;
  try {
    const prisma = getPrisma();
    await prisma.variety.delete({ where: { id } });
    return new Response(null, { status: 204, headers: noStoreHeaders });
  } catch (error) {
    if (prismaErrorCode(error) === 'P2003') {
      return Response.json({ error: 'Order history requires this item. Unpublish instead.' }, { status: 409, headers: noStoreHeaders });
    }
    if (prismaErrorCode(error) === 'P2025') {
      return Response.json({ error: 'Variety not found.' }, { status: 404, headers: noStoreHeaders });
    }
    console.error('Admin catalogue delete failed', error);
    return Response.json({ error: 'Catalogue database is unavailable.' }, { status: 503, headers: noStoreHeaders });
  }
}
