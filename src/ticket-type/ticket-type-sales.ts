import {
  type PlanningLotInput,
  sortLotsBySalesOrder,
} from '../planning/planning-summary';

export interface SalesLotInput extends PlanningLotInput {
  salesEndDate: Date | null;
  available: number;
}

export function isLotWindowOpen(
  lot: { salesStartDate: Date | null; salesEndDate: Date | null },
  now: Date,
) {
  return (
    (!lot.salesStartDate || lot.salesStartDate <= now) &&
    (!lot.salesEndDate || lot.salesEndDate > now)
  );
}

function isLotClosed(lot: SalesLotInput, now: Date) {
  return (
    lot.available <= 0 || (lot.salesEndDate !== null && lot.salesEndDate <= now)
  );
}

function currentLots<T extends SalesLotInput>(lots: T[], now: Date): T[] {
  const queues = new Map<string, T[]>();
  for (const lot of lots) {
    queues.set(lot.modality, [...(queues.get(lot.modality) ?? []), lot]);
  }

  return [...queues.values()].flatMap((queue) => {
    const current = sortLotsBySalesOrder(queue).find(
      (lot) => !isLotClosed(lot, now),
    );
    return current ? [current] : [];
  });
}

export function withSalesStatus<T extends SalesLotInput>(
  lots: T[],
  now: Date = new Date(),
): (T & { onSale: boolean })[] {
  const onSaleIds = new Set(
    currentLots(lots, now)
      .filter((lot) => isLotWindowOpen(lot, now))
      .map((lot) => lot.id),
  );

  return lots.map((lot) => ({ ...lot, onSale: onSaleIds.has(lot.id) }));
}

/**
 * Lote exibido como "a partir de" nos cards: o mais barato entre os lotes da
 * vez de cada fila (ainda não esgotados nem expirados), mesmo que a venda dele
 * ainda não tenha aberto. Sem lote da vez, cai no mais barato de todos.
 */
export function cheapestCurrentLot<T extends SalesLotInput>(
  lots: T[],
  now: Date = new Date(),
): T | undefined {
  const current = currentLots(lots, now);
  const candidates = current.length ? current : lots;
  return sortLotsBySalesOrder(candidates).reduce<T | undefined>(
    (cheapest, lot) =>
      !cheapest || lot.price < cheapest.price ? lot : cheapest,
    undefined,
  );
}
