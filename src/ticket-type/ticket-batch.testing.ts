import { asc, desc, eq } from 'drizzle-orm';
import type { SeedDatabase } from '../database/seed/seed';
import { ticketBatches, ticketTypes } from '../database/schema';
import { batchNameOf } from './ticket-type.service';

type TicketTypeInsert = Omit<typeof ticketTypes.$inferInsert, 'batchId'> & {
  batchId?: string;
};

/**
 * Para testes: grava categorias criando os lotes pelo nome, com a mesma regra
 * da migration 0016 ("1º Lote - Meia" e "1º Lote - Inteira" ficam no lote
 * "1º Lote"). Lotes novos entram no fim da fila, na ordem da primeira data de
 * venda e depois na ordem em que aparecem. Com `atFront`, os lotes novos
 * entram antes de todos os outros do evento, na mesma ordem entre si.
 */
export async function insertTicketTypes(
  db: SeedDatabase,
  values: TicketTypeInsert | TicketTypeInsert[],
  options: { atFront?: boolean } = {},
) {
  const rows = Array.isArray(values) ? values : [values];
  const groups = new Map<string, TicketTypeInsert[]>();
  for (const row of rows) {
    if (row.batchId) continue;
    const key = `${row.eventId}::${batchNameOf(row.batch)}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  const firstSale = (group: TicketTypeInsert[]) =>
    Math.min(
      ...group.map((row) =>
        row.salesStartDate ? row.salesStartDate.getTime() : Infinity,
      ),
    );
  const ordered = [...groups.entries()]
    .map(([key, group], index) => ({ key, group, index }))
    .sort(
      (a, b) => firstSale(a.group) - firstSale(b.group) || a.index - b.index,
    );

  const batchIdByKey = new Map<string, string>();
  const edges = new Map<string, number>();
  for (const eventId of new Set(ordered.map(({ group }) => group[0].eventId))) {
    const [edge] = await db
      .select({ position: ticketBatches.position })
      .from(ticketBatches)
      .where(eq(ticketBatches.eventId, eventId))
      .orderBy(
        options.atFront
          ? asc(ticketBatches.position)
          : desc(ticketBatches.position),
      )
      .limit(1);
    edges.set(eventId, edge?.position ?? (options.atFront ? 1 : 0));
  }
  const counters = new Map<string, number>();

  for (const { key, group } of ordered) {
    const eventId = group[0].eventId;
    const created = counters.get(eventId) ?? 0;
    counters.set(eventId, created + 1);
    const total = ordered.filter(
      (item) => item.group[0].eventId === eventId,
    ).length;
    const edge = edges.get(eventId)!;
    const position = options.atFront
      ? edge - total + created
      : edge + 1 + created;
    const starts = group.flatMap((row) =>
      row.salesStartDate ? [row.salesStartDate] : [],
    );
    const ends = group.flatMap((row) =>
      row.salesEndDate ? [row.salesEndDate] : [],
    );
    const [batch] = await db
      .insert(ticketBatches)
      .values({
        eventId,
        name: batchNameOf(group[0].batch),
        position,
        salesStartDate: starts.length
          ? new Date(Math.min(...starts.map((date) => date.getTime())))
          : null,
        salesEndDate: ends.length
          ? new Date(Math.max(...ends.map((date) => date.getTime())))
          : null,
      })
      .returning({ id: ticketBatches.id });
    batchIdByKey.set(key, batch.id);
  }

  return db
    .insert(ticketTypes)
    .values(
      rows.map((row) => ({
        ...row,
        batchId:
          row.batchId ??
          batchIdByKey.get(`${row.eventId}::${batchNameOf(row.batch)}`)!,
      })),
    )
    .returning();
}
