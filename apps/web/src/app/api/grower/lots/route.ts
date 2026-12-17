import { getServerSession } from 'next-auth';
import { authOptions } from '../../../../lib/auth-options';
import { getPrisma } from '../../../../lib/prisma';
import { checkRateLimit } from '../../../../lib/rate-limit';
import { isSameOriginMutation } from '../../../../lib/security';
import { growerScope, lotInput } from '../../../../shop/staff.mjs';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
export async function GET() {
  const scope = growerScope(await getServerSession(authOptions));
  if (!scope) return reply({error:'Grower sign-in required.'}, 403);
  const lots = await getPrisma().growerLot.findMany({where:{growerId:scope.growerId},orderBy:{updatedAt:'desc'}});
  return reply({lots});
}
export async function POST(request: Request) {
  const scope = growerScope(await getServerSession(authOptions));
  if (!scope || !isSameOriginMutation(request)) return reply({error:'Access denied.'},403);
  if (!checkRateLimit('lot:'+scope.actor,{limit:30,windowMs:60000}).allowed) return reply({error:'Try again shortly.'},429);
  const body = await request.json().catch(()=>null);
  const data = lotInput(body);
  if (!data) return reply({error:'Check the lot details and harvest year.'},400);
  try {
    const result = await getPrisma().$transaction(async tx=>{
      const {growerId,actor} = scope;
      const lot = body.id ? await tx.growerLot.update({
        where:{id:body.id,growerId,version:body.version},data:{...data,version:{increment:1}},
      }) : await tx.growerLot.create({data:{...data,growerId}});
      await tx.lotAudit.create({data:{actor,lotId:lot.id,action:body.id?'edit':'create'}});
      return lot;
    });
    return reply(result);
  } catch {
    return reply({error:'Could not save. Reload and check the lot reference and pack.'},409);
  }
}
