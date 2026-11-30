import { jest } from '@jest/globals';
import {
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DRIZZLE } from '../database/database.constants';
import { events, orders, ticketTypes, tickets } from '../database/schema';
import { EventService } from '../event/event.service';
import { OrderService } from '../order/order.service';
import { TicketTypeService } from '../ticket-type/ticket-type.service';
import { UsersService } from '../users/users.service';
import { TicketRepository } from './ticket.repository';
import { TicketService } from './ticket.service';

type Ticket = typeof tickets.$inferSelect;
type Order = typeof orders.$inferSelect;
type Event = typeof events.$inferSelect;
type TicketType = typeof ticketTypes.$inferSelect;

function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: 'ticket-1',
    qrCode: 'qr-1',
    orderId: 'order-1',
    eventId: 'event-1',
    ticketTypeId: 'type-1',
    holderUserId: 'user-1',
    status: 'emitido',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'order-1',
    userId: 'buyer-1',
    status: 'pago',
    totalAmount: 100,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeEvent(overrides: Partial<Event> = {}): Event {
  return {
    id: 'event-1',
    name: 'Festa Junina 2026',
    description: null,
    ageRating: null,
    organizerId: 'org-1',
    venueId: 'venue-1',
    startDate: new Date('2026-06-20T18:00:00Z'),
    endDate: new Date('2026-06-20T23:00:00Z'),
    salesStartDate: null,
    status: 'published',
    category: null,
    edition: null,
    photoUrl: null,
    featured: false,
    expectedAudience: null,
    batchMode: 'dated',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeTicketType(overrides: Partial<TicketType> = {}): TicketType {
  return {
    id: 'type-1',
    eventId: 'event-1',
    batch: '1º lote',
    price: 50,
    quantity: 100,
    modality: 'inteira',
    batchId: 'batch-1',
    description: null,
    salesStartDate: null,
    salesEndDate: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

const BUYER = {
  id: 'buyer-1',
  email: 'buyer@example.com',
  role: 'USER' as const,
};
const OTHER_USER = { ...BUYER, id: 'other-1' };
const ADMIN = { ...BUYER, id: 'admin-1', role: 'ADMIN' as const };

describe('TicketService', () => {
  let service: TicketService;
  let ticketRepository: {
    findAllByOrder: jest.Mock<TicketRepository['findAllByOrder']>;
    findAllByHolder: jest.Mock<TicketRepository['findAllByHolder']>;
    findById: jest.Mock<TicketRepository['findById']>;
    createMany: jest.Mock<TicketRepository['createMany']>;
    updateStatus: jest.Mock<TicketRepository['updateStatus']>;
    cancelByOrder: jest.Mock<TicketRepository['cancelByOrder']>;
  };
  // Executa o callback com um `tx` de mentira: o service não inspeciona o
  // executor, só o repassa adiante (order service e repository são mockados).
  const tx = { tx: true } as never;
  const db = {
    transaction: jest.fn(async (cb: (tx: never) => unknown) => cb(tx)),
  };
  let orderService: {
    findById: jest.Mock<OrderService['findById']>;
    findItems: jest.Mock<OrderService['findItems']>;
    assertBatchesHaveStock: jest.Mock<OrderService['assertBatchesHaveStock']>;
  };
  let eventService: { findOne: jest.Mock<EventService['findOne']> };
  let ticketTypeService: {
    findOne: jest.Mock<TicketTypeService['findOne']>;
  };
  let usersService: { findOne: jest.Mock<UsersService['findOne']> };

  beforeEach(async () => {
    ticketRepository = {
      findAllByOrder: jest.fn<TicketRepository['findAllByOrder']>(),
      findAllByHolder: jest.fn<TicketRepository['findAllByHolder']>(),
      findById: jest.fn<TicketRepository['findById']>(),
      createMany: jest.fn<TicketRepository['createMany']>(),
      updateStatus: jest.fn<TicketRepository['updateStatus']>(),
      cancelByOrder: jest.fn<TicketRepository['cancelByOrder']>(),
    };
    db.transaction.mockClear();
    orderService = {
      findById: jest.fn<OrderService['findById']>(),
      findItems: jest.fn<OrderService['findItems']>(),
      assertBatchesHaveStock: jest.fn<OrderService['assertBatchesHaveStock']>(),
    };
    eventService = { findOne: jest.fn<EventService['findOne']>() };
    ticketTypeService = {
      findOne: jest.fn<TicketTypeService['findOne']>(),
    };
    usersService = { findOne: jest.fn<UsersService['findOne']>() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TicketService,
        { provide: DRIZZLE, useValue: db },
        { provide: TicketRepository, useValue: ticketRepository },
        { provide: OrderService, useValue: orderService },
        { provide: EventService, useValue: eventService },
        { provide: TicketTypeService, useValue: ticketTypeService },
        { provide: UsersService, useValue: usersService },
      ],
    }).compile();

    service = module.get(TicketService);
  });

  describe('findAllByHolder()', () => {
    it('lista só os ingressos em que o usuário é titular', async () => {
      const rows = [makeTicket({ holderUserId: BUYER.id })] as never;
      ticketRepository.findAllByHolder.mockResolvedValue(rows);

      await expect(service.findAllByHolder(BUYER.id)).resolves.toEqual(rows);
      expect(ticketRepository.findAllByHolder).toHaveBeenCalledWith(BUYER.id);
    });

    it('devolve lista vazia quando o usuário não tem ingressos', async () => {
      ticketRepository.findAllByHolder.mockResolvedValue([]);

      await expect(service.findAllByHolder(BUYER.id)).resolves.toEqual([]);
    });
  });

  describe('issueForPaidOrder()', () => {
    const tx = { tx: true } as never;
    const items = [
      {
        ticketTypeId: 'type-1',
        quantity: 2,
        ticketType: { eventId: 'event-1' },
      },
      {
        ticketTypeId: 'type-2',
        quantity: 1,
        ticketType: { eventId: 'event-2' },
      },
    ];

    beforeEach(() => {
      ticketRepository.createMany.mockImplementation(async (data) =>
        data.map((item, index) => makeTicket({ ...item, id: `t-${index}` })),
      );
    });

    it('emite um ingresso por unidade comprada, com o comprador como titular', async () => {
      await service.issueForPaidOrder(makeOrder(), items, tx);

      const [data, executor] = ticketRepository.createMany.mock.calls[0];
      expect(executor).toBe(tx);
      expect(data).toHaveLength(3);
      expect(data.map((ticket) => ticket.ticketTypeId)).toEqual([
        'type-1',
        'type-1',
        'type-2',
      ]);
      expect(data.map((ticket) => ticket.eventId)).toEqual([
        'event-1',
        'event-1',
        'event-2',
      ]);
      expect(data.every((ticket) => ticket.holderUserId === 'buyer-1')).toBe(
        true,
      );
      expect(data.every((ticket) => ticket.orderId === 'order-1')).toBe(true);
    });

    it('gera um QR code único de 64 caracteres por ingresso', async () => {
      await service.issueForPaidOrder(makeOrder(), items, tx);

      const [data] = ticketRepository.createMany.mock.calls[0];
      const codes = data.map((ticket) => ticket.qrCode);
      expect(new Set(codes).size).toBe(3);
      expect(codes.every((code) => /^[0-9a-f]{64}$/.test(code))).toBe(true);
    });

    it.each(['pendente', 'cancelado'] as const)(
      'não emite para pedido %s',
      async (status) => {
        await expect(
          service.issueForPaidOrder(makeOrder({ status }), items, tx),
        ).rejects.toBeInstanceOf(UnprocessableEntityException);
        expect(ticketRepository.createMany).not.toHaveBeenCalled();
      },
    );
  });

  describe('findAllByOrder()', () => {
    it('lista os ingressos do pedido para o comprador', async () => {
      const rows = [makeTicket()];
      orderService.findById.mockResolvedValue(makeOrder());
      ticketRepository.findAllByOrder.mockResolvedValue(rows);

      const result = await service.findAllByOrder('order-1', BUYER);

      expect(orderService.findById).toHaveBeenCalledWith('order-1');
      expect(ticketRepository.findAllByOrder).toHaveBeenCalledWith('order-1');
      expect(result).toEqual(rows);
    });

    it('ADMIN lista os ingressos de qualquer pedido', async () => {
      orderService.findById.mockResolvedValue(makeOrder());
      ticketRepository.findAllByOrder.mockResolvedValue([]);

      await expect(service.findAllByOrder('order-1', ADMIN)).resolves.toEqual(
        [],
      );
    });

    it('lança NotFound quando o pedido é de outra pessoa', async () => {
      orderService.findById.mockResolvedValue(makeOrder());

      await expect(
        service.findAllByOrder('order-1', OTHER_USER),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(ticketRepository.findAllByOrder).not.toHaveBeenCalled();
    });

    it('lança NotFound quando o pedido não existe, em vez de lista vazia', async () => {
      orderService.findById.mockRejectedValue(
        new NotFoundException('Pedido order-1 não encontrado'),
      );

      await expect(
        service.findAllByOrder('order-1', BUYER),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(ticketRepository.findAllByOrder).not.toHaveBeenCalled();
    });
  });

  describe('findOne()', () => {
    it('retorna o ingresso ao titular sem consultar o pedido', async () => {
      const ticket = makeTicket({ holderUserId: OTHER_USER.id });
      ticketRepository.findById.mockResolvedValue(ticket);

      await expect(service.findOne('ticket-1', OTHER_USER)).resolves.toEqual(
        ticket,
      );
      expect(orderService.findById).not.toHaveBeenCalled();
    });

    it('retorna o ingresso ao comprador do pedido', async () => {
      const ticket = makeTicket();
      ticketRepository.findById.mockResolvedValue(ticket);
      orderService.findById.mockResolvedValue(makeOrder());

      await expect(service.findOne('ticket-1', BUYER)).resolves.toEqual(ticket);
      expect(orderService.findById).toHaveBeenCalledWith('order-1');
    });

    it('retorna qualquer ingresso para ADMIN', async () => {
      const ticket = makeTicket();
      ticketRepository.findById.mockResolvedValue(ticket);

      await expect(service.findOne('ticket-1', ADMIN)).resolves.toEqual(ticket);
    });

    it('lança NotFound para quem não é titular nem comprador', async () => {
      ticketRepository.findById.mockResolvedValue(makeTicket());
      orderService.findById.mockResolvedValue(makeOrder());

      await expect(
        service.findOne('ticket-1', OTHER_USER),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('lança NotFound quando o ingresso não existe', async () => {
      ticketRepository.findById.mockResolvedValue(undefined);

      await expect(service.findOne('ticket-1', ADMIN)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('create()', () => {
    const dto = {
      tickets: [
        { eventId: 'event-1', ticketTypeId: 'type-1', holderUserId: 'user-1' },
        { eventId: 'event-1', ticketTypeId: 'type-1' },
      ],
    };

    beforeEach(() => {
      orderService.findById.mockResolvedValue(makeOrder());
      orderService.findItems.mockResolvedValue([
        { ticketTypeId: 'type-1' },
      ] as never);
      eventService.findOne.mockResolvedValue(makeEvent());
      ticketTypeService.findOne.mockResolvedValue(makeTicketType());
      usersService.findOne.mockResolvedValue({} as never);
      // Estoque OK por padrão (o OrderService não reclama).
      orderService.assertBatchesHaveStock.mockResolvedValue(new Map() as never);
      ticketRepository.createMany.mockImplementation((data) =>
        Promise.resolve(data.map((row) => makeTicket(row))),
      );
    });

    it('emite um ingresso por item, com QR code próprio e titular padrão igual ao comprador', async () => {
      await service.create('order-1', dto);

      const [rows] = ticketRepository.createMany.mock.calls[0];
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        orderId: 'order-1',
        eventId: 'event-1',
        ticketTypeId: 'type-1',
        holderUserId: 'user-1',
      });
      expect(rows[1].holderUserId).toBe('buyer-1');
      expect(rows[0].qrCode).toMatch(/^[0-9a-f]{64}$/);
      expect(rows[1].qrCode).toMatch(/^[0-9a-f]{64}$/);
      expect(rows[0].qrCode).not.toBe(rows[1].qrCode);
    });

    it('valida cada evento, tipo e titular uma única vez, mesmo repetidos', async () => {
      await service.create('order-1', {
        tickets: [
          { eventId: 'event-1', ticketTypeId: 'type-1' },
          { eventId: 'event-1', ticketTypeId: 'type-1' },
        ],
      });

      expect(eventService.findOne).toHaveBeenCalledTimes(1);
      expect(ticketTypeService.findOne).toHaveBeenCalledTimes(1);
      expect(ticketTypeService.findOne).toHaveBeenCalledWith(
        'event-1',
        'type-1',
      );
      expect(usersService.findOne).toHaveBeenCalledTimes(1);
    });

    it('lança NotFound quando o pedido não existe', async () => {
      orderService.findById.mockRejectedValue(new NotFoundException());

      await expect(service.create('order-1', dto)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(ticketRepository.createMany).not.toHaveBeenCalled();
    });

    it.each(['pendente', 'cancelado'] as const)(
      'lança 422 quando o pedido está %s',
      async (status) => {
        orderService.findById.mockResolvedValue(makeOrder({ status }));

        await expect(service.create('order-1', dto)).rejects.toBeInstanceOf(
          UnprocessableEntityException,
        );
        expect(ticketRepository.createMany).not.toHaveBeenCalled();
      },
    );

    it('lança NotFound quando o evento não existe', async () => {
      eventService.findOne.mockRejectedValue(new NotFoundException());

      await expect(service.create('order-1', dto)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(ticketRepository.createMany).not.toHaveBeenCalled();
    });

    it('lança 422 quando o evento está cancelado', async () => {
      eventService.findOne.mockResolvedValue(
        makeEvent({ status: 'cancelled' }),
      );

      await expect(service.create('order-1', dto)).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
      expect(ticketRepository.createMany).not.toHaveBeenCalled();
    });

    it('lança NotFound quando o tipo de ingresso não pertence ao evento informado', async () => {
      ticketTypeService.findOne.mockRejectedValue(new NotFoundException());

      await expect(service.create('order-1', dto)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(ticketRepository.createMany).not.toHaveBeenCalled();
    });

    it('lança NotFound quando o titular não existe, sem criar nenhum ingresso do lote', async () => {
      usersService.findOne.mockRejectedValue(new NotFoundException());

      await expect(service.create('order-1', dto)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(ticketRepository.createMany).not.toHaveBeenCalled();
    });

    it('propaga erros inesperados ao consultar o titular', async () => {
      const boom = new Error('db down');
      usersService.findOne.mockRejectedValue(boom);

      await expect(service.create('order-1', dto)).rejects.toBe(boom);
    });

    it('confere o estoque e insere na mesma transaction', async () => {
      await service.create('order-1', dto);

      expect(db.transaction).toHaveBeenCalledTimes(1);
      const [, stockExecutor] =
        orderService.assertBatchesHaveStock.mock.calls[0];
      const [, insertExecutor] = ticketRepository.createMany.mock.calls[0];
      expect(stockExecutor).toBe(insertExecutor);
    });

    it('agrega os ingressos pedidos por lote ao conferir o estoque', async () => {
      // dto pede 2 ingressos do type-1 -> uma única entrada com quantity 2.
      await service.create('order-1', dto);

      const [requested] = orderService.assertBatchesHaveStock.mock.calls[0];
      expect(requested).toEqual([{ ticketTypeId: 'type-1', quantity: 2 }]);
    });

    it('lança 422 e não insere quando o lote não pertence aos itens do pedido', async () => {
      orderService.findItems.mockResolvedValue([
        { ticketTypeId: 'other-type' },
      ] as never);

      await expect(service.create('order-1', dto)).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
      expect(orderService.assertBatchesHaveStock).not.toHaveBeenCalled();
      expect(ticketRepository.createMany).not.toHaveBeenCalled();
    });

    it('propaga o 422 e não insere quando o lote está sem vagas', async () => {
      orderService.assertBatchesHaveStock.mockRejectedValue(
        new UnprocessableEntityException('O lote "1º lote" está esgotado'),
      );

      await expect(service.create('order-1', dto)).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
      expect(ticketRepository.createMany).not.toHaveBeenCalled();
    });
  });

  describe('update()', () => {
    it.each(['usado', 'cancelado'] as const)(
      'muda de emitido para %s',
      async (status) => {
        const updated = makeTicket({ status });
        ticketRepository.findById.mockResolvedValue(makeTicket());
        ticketRepository.updateStatus.mockResolvedValue(updated);

        const result = await service.update('ticket-1', { status });

        expect(ticketRepository.updateStatus).toHaveBeenCalledWith(
          'ticket-1',
          'emitido',
          status,
        );
        expect(result).toEqual(updated);
      },
    );

    it.each([
      ['emitido', 'emitido'],
      ['usado', 'emitido'],
      ['usado', 'cancelado'],
      ['cancelado', 'emitido'],
      ['cancelado', 'usado'],
    ] as const)('lança 422 ao tentar %s → %s', async (from, to) => {
      ticketRepository.findById.mockResolvedValue(makeTicket({ status: from }));

      await expect(
        service.update('ticket-1', { status: to }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(ticketRepository.updateStatus).not.toHaveBeenCalled();
    });

    it('lança NotFound quando o ingresso não existe', async () => {
      ticketRepository.findById.mockResolvedValue(undefined);

      await expect(
        service.update('ticket-1', { status: 'usado' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('lança 422 quando outra requisição mudou o status antes (dupla leitura na portaria)', async () => {
      ticketRepository.findById.mockResolvedValue(makeTicket());
      ticketRepository.updateStatus.mockResolvedValue(undefined);

      await expect(
        service.update('ticket-1', { status: 'usado' }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });
  });

  describe('cancelByOrder()', () => {
    it('cancela todos os ingressos do pedido dentro da transaction recebida', async () => {
      const cancelled = [makeTicket({ status: 'cancelado' })];
      ticketRepository.cancelByOrder.mockResolvedValue(cancelled);

      await expect(service.cancelByOrder('order-1', tx)).resolves.toBe(
        cancelled,
      );
      expect(ticketRepository.cancelByOrder).toHaveBeenCalledWith(
        'order-1',
        tx,
      );
    });
  });
});
