import { describe, expect, it } from '@jest/globals';
import type { TicketTypeModality } from '../database/schema';
import {
  cheapestCurrentLot,
  type SalesLotInput,
  withSalesStatus,
} from './ticket-type-sales';

const now = new Date('2026-06-01T12:00:00Z');

function lot(
  id: string,
  overrides: Partial<SalesLotInput> & { modality?: TicketTypeModality } = {},
): SalesLotInput {
  return {
    id,
    batch: id,
    price: 50,
    quantity: 10,
    available: 10,
    modality: 'inteira',
    salesStartDate: null,
    salesEndDate: null,
    ...overrides,
  };
}

const onSaleIds = (lots: SalesLotInput[]) =>
  withSalesStatus(lots, now)
    .filter((item) => item.onSale)
    .map((item) => item.id);

describe('withSalesStatus()', () => {
  it('abre só o primeiro lote da fila na ordem de venda', () => {
    expect(
      onSaleIds([
        lot('segundo', { salesStartDate: new Date('2026-05-02') }),
        lot('primeiro', { salesStartDate: new Date('2026-05-01') }),
      ]),
    ).toEqual(['primeiro']);
  });

  it('abre o próximo lote quando o anterior esgota', () => {
    expect(
      onSaleIds([
        lot('primeiro', { price: 30, available: 0 }),
        lot('segundo', { price: 40 }),
        lot('terceiro', { price: 50 }),
      ]),
    ).toEqual(['segundo']);
  });

  it('abre o próximo lote quando o fim de vendas do anterior passa, mesmo com saldo', () => {
    expect(
      onSaleIds([
        lot('primeiro', {
          salesStartDate: new Date('2026-05-01'),
          salesEndDate: new Date('2026-05-31'),
        }),
        lot('segundo', { salesStartDate: new Date('2026-05-31') }),
      ]),
    ).toEqual(['segundo']);
  });

  it('não abre nenhum lote enquanto o atual ainda não começou a vender', () => {
    expect(
      onSaleIds([
        lot('primeiro', { salesStartDate: new Date('2026-07-01') }),
        lot('segundo', { salesStartDate: new Date('2026-07-02') }),
      ]),
    ).toEqual([]);
  });

  it('não abre nada quando todos os lotes fecharam', () => {
    expect(
      onSaleIds([
        lot('primeiro', { available: 0 }),
        lot('segundo', { salesEndDate: new Date('2026-05-01') }),
      ]),
    ).toEqual([]);
  });

  it('mantém uma fila independente por modalidade', () => {
    expect(
      onSaleIds([
        lot('inteira-1', { price: 50 }),
        lot('inteira-2', { price: 60 }),
        lot('meia-1', { modality: 'meia', price: 25, available: 0 }),
        lot('meia-2', { modality: 'meia', price: 30 }),
        lot('vip-1', { modality: 'vip', price: 200 }),
      ]),
    ).toEqual(['inteira-1', 'meia-2', 'vip-1']);
  });

  it('preserva a ordem de entrada e o restante dos campos', () => {
    const lots = [lot('b', { price: 60 }), lot('a', { price: 50 })];

    expect(withSalesStatus(lots, now)).toEqual([
      { ...lots[0], onSale: false },
      { ...lots[1], onSale: true },
    ]);
  });
});

describe('cheapestCurrentLot()', () => {
  const cheapestId = (lots: SalesLotInput[]) =>
    cheapestCurrentLot(lots, now)?.id;

  it('mostra o lote da vez mesmo que um lote seguinte seja mais barato', () => {
    expect(
      cheapestId([
        lot('primeiro', { price: 100, salesStartDate: new Date('2026-05-01') }),
        lot('segundo', { price: 40, salesStartDate: new Date('2026-07-01') }),
      ]),
    ).toBe('primeiro');
  });

  it('passa para o próximo lote quando o anterior esgota ou expira', () => {
    const proximo = lot('proximo', {
      price: 120,
      salesStartDate: new Date('2026-07-01'),
    });
    expect(
      cheapestId([
        lot('esgotado', {
          price: 80,
          available: 0,
          salesStartDate: new Date('2026-05-01'),
        }),
        proximo,
      ]),
    ).toBe('proximo');
    expect(
      cheapestId([
        lot('expirado', {
          price: 80,
          salesStartDate: new Date('2026-05-01'),
          salesEndDate: new Date('2026-05-31'),
        }),
        proximo,
      ]),
    ).toBe('proximo');
  });

  it('considera o lote da vez antes da abertura das vendas', () => {
    expect(
      cheapestId([lot('futuro', { salesStartDate: new Date('2026-07-01') })]),
    ).toBe('futuro');
  });

  it('usa o mais barato entre as filas de cada modalidade', () => {
    expect(
      cheapestId([
        lot('inteira', { price: 100 }),
        lot('meia', { price: 50, modality: 'meia' }),
      ]),
    ).toBe('meia');
  });

  it('cai no mais barato de todos quando nenhum lote está na vez', () => {
    expect(
      cheapestId([
        lot('caro', { price: 90, available: 0 }),
        lot('barato', { price: 30, available: 0 }),
      ]),
    ).toBe('barato');
  });

  it('retorna undefined sem lotes', () => {
    expect(cheapestId([])).toBeUndefined();
  });
});
