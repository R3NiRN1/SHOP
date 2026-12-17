import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '../../lib/auth-options';
import { getPrisma } from '../../lib/prisma';
import { growerScope } from '../../shop/staff.mjs';
import LotForm from './lot-form';
import '../../shop/market.css';

export const dynamic = 'force-dynamic';
export default async function GrowerPage() {
  const scope = growerScope(await getServerSession(authOptions));
  if (!scope) redirect('/admin');
  const lots = await getPrisma().growerLot.findMany({where:{growerId:scope.growerId},orderBy:{updatedAt:'desc'}});
  return <main className="market"><header>{scope.actor}<form method="get" action="/api/auth/signout"><button type="submit">Sign out</button></form></header>
    <h1>My seed lots</h1><p>These are private records. Saving a lot does not publish it or change shop stock.</p>
    <details><summary>Record a new lot</summary><LotForm /></details>
    {lots.map(lot=><details key={lot.id}><summary>{lot.label} · {lot.harvestYear} · {lot.pack}</summary><LotForm lot={lot}/></details>)}
  </main>;
}
