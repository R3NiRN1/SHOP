import type { Prisma } from '@prisma/client';
import { getPrisma } from '../lib/prisma';
import { OrderError } from './orders.mjs';

type Snapshot = { id: string; items: { id: string }[] } & Prisma.InputJsonObject;

export function adapter(db: Prisma.TransactionClient) {
  return {
      find: async (id: string) => (await db.manualRequest.findUnique({ where: { id } }))?.snapshot,
      product: (id: string) => db.variety.findUnique({ where: { id } }),
      count: async (id: string, stock: number, after: number) => {
        const changed = await db.variety.updateMany({ where: { id, stock }, data: { stock: after } });
        if (changed.count !== 1) throw new OrderError('Stock changed. Refresh and retry.');
      },
      insert: (snapshot: Snapshot) => db.manualRequest.create({ data: {
        id: snapshot.id, snapshot, products: { create: snapshot.items.map(item => ({ varietyId: item.id })) },
      } }),
      update: (snapshot: Snapshot) => db.manualRequest.update({ where: { id: snapshot.id }, data: { snapshot } }),
      };
}
export function run<T>(fn: (tx: ReturnType<typeof adapter>) => Promise<T>) {
  return getPrisma().$transaction(db => fn(adapter(db)), {isolationLevel:'Serializable'});
}
