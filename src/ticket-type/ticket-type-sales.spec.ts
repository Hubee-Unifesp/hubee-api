import { describe, expect, it } from '@jest/globals';
import {
  batchStates,
  cheapestCurrentLot,
  withSalesStatus,
  type SalesBatchInput,
  type SalesLotInput,
} from './ticket-type-sales';

const NOW = new Date('2026-12-01T12:00:00Z');
const BEFORE = new Date('2026-11-01T12:00:00Z');
const AFTER = new Date('2027-01-01T12:00:00Z');

function batch(
  id: string,
  position: number,
  overrides: Partial<SalesBatchInput> = {},
): SalesBatchInput {
  return {
    id,
    eventId: 'event-1',
    name: `${position}º Lote`,
    position,
    salesStartDate: null,
    salesEndDate: null,
    closedAt: null,
    ...overrides,
  };
}

function category(
  id: string,
  batchId: string,
  overrides: Partial<SalesLotInput> = {},
): SalesLotInput {
  return {
    id,
    eventId: 'event-1',
    batchId,
    batch: id,
    price: 50,
    quantity: 100,
    available: 100,
    modality: 'inteira',
    salesStartDate: null,
    salesEndDate: null,
    createdAt: BEFORE,
    ...overrides,
  };
}

const LOTE_1 = batch('b1', 1);
const LOTE_2 = batch('b2', 2);
const LOTE_3 = batch('b3', 3);

describe('batchStates', () => {
  it('só o primeiro lote aberto vende; os outros esperam', () => {
    const states = batchStates(
      [LOTE_2, LOTE_1, LOTE_3],
      [category('i1', 'b1'), category('i2', 'b2'), category('i3', 'b3')],
      'dated',
      NOW,
    );

    expect(Object.fromEntries(states)).toEqual({
      b1: 'on_sale',
      b2: 'waiting',
      b3: 'waiting',
    });
  });

  it('vira o lote quando todas as categorias esgotam, não quando só uma esgota', () => {
    const meiaEsgotada = batchStates(
      [LOTE_1, LOTE_2],
      [
        category('i1', 'b1'),
        category('m1', 'b1', { modality: 'meia', available: 0 }),
        category('i2', 'b2'),
      ],
      'dated',
      NOW,
    );
    expect(meiaEsgotada.get('b1')).toBe('on_sale');

    const tudoEsgotado = batchStates(
      [LOTE_1, LOTE_2],
      [
        category('i1', 'b1', { available: 0 }),
        category('m1', 'b1', { modality: 'meia', available: 0 }),
        category('i2', 'b2'),
      ],
      'dated',
      NOW,
    );
    expect(Object.fromEntries(tudoEsgotado)).toEqual({
      b1: 'sold_out',
      b2: 'on_sale',
    });
  });

  it('no modo por data, vira quando vence e espera a data de início', () => {
    const states = batchStates(
      [
        batch('b1', 1, { salesEndDate: BEFORE }),
        batch('b2', 2, { salesStartDate: AFTER }),
      ],
      [category('i1', 'b1'), category('i2', 'b2')],
      'dated',
      NOW,
    );

    expect(Object.fromEntries(states)).toEqual({
      b1: 'expired',
      b2: 'scheduled',
    });
  });

  it('no modo manual ignora as datas e só vira por encerramento ou esgotamento', () => {
    const states = batchStates(
      [
        batch('b1', 1, { salesEndDate: BEFORE, closedAt: BEFORE }),
        batch('b2', 2, { salesStartDate: AFTER, salesEndDate: BEFORE }),
      ],
      [category('i1', 'b1'), category('i2', 'b2')],
      'manual',
      NOW,
    );

    expect(Object.fromEntries(states)).toEqual({
      b1: 'closed',
      b2: 'on_sale',
    });
  });

  it('pula lote sem categorias', () => {
    const states = batchStates(
      [LOTE_1, LOTE_2],
      [category('i2', 'b2')],
      'dated',
      NOW,
    );

    expect(Object.fromEntries(states)).toEqual({
      b1: 'waiting',
      b2: 'on_sale',
    });
  });
});

describe('withSalesStatus', () => {
  it('vende só as categorias com saldo do lote da vez e informa o lote', () => {
    const lots = withSalesStatus(
      [
        category('i1', 'b1'),
        category('m1', 'b1', { modality: 'meia', available: 0 }),
        category('i2', 'b2'),
      ],
      [LOTE_1, LOTE_2],
      new Map([['event-1', 'dated' as const]]),
      NOW,
    );

    expect(
      lots.map((lot) => [lot.id, lot.onSale, lot.batchName, lot.batchState]),
    ).toEqual([
      ['i1', true, '1º Lote', 'on_sale'],
      ['m1', false, '1º Lote', 'on_sale'],
      ['i2', false, '2º Lote', 'waiting'],
    ]);
  });

  it('calcula cada evento com o próprio modo', () => {
    const lots = withSalesStatus(
      [
        category('a', 'ba', { eventId: 'e-a' }),
        category('b', 'bb', { eventId: 'e-b' }),
      ],
      [
        batch('ba', 1, { eventId: 'e-a', salesEndDate: BEFORE }),
        batch('bb', 1, { eventId: 'e-b', salesEndDate: BEFORE }),
      ],
      new Map([
        ['e-a', 'dated' as const],
        ['e-b', 'manual' as const],
      ]),
      NOW,
    );

    expect(lots.map((lot) => [lot.id, lot.onSale])).toEqual([
      ['a', false],
      ['b', true],
    ]);
  });
});

describe('cheapestCurrentLot', () => {
  it('usa a categoria mais barata com saldo do lote da vez', () => {
    const lots = withSalesStatus(
      [
        category('i1', 'b1', { price: 80 }),
        category('m1', 'b1', { modality: 'meia', price: 40, available: 0 }),
        category('v1', 'b1', { modality: 'vip', price: 200 }),
        category('i2', 'b2', { price: 10 }),
      ],
      [LOTE_1, LOTE_2],
      new Map([['event-1', 'dated' as const]]),
      NOW,
    );

    expect(cheapestCurrentLot(lots)?.id).toBe('i1');
  });

  it('cai na mais barata de todas quando nenhum lote está na vez', () => {
    const lots = withSalesStatus(
      [
        category('i1', 'b1', { price: 80, available: 0 }),
        category('i2', 'b2', { price: 60, available: 0 }),
      ],
      [LOTE_1, LOTE_2],
      new Map([['event-1', 'dated' as const]]),
      NOW,
    );

    expect(cheapestCurrentLot(lots)?.id).toBe('i2');
  });
});
