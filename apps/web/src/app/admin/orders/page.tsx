import { redirect } from 'next/navigation';
import { requireAdminSession } from '../../../lib/admin-auth';
import { profile } from '../../../shop/profile';
import Market from '../../../shop/market';

export const dynamic = 'force-dynamic';
export default async function Orders() {
  if (process.env.SHOP_MODE !== 'manual' || !(await requireAdminSession()).ok) redirect('/admin');
  return <Market profile={profile()} products={[]} desk />;
}
