import { jest } from '@jest/globals';
import {
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DRIZZLE } from '../database/database.constants';
import { events, orderItems, orders, ticketTypes } from '../database/schema';
import { NotificationsService } from '../notifications/notifications.service';
import { TicketTypeService } from '../ticket-type/ticket-type.service';
import { UsersService } from '../users/users.service';
import { OrderItemRepository } from './order-item.repository';
import { OrderRepository } from './order.repository';
import { OrderService } from './order.service';
import { AuthenticatedUser } from '../auth/decorators/current-user.decorator';

type Order = typeof orders.$inferSelect;

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'order-1',
    userId: 'user-1',
    status: 'pendente',
    totalAmount: 150.5,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

type Event = typeof events.$inferSelect;
type TicketType = typeof ticketTypes.$inferSelect;
type OrderItem = typeof orderItems.$inferSelect;

function makeEvent(overrides: Partial<Event> = {}): Event {
  return {
    id: 'event-1',
    name: 'Festa Junina',
    description: null,
    ageRating: null,
    organizerId: 'org-1',
    venueId: 'venue-1',
    startDate: new Date('2999-06-20T18:00:00Z'),
    endDate: new Date('2999-06-20T23:00:00Z'),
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
    quantity: 10,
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

function makeItem(overrides: Partial<OrderItem> = {}): OrderItem {
  return {
    id: 'item-1',
    orderId: 'order-1',
    ticketTypeId: 'type-1',
    quantity: 2,
    unitPrice: 50,
    createdAt: new Date(),
    ...overrides,
  };
}

describe('OrderService', () => {
  let service: OrderService;
  let orderRepository: {
    findAll: jest.Mock<OrderRepository['findAll']>;
    findAllWithDetails: jest.Mock<OrderRepository['findAllWithDetails']>;
    findById: jest.Mock<OrderRepository['findById']>;
    findByIdWithDetails: jest.Mock<OrderRepository['findByIdWithDetails']>;
    create: jest.Mock<OrderRepository['create']>;
    update: jest.Mock<OrderRepository['update']>;
    findByIdForUpdate: jest.Mock<OrderRepository['findByIdForUpdate']>;
  };
  let orderItemRepository: {
    findByOrder: jest.Mock<OrderItemRepository['findByOrder']>;
    findEventsForShare: jest.Mock<OrderItemRepository['findEventsForShare']>;
    createMany: jest.Mock<OrderItemRepository['createMany']>;
    sumReservedByTicketType: jest.Mock<
      OrderItemRepository['sumReservedByTicketType']
    >;
  };
  let usersService: {
    findOne: jest.Mock<UsersService['findOne']>;
  };
  let ticketTypeService: {
    lockForPurchase: jest.Mock<TicketTypeService['lockForPurchase']>;
    findOnSaleIds: jest.Mock<TicketTypeService['findOnSaleIds']>;
  };
  let notificationsService: {
    notifyOrderCancelled: jest.Mock<
      NotificationsService['notifyOrderCancelled']
    >;
  };
  const tx = { tx: true };
  const db = {
    transaction: jest.fn(async (callback: (tx: unknown) => unknown) =>
      callback(tx),
    ),
  };

  const mockAuthUser: AuthenticatedUser = {
    id: 'user-1',
    email: 'teste@exemplo.com',
    role: 'USER',
  };

  const mockAdmin: AuthenticatedUser = {
    id: 'admin-1',
    email: 'admin@exemplo.com',
    role: 'ADMIN',
  };

  beforeEach(async () => {
    db.transaction.mockClear();
    orderRepository = {
      findAll: jest.fn<OrderRepository['findAll']>(),
      findAllWithDetails: jest.fn<OrderRepository['findAllWithDetails']>(),
      findById: jest.fn<OrderRepository['findById']>(),
      findByIdWithDetails: jest.fn<OrderRepository['findByIdWithDetails']>(),
      create: jest.fn<OrderRepository['create']>(),
      update: jest.fn<OrderRepository['update']>(),
      findByIdForUpdate: jest.fn<OrderRepository['findByIdForUpdate']>(),
    };
    orderItemRepository = {
      findByOrder: jest.fn<OrderItemRepository['findByOrder']>(),
      findEventsForShare: jest.fn<OrderItemRepository['findEventsForShare']>(),
      createMany: jest.fn<OrderItemRepository['createMany']>(),
      sumReservedByTicketType:
        jest.fn<OrderItemRepository['sumReservedByTicketType']>(),
    };
    ticketTypeService = {
      lockForPurchase: jest.fn<TicketTypeService['lockForPurchase']>(),
      findOnSaleIds: jest.fn<TicketTypeService['findOnSaleIds']>(
        async () => new Set(['type-1', 'type-2']),
      ),
    };
    usersService = {
      findOne: jest.fn<UsersService['findOne']>(),
    };
    notificationsService = {
      notifyOrderCancelled:
        jest.fn<NotificationsService['notifyOrderCancelled']>(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrderService,
        { provide: DRIZZLE, useValue: db },
        { provide: OrderRepository, useValue: orderRepository },
        { provide: OrderItemRepository, useValue: orderItemRepository },
        { provide: UsersService, useValue: usersService },
        { provide: TicketTypeService, useValue: ticketTypeService },
        { provide: NotificationsService, useValue: notificationsService },
      ],
    }).compile();

    service = module.get(OrderService);
  });

  describe('findAll()', () => {
    it('repassa os filtros de usuário e status para o repositório', async () => {
      const rows = [makeOrder()];
      orderRepository.findAll.mockResolvedValue(rows);

      const result = await service.findAll({
        userId: 'user-1',
        status: 'pendente',
      });

      expect(orderRepository.findAll).toHaveBeenCalledWith({
        userId: 'user-1',
        status: 'pendente',
      });
      expect(result).toEqual(rows);
    });

    it('repassa o filtro de usuário vindo dentro dos filtros sem apagá-lo', async () => {
      orderRepository.findAll.mockResolvedValue([]);

      await service.findAll({ userId: 'user-1' });

      expect(orderRepository.findAll).toHaveBeenCalledWith({
        userId: 'user-1',
      });
    });
  });

  describe('findAllWithDetails()', () => {
    it('repassa os filtros e retorna os pedidos formatados com detalhes', async () => {
      const order = makeOrder();
      const event = makeEvent();
      const ticketType = makeTicketType();
      const rawOrder = {
        ...order,
        items: [{ ...makeItem(), ticketType: { ...ticketType, event } }],
        payment: {
          id: 'pay-1',
          status: 'confirmado',
          paymentMethod: 'pix',
          amount: 150.5,
          paidAt: new Date(),
        },
      };
      orderRepository.findAllWithDetails.mockResolvedValue([rawOrder as never]);

      const result = await service.findAllWithDetails({ userId: 'user-1' });

      expect(orderRepository.findAllWithDetails).toHaveBeenCalledWith({
        userId: 'user-1',
      });
      expect(result).toHaveLength(1);
      expect(result[0].event).toEqual({
        id: event.id,
        name: event.name,
        startDate: event.startDate,
        endDate: event.endDate,
        photoUrl: null,
        status: event.status,
      });
      expect(result[0].items[0].ticketTypeBatch).toBe(ticketType.batch);
      expect(result[0].payment?.status).toBe('confirmado');
    });
  });

  describe('findById()', () => {
    it('retorna o pedido quando ele existe sem checagem de usuário', async () => {
      const order = makeOrder();
      orderRepository.findById.mockResolvedValue(order);

      await expect(service.findById('order-1')).resolves.toEqual(order);
    });

    it('lança NotFound quando o pedido não existe', async () => {
      orderRepository.findById.mockResolvedValue(undefined);

      await expect(service.findById('order-1')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('findOne()', () => {
    it('retorna o pedido quando ele pertence ao usuário autenticado', async () => {
      const order = makeOrder({ userId: 'user-1' });
      const event = makeEvent();
      const ticketType = makeTicketType();
      const rawOrder = {
        ...order,
        items: [{ ...makeItem(), ticketType: { ...ticketType, event } }],
        payment: null,
      };
      orderRepository.findById.mockResolvedValue(order);
      orderRepository.findByIdWithDetails.mockResolvedValue(rawOrder as never);

      const result = await service.findOne('order-1', mockAuthUser);

      expect(result.id).toBe('order-1');
      expect(result.event?.id).toBe(event.id);
      expect(result.items).toHaveLength(1);
    });

    it('retorna o pedido para ADMIN mesmo sendo de outro usuário', async () => {
      const order = makeOrder({ userId: 'outro-usuario' });
      const rawOrder = { ...order, items: [], payment: null };
      orderRepository.findById.mockResolvedValue(order);
      orderRepository.findByIdWithDetails.mockResolvedValue(rawOrder as never);

      const result = await service.findOne('order-1', mockAdmin);

      expect(result.id).toBe('order-1');
      expect(result.items).toEqual([]);
    });

    it('lança NotFound quando o pedido não existe', async () => {
      orderRepository.findById.mockResolvedValue(undefined);

      await expect(
        service.findOne('order-1', mockAuthUser),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('responde NotFound quando o pedido é de outro usuário', async () => {
      orderRepository.findById.mockResolvedValue(
        makeOrder({ userId: 'outro-usuario' }),
      );

      await expect(
        service.findOne('order-1', mockAuthUser),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('create()', () => {
    const completeProfile = {
      id: 'user-1',
      cpf: '123',
      birthDate: '1990-01-01',
    } as never;

    function givenLot(
      ticketType: Partial<TicketType> = {},
      event: Partial<Event> = {},
      reserved = 0,
    ) {
      const lot = {
        ticketType: makeTicketType(ticketType),
        event: makeEvent(event),
      };
      ticketTypeService.lockForPurchase.mockResolvedValue([lot]);
      orderItemRepository.sumReservedByTicketType.mockResolvedValue(
        new Map(reserved ? [[lot.ticketType.id, reserved]] : []),
      );
      return lot;
    }

    beforeEach(() => {
      usersService.findOne.mockResolvedValue(completeProfile);
      orderRepository.create.mockImplementation(async (data) =>
        makeOrder({ ...data, id: 'order-1' }),
      );
      orderItemRepository.createMany.mockImplementation(async (data) =>
        data.map((item, index) => makeItem({ ...item, id: `item-${index}` })),
      );
    });

    it('cria o pedido e os itens na mesma transaction, com o total calculado no servidor', async () => {
      givenLot({ price: 50.1 });

      const result = await service.create(mockAuthUser, {
        items: [{ ticketTypeId: 'type-1', quantity: 3 }],
      });

      expect(ticketTypeService.lockForPurchase).toHaveBeenCalledWith(
        ['type-1'],
        tx,
      );
      expect(ticketTypeService.findOnSaleIds).toHaveBeenCalledWith(
        ['event-1'],
        tx,
        expect.any(Date),
      );
      expect(orderRepository.create).toHaveBeenCalledWith(
        { userId: 'user-1', totalAmount: 150.3 },
        tx,
      );
      expect(orderItemRepository.createMany).toHaveBeenCalledWith(
        [
          {
            orderId: 'order-1',
            ticketTypeId: 'type-1',
            quantity: 3,
            unitPrice: 50.1,
          },
        ],
        tx,
      );
      expect(result.status).toBe('pendente');
      expect(result.totalAmount).toBe(150.3);
      expect(result.items).toHaveLength(1);
    });

    it('soma as linhas repetidas do mesmo lote antes de conferir o saldo', async () => {
      givenLot({ quantity: 5 });

      await expect(
        service.create(mockAuthUser, {
          items: [
            { ticketTypeId: 'type-1', quantity: 3 },
            { ticketTypeId: 'type-1', quantity: 3 },
          ],
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(orderRepository.create).not.toHaveBeenCalled();
    });

    it('permite comprar exatamente o saldo que sobrou', async () => {
      givenLot({ quantity: 10 }, {}, 8);

      await expect(
        service.create(mockAuthUser, {
          items: [{ ticketTypeId: 'type-1', quantity: 2 }],
        }),
      ).resolves.toMatchObject({ totalAmount: 100 });
    });

    it('recusa lote esgotado com 422 e não grava nada', async () => {
      givenLot({ quantity: 10 }, {}, 10);

      await expect(
        service.create(mockAuthUser, {
          items: [{ ticketTypeId: 'type-1', quantity: 1 }],
        }),
      ).rejects.toThrow('está esgotado');
      expect(orderRepository.create).not.toHaveBeenCalled();
      expect(orderItemRepository.createMany).not.toHaveBeenCalled();
    });

    it('recusa quantidade maior que o saldo e informa quanto resta', async () => {
      givenLot({ quantity: 10 }, {}, 8);

      await expect(
        service.create(mockAuthUser, {
          items: [{ ticketTypeId: 'type-1', quantity: 3 }],
        }),
      ).rejects.toThrow('tem apenas 2 ingresso(s) disponível(is)');
      expect(orderRepository.create).not.toHaveBeenCalled();
    });

    it('um item sem saldo derruba o pedido inteiro, mesmo que os outros tenham', async () => {
      const ok = {
        ticketType: makeTicketType({ id: 'type-1', quantity: 10 }),
        event: makeEvent(),
      };
      const sold = {
        ticketType: makeTicketType({ id: 'type-2', quantity: 1 }),
        event: makeEvent(),
      };
      ticketTypeService.lockForPurchase.mockResolvedValue([ok, sold]);
      orderItemRepository.sumReservedByTicketType.mockResolvedValue(
        new Map([['type-2', 1]]),
      );

      await expect(
        service.create(mockAuthUser, {
          items: [
            { ticketTypeId: 'type-1', quantity: 1 },
            { ticketTypeId: 'type-2', quantity: 1 },
          ],
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(orderRepository.create).not.toHaveBeenCalled();
    });

    it('lança NotFound quando o lote não existe', async () => {
      ticketTypeService.lockForPurchase.mockResolvedValue([]);
      orderItemRepository.sumReservedByTicketType.mockResolvedValue(new Map());

      await expect(
        service.create(mockAuthUser, {
          items: [{ ticketTypeId: 'type-1', quantity: 1 }],
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(orderRepository.create).not.toHaveBeenCalled();
    });

    it.each([
      ['rascunho', { status: 'draft' as const }],
      ['cancelado', { status: 'cancelled' as const }],
      ['encerrado', { status: 'finished' as const }],
      ['com vendas ainda fechadas', { salesStartDate: new Date('2999-01-01') }],
      ['que já terminou', { endDate: new Date('2000-01-01') }],
    ])('recusa comprar de evento %s', async (_label, event) => {
      givenLot({}, event);

      await expect(
        service.create(mockAuthUser, {
          items: [{ ticketTypeId: 'type-1', quantity: 1 }],
        }),
      ).rejects.toThrow('não estão abertas');
      expect(orderRepository.create).not.toHaveBeenCalled();
    });

    it('recusa comprar categoria cujo lote não está vendendo (fora da janela ou na fila)', async () => {
      givenLot({ salesStartDate: new Date('2999-01-01') });
      ticketTypeService.findOnSaleIds.mockResolvedValue(new Set());

      await expect(
        service.create(mockAuthUser, {
          items: [{ ticketTypeId: 'type-1', quantity: 1 }],
        }),
      ).rejects.toThrow('As vendas do lote "1º lote"');
      expect(orderRepository.create).not.toHaveBeenCalled();
    });

    it('vende lote dentro da própria janela de vendas', async () => {
      givenLot({
        salesStartDate: new Date('2000-01-01'),
        salesEndDate: new Date('2999-01-01'),
      });

      await expect(
        service.create(mockAuthUser, {
          items: [{ ticketTypeId: 'type-1', quantity: 1 }],
        }),
      ).resolves.toBeDefined();
    });

    it('recusa lote que ainda não é o atual da fila, mesmo com saldo e janela aberta', async () => {
      givenLot({ batch: '2º lote' });
      ticketTypeService.findOnSaleIds.mockResolvedValue(new Set(['type-0']));

      await expect(
        service.create(mockAuthUser, {
          items: [{ ticketTypeId: 'type-1', quantity: 1 }],
        }),
      ).rejects.toThrow(
        'As vendas do lote "2º lote" do evento "Festa Junina" não estão abertas: só o lote da vez vende, e ele vira quando esgota, vence ou é encerrado',
      );
      expect(orderRepository.create).not.toHaveBeenCalled();
    });

    it('recusa criar pedido se perfil estiver incompleto', async () => {
      usersService.findOne.mockResolvedValue({ id: 'user-1' } as never);

      await expect(
        service.create(mockAuthUser, {
          items: [{ ticketTypeId: 'type-1', quantity: 1 }],
        }),
      ).rejects.toMatchObject({
        response: {
          statusCode: 403,
          error: 'Forbidden',
          code: 'PROFILE_INCOMPLETE',
          missing: ['cpf', 'birthDate'],
        },
      });
      expect(db.transaction).not.toHaveBeenCalled();
    });

    it('lança NotFound e não cria quando o comprador não existe', async () => {
      usersService.findOne.mockRejectedValue(
        new NotFoundException('Usuário não encontrado.'),
      );

      await expect(
        service.create(mockAuthUser, {
          items: [{ ticketTypeId: 'type-1', quantity: 1 }],
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(orderRepository.create).not.toHaveBeenCalled();
    });
  });

  describe('update()', () => {
    it('recusa com 403 quando quem altera não é ADMIN', async () => {
      await expect(
        service.update('order-1', { status: 'cancelado' }, mockAuthUser),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(orderRepository.findByIdForUpdate).not.toHaveBeenCalled();
      expect(orderRepository.update).not.toHaveBeenCalled();
    });

    it('cancela um pedido pendente travando o pedido na transaction', async () => {
      const updated = makeOrder({ status: 'cancelado' });
      orderRepository.findByIdForUpdate.mockResolvedValue(makeOrder());
      orderRepository.update.mockResolvedValue(updated);

      const result = await service.update(
        'order-1',
        { status: 'cancelado' },
        mockAdmin,
      );

      expect(db.transaction).toHaveBeenCalledTimes(1);
      expect(orderRepository.findByIdForUpdate).toHaveBeenCalledWith(
        'order-1',
        tx,
      );
      expect(orderRepository.update).toHaveBeenCalledWith(
        'order-1',
        { status: 'cancelado' },
        tx,
      );
      expect(notificationsService.notifyOrderCancelled).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'order-1', userId: 'user-1' }),
        tx,
      );
      expect(result).toEqual(updated);
    });

    it('recusa marcar pedido pendente como pago (só o checkout paga) com 422', async () => {
      orderRepository.findByIdForUpdate.mockResolvedValue(makeOrder());

      await expect(
        service.update('order-1', { status: 'pago' }, mockAdmin),
      ).rejects.toThrow(
        new UnprocessableEntityException(
          'Pedido só pode ser marcado como pago pelo checkout (POST /payments)',
        ),
      );
      expect(orderRepository.update).not.toHaveBeenCalled();
    });

    it('recusa cancelar pedido pago (ingressos continuariam emitidos) com 422', async () => {
      orderRepository.findByIdForUpdate.mockResolvedValue(
        makeOrder({ status: 'pago' }),
      );

      await expect(
        service.update('order-1', { status: 'cancelado' }, mockAdmin),
      ).rejects.toThrow(
        new UnprocessableEntityException(
          'Pedido pago não pode ser cancelado; registre um estorno',
        ),
      );
      expect(orderRepository.update).not.toHaveBeenCalled();
    });

    it('recusa voltar pedido pago para pendente com 422', async () => {
      orderRepository.findByIdForUpdate.mockResolvedValue(
        makeOrder({ status: 'pago' }),
      );

      await expect(
        service.update('order-1', { status: 'pendente' }, mockAdmin),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(orderRepository.update).not.toHaveBeenCalled();
    });

    it.each([
      ['sem status', {}],
      ['com o mesmo status', { status: 'pago' as const }],
    ])(
      'devolve o pedido sem escrever quando o corpo vem %s',
      async (_label, dto) => {
        const paid = makeOrder({ status: 'pago' });
        orderRepository.findByIdForUpdate.mockResolvedValue(paid);

        await expect(service.update('order-1', dto, mockAdmin)).resolves.toBe(
          paid,
        );
        expect(orderRepository.update).not.toHaveBeenCalled();
      },
    );

    it('lança NotFound e não escreve quando o pedido não existe', async () => {
      orderRepository.findByIdForUpdate.mockResolvedValue(undefined as never);

      await expect(
        service.update('order-1', { status: 'cancelado' }, mockAdmin),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(orderRepository.update).not.toHaveBeenCalled();
    });

    it('recusa alteração de pedido cancelado com 422', async () => {
      orderRepository.findByIdForUpdate.mockResolvedValue(
        makeOrder({ status: 'cancelado' }),
      );

      await expect(
        service.update('order-1', { status: 'pendente' }, mockAdmin),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(orderRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('cancel()', () => {
    it('cancela marcando o status em vez de apagar a linha, com o pedido travado', async () => {
      orderRepository.findByIdForUpdate.mockResolvedValue(makeOrder());
      orderRepository.update.mockResolvedValue(
        makeOrder({ status: 'cancelado' }),
      );

      await service.cancel('order-1', mockAuthUser);

      expect(orderRepository.findByIdForUpdate).toHaveBeenCalledWith(
        'order-1',
        tx,
      );
      expect(orderRepository.update).toHaveBeenCalledWith(
        'order-1',
        { status: 'cancelado' },
        tx,
      );
      expect(notificationsService.notifyOrderCancelled).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'order-1', userId: 'user-1' }),
        tx,
      );
    });

    it('lança NotFound quando o pedido não existe', async () => {
      orderRepository.findByIdForUpdate.mockResolvedValue(undefined as never);

      await expect(
        service.cancel('order-1', mockAuthUser),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(orderRepository.update).not.toHaveBeenCalled();
    });

    it('lança NotFound quando o pedido é de outra pessoa', async () => {
      orderRepository.findByIdForUpdate.mockResolvedValue(
        makeOrder({ userId: 'outra-pessoa' }),
      );

      await expect(
        service.cancel('order-1', mockAuthUser),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(orderRepository.update).not.toHaveBeenCalled();
    });

    it('recusa cancelar pedido já cancelado com 422', async () => {
      orderRepository.findByIdForUpdate.mockResolvedValue(
        makeOrder({ status: 'cancelado' }),
      );

      await expect(
        service.cancel('order-1', mockAuthUser),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(orderRepository.update).not.toHaveBeenCalled();
    });

    it('recusa cancelar pedido pago com 422', async () => {
      orderRepository.findByIdForUpdate.mockResolvedValue(
        makeOrder({ status: 'pago' }),
      );

      await expect(
        service.cancel('order-1', mockAuthUser),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(orderRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('lockPendingForCheckout()', () => {
    it('devolve o pedido pendente do próprio usuário, travado na transaction', async () => {
      const order = makeOrder();
      orderRepository.findByIdForUpdate.mockResolvedValue(order);

      await expect(
        service.lockPendingForCheckout('order-1', mockAuthUser, tx as never),
      ).resolves.toEqual(order);
      expect(orderRepository.findByIdForUpdate).toHaveBeenCalledWith(
        'order-1',
        tx,
      );
    });

    it('responde NotFound para pedido inexistente', async () => {
      orderRepository.findByIdForUpdate.mockResolvedValue(undefined as never);

      await expect(
        service.lockPendingForCheckout('order-1', mockAuthUser, tx as never),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('responde NotFound para pedido de outra pessoa', async () => {
      orderRepository.findByIdForUpdate.mockResolvedValue(
        makeOrder({ userId: 'outro-usuario' }),
      );

      await expect(
        service.lockPendingForCheckout('order-1', mockAuthUser, tx as never),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it.each(['pago', 'cancelado'] as const)(
      'recusa pedido %s com 422',
      async (status) => {
        orderRepository.findByIdForUpdate.mockResolvedValue(
          makeOrder({ status }),
        );

        await expect(
          service.lockPendingForCheckout('order-1', mockAuthUser, tx as never),
        ).rejects.toBeInstanceOf(UnprocessableEntityException);
      },
    );
  });

  describe('cancelIfReservationExpired()', () => {
    const now = new Date('2026-11-07T12:00:00Z');
    const minutesAgo = (minutes: number) =>
      new Date(now.getTime() - minutes * 60 * 1000);

    it('cancela o pedido pendente com a reserva vencida', async () => {
      const order = makeOrder({ createdAt: minutesAgo(16) });

      await expect(
        service.cancelIfReservationExpired(order, tx as never, now),
      ).resolves.toBe(true);
      expect(orderRepository.update).toHaveBeenCalledWith(
        'order-1',
        { status: 'cancelado' },
        tx,
      );
      expect(notificationsService.notifyOrderCancelled).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'order-1', userId: 'user-1' }),
        tx,
      );
    });

    it('não mexe no pedido pendente ainda dentro do prazo', async () => {
      const order = makeOrder({ createdAt: minutesAgo(5) });

      await expect(
        service.cancelIfReservationExpired(order, tx as never, now),
      ).resolves.toBe(false);
      expect(orderRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('lockById()', () => {
    it('trava e devolve o pedido quando existe', async () => {
      const order = makeOrder();
      orderRepository.findByIdForUpdate.mockResolvedValue(order);

      await expect(service.lockById('order-1', tx as never)).resolves.toBe(
        order,
      );
      expect(orderRepository.findByIdForUpdate).toHaveBeenCalledWith(
        'order-1',
        tx,
      );
    });

    it('lança NotFound quando o pedido não existe', async () => {
      orderRepository.findByIdForUpdate.mockResolvedValue(undefined);

      await expect(
        service.lockById('order-1', tx as never),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('markAsPaid()', () => {
    it('muda o status para pago dentro da transaction recebida', async () => {
      const paid = makeOrder({ status: 'pago' });
      orderRepository.update.mockResolvedValue(paid);

      await expect(service.markAsPaid('order-1', tx as never)).resolves.toBe(
        paid,
      );
      expect(orderRepository.update).toHaveBeenCalledWith(
        'order-1',
        { status: 'pago' },
        tx,
      );
    });
  });

  describe('markAsCancelled()', () => {
    it('muda o status para cancelado dentro da transaction recebida', async () => {
      const cancelled = makeOrder({ status: 'cancelado' });
      orderRepository.update.mockResolvedValue(cancelled);

      await expect(
        service.markAsCancelled('order-1', tx as never),
      ).resolves.toBe(cancelled);
      expect(orderRepository.update).toHaveBeenCalledWith(
        'order-1',
        { status: 'cancelado' },
        tx,
      );
    });
  });
});
