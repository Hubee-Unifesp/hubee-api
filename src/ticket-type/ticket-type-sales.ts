import type { TicketBatchMode } from '../database/schema';
import type { PlanningLotInput } from '../planning/planning-summary';

export interface SalesLotInput extends PlanningLotInput {
  eventId: string;
  batchId: string;
  salesEndDate: Date | null;
  available: number;
}

export interface SalesBatchInput {
  id: string;
  eventId: string;
  name: string;
  position: number;
  salesStartDate: Date | null;
  salesEndDate: Date | null;
  closedAt: Date | null;
}

/**
 * Situação do lote na fila de vendas:
 * - `on_sale`: é o lote da vez e está vendendo;
 * - `scheduled`: é o lote da vez, mas a data de início ainda não chegou;
 * - `waiting`: espera o lote anterior esgotar, vencer ou ser encerrado;
 * - `sold_out`: todas as categorias esgotaram;
 * - `expired`: no modo por data, a data de fim passou;
 * - `closed`: o organizador encerrou (definitivo).
 */
export const BATCH_STATES = [
  'on_sale',
  'scheduled',
  'waiting',
  'sold_out',
  'expired',
  'closed',
] as const;

export type BatchState = (typeof BATCH_STATES)[number];

const CLOSED_STATES: readonly BatchState[] = ['sold_out', 'expired', 'closed'];

export function isClosedState(state: BatchState): boolean {
  return CLOSED_STATES.includes(state);
}

function closedReason(
  batch: SalesBatchInput,
  categories: readonly { available: number }[],
  mode: TicketBatchMode,
  now: Date,
): BatchState | null {
  if (batch.closedAt) return 'closed';
  if (
    categories.length > 0 &&
    categories.every((category) => category.available <= 0)
  ) {
    return 'sold_out';
  }
  if (mode === 'dated' && batch.salesEndDate && batch.salesEndDate <= now) {
    return 'expired';
  }
  return null;
}

/**
 * Calcula a situação de cada lote de um evento. O lote da vez é o de menor
 * posição que ainda não fechou e tem categorias; os seguintes esperam.
 */
export function batchStates(
  batches: readonly SalesBatchInput[],
  lots: readonly SalesLotInput[],
  mode: TicketBatchMode,
  now: Date = new Date(),
): Map<string, BatchState> {
  const states = new Map<string, BatchState>();
  let currentFound = false;

  for (const batch of [...batches].sort((a, b) => a.position - b.position)) {
    const categories = lots.filter((lot) => lot.batchId === batch.id);
    const closed = closedReason(batch, categories, mode, now);
    if (closed) {
      states.set(batch.id, closed);
      continue;
    }
    if (currentFound || categories.length === 0) {
      states.set(batch.id, 'waiting');
      continue;
    }
    currentFound = true;
    const notStarted =
      mode === 'dated' &&
      batch.salesStartDate !== null &&
      batch.salesStartDate > now;
    states.set(batch.id, notStarted ? 'scheduled' : 'on_sale');
  }

  return states;
}

export interface LotSalesStatus {
  onSale: boolean;
  batchName: string;
  batchPosition: number;
  batchState: BatchState;
}

/**
 * Marca cada categoria com a situação do lote dela. Só vende a categoria do
 * lote da vez que ainda tem saldo.
 */
export function withSalesStatus<T extends SalesLotInput>(
  lots: T[],
  batches: readonly SalesBatchInput[],
  modeByEvent: ReadonlyMap<string, TicketBatchMode>,
  now: Date = new Date(),
): (T & LotSalesStatus)[] {
  const statesByEvent = new Map<string, Map<string, BatchState>>();
  for (const eventId of new Set(lots.map((lot) => lot.eventId))) {
    statesByEvent.set(
      eventId,
      batchStates(
        batches.filter((batch) => batch.eventId === eventId),
        lots.filter((lot) => lot.eventId === eventId),
        modeByEvent.get(eventId) ?? 'dated',
        now,
      ),
    );
  }
  const batchById = new Map(batches.map((batch) => [batch.id, batch]));

  return lots.map((lot) => {
    const batch = batchById.get(lot.batchId);
    const batchState =
      statesByEvent.get(lot.eventId)?.get(lot.batchId) ?? 'waiting';
    return {
      ...lot,
      onSale: batchState === 'on_sale' && lot.available > 0,
      batchName: batch?.name ?? lot.batch,
      batchPosition: batch?.position ?? 0,
      batchState,
    };
  });
}

/**
 * Categoria exibida como "a partir de" nos cards: a mais barata com saldo do
 * lote da vez, mesmo que a venda dele ainda não tenha aberto. Sem lote da vez,
 * cai na mais barata de todas.
 */
export function cheapestCurrentLot<T extends SalesLotInput & LotSalesStatus>(
  lots: T[],
): T | undefined {
  const current = lots.filter(
    (lot) =>
      (lot.batchState === 'on_sale' || lot.batchState === 'scheduled') &&
      lot.available > 0,
  );
  const candidates = current.length ? current : lots;
  return candidates.reduce<T | undefined>(
    (cheapest, lot) =>
      !cheapest || lot.price < cheapest.price ? lot : cheapest,
    undefined,
  );
}
