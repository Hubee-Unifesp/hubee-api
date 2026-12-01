import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { PGlite } from '@electric-sql/pglite';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { pushSchema } from 'drizzle-kit/api';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import request from 'supertest';
import { DRIZZLE } from '../database/database.constants';
import * as schema from '../database/schema';
import { EventRepository } from '../event/event.repository';
import { EventService } from '../event/event.service';
import { NotificationsRepository } from '../notifications/notifications.repository';
import { NotificationsService } from '../notifications/notifications.service';
import { OrganizationService } from '../organization/organization.service';
import { StorageService } from '../storage/storage.service';
import { VenueService } from '../venue/venue.service';
import { TicketBatchController } from './ticket-batch.controller';
import { TicketTypeController } from './ticket-type.controller';
import { TicketTypeRepository } from './ticket-type.repository';
import { TicketTypeService } from './ticket-type.service';
import { insertTicketTypes } from './ticket-batch.testing';

/**
 * Lotes de ingressos geridos por organizadores (GOL-206), com guard, service e
 * repository reais sobre Postgres em memória (PGlite).
 */
describe('Lotes de ingressos por organizadores (banco em memória)', () => {
  let app: INestApplication;
  let pglite: PGlite;
  const tokens: Record<string, string> = {};
  let orgA: string;
  let orgB: string;
  let eventOfA: string;
  let batchEvent: string;
  let database: ReturnType<typeof drizzle<typeof schema>>;
  let eventOfB: string;
  let lotOfB: string;
  let cancelledEventOfA: string;
  let lotOfCancelled: string;

  const http = () => request(app.getHttpServer());
  const as = (name: string) => ({ Authorization: `Bearer ${tokens[name]}` });
  const newLot = (batch = '1º Lote') => ({
    batch,
    price: 50,
    quantity: 100,
  });

  beforeAll(async () => {
    pglite = new PGlite();
    const db = drizzle(pglite, { schema });
    database = db;
    const { apply } = await pushSchema(schema as never, db as never);
    await apply();

    const module = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      controllers: [TicketTypeController, TicketBatchController],
      providers: [
        TicketTypeService,
        TicketTypeRepository,
        EventService,
        EventRepository,
        NotificationsRepository,
        NotificationsService,
        { provide: DRIZZLE, useValue: db },
        {
          provide: OrganizationService,
          useValue: { findOne: async () => ({}) },
        },
        { provide: VenueService, useValue: { findOne: async () => ({}) } },
        {
          provide: StorageService,
          useValue: { upload: async () => '', delete: async () => undefined },
        },
      ],
    }).compile();

    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    [{ id: orgA }, { id: orgB }] = await db
      .insert(schema.organizations)
      .values([{ name: 'Atlética' }, { name: 'Bateria' }])
      .returning();
    const [address] = await db
      .insert(schema.addresses)
      .values({
        zipCode: '01000-000',
        street: 'Rua de Teste',
        number: '10',
        neighborhood: 'Centro',
        city: 'São Paulo',
        state: 'SP',
      })
      .returning();
    const [{ id: venueId }] = await db
      .insert(schema.venues)
      .values({ addressId: address.id, name: 'Ginásio', maxCapacity: 500 })
      .returning();

    [{ id: eventOfA }, { id: eventOfB }, { id: cancelledEventOfA }] = await db
      .insert(schema.events)
      .values([
        {
          name: 'Festa da Atlética',
          organizerId: orgA,
          venueId,
          startDate: new Date('2026-12-10T20:00:00Z'),
          endDate: new Date('2026-12-11T02:00:00Z'),
          status: 'published',
        },
        {
          name: 'Festa da Bateria',
          organizerId: orgB,
          venueId,
          startDate: new Date('2026-12-12T20:00:00Z'),
          endDate: new Date('2026-12-13T02:00:00Z'),
          status: 'published',
        },
        {
          name: 'Festa Cancelada',
          organizerId: orgA,
          venueId,
          startDate: new Date('2026-12-14T20:00:00Z'),
          endDate: new Date('2026-12-15T02:00:00Z'),
          status: 'cancelled',
        },
      ])
      .returning();

    [{ id: batchEvent }] = await db
      .insert(schema.events)
      .values({
        name: 'Calourada com lotes',
        organizerId: orgA,
        venueId,
        startDate: new Date('2027-12-10T20:00:00Z'),
        endDate: new Date('2027-12-11T02:00:00Z'),
        status: 'published',
      })
      .returning();

    [{ id: lotOfCancelled }] = await insertTicketTypes(db, {
      eventId: cancelledEventOfA,
      batch: 'Lote C',
      price: 20,
    });

    [{ id: lotOfB }] = await insertTicketTypes(db, {
      eventId: eventOfB,
      batch: 'Lote B',
      price: '40.00',
      quantity: 80,
    });

    const names = ['organizer', 'orgAdmin', 'readOnly', 'buyer', 'admin'];
    const users = await db
      .insert(schema.users)
      .values(
        names.map((name) => ({
          fullName: name,
          email: `${name}@example.com`,
          password: 'hash',
          role: name === 'admin' ? 'ADMIN' : 'USER',
        })),
      )
      .returning();

    await db.insert(schema.organizationUsers).values([
      {
        orgId: orgA,
        userId: users[0].id,
        role: 'member',
        permission: 'full',
        inviteStatus: 'accepted',
      },
      {
        orgId: orgA,
        userId: users[1].id,
        role: 'admin',
        permission: 'full',
        inviteStatus: 'accepted',
      },
      {
        orgId: orgA,
        userId: users[2].id,
        role: 'member',
        permission: 'read_only',
        inviteStatus: 'accepted',
      },
    ]);

    const jwt = module.get(JwtService);
    for (const user of users)
      tokens[user.fullName] = await jwt.signAsync({
        sub: user.id,
        email: user.email,
        role: user.role,
      });
  });

  afterAll(async () => {
    await app?.close();
    await pglite?.close();
  });

  it.each(['organizer', 'orgAdmin'])(
    'membro (%s) com nível write/manage cria, edita e remove lote do evento da sua organização',
    async (userName) => {
      const created = await http()
        .post(`/events/${eventOfA}/ticket-types`)
        .set(as(userName))
        .send(newLot(`Lote ${userName}`))
        .expect(201);
      expect(created.body).toMatchObject({
        eventId: eventOfA,
        batch: `Lote ${userName}`,
        price: 50,
        quantity: 100,
      });

      const updated = await http()
        .patch(`/events/${eventOfA}/ticket-types/${created.body.id}`)
        .set(as(userName))
        .send({ price: 75, quantity: 120 })
        .expect(200);
      expect(updated.body).toMatchObject({ price: 75, quantity: 120 });

      await http()
        .delete(`/events/${eventOfA}/ticket-types/${created.body.id}`)
        .set(as(userName))
        .expect(204);
    },
  );

  it('membro read_only recebe 403 ao criar, editar ou remover lote', async () => {
    const { body: lot } = await http()
      .post(`/events/${eventOfA}/ticket-types`)
      .set(as('organizer'))
      .send(newLot('Lote Protegido'))
      .expect(201);

    await http()
      .post(`/events/${eventOfA}/ticket-types`)
      .set(as('readOnly'))
      .send(newLot())
      .expect(403);
    await http()
      .patch(`/events/${eventOfA}/ticket-types/${lot.id}`)
      .set(as('readOnly'))
      .send({ price: 90 })
      .expect(403);
    await http()
      .delete(`/events/${eventOfA}/ticket-types/${lot.id}`)
      .set(as('readOnly'))
      .expect(403);
  });

  it.each(['buyer', 'organizer'])(
    'usuário sem vínculo com a organização dona do evento (%s) recebe 404',
    async (userName) => {
      await http()
        .post(`/events/${eventOfB}/ticket-types`)
        .set(as(userName))
        .send(newLot())
        .expect(404);
      await http()
        .patch(`/events/${eventOfB}/ticket-types/${lotOfB}`)
        .set(as(userName))
        .send({ price: 60 })
        .expect(404);
      await http()
        .delete(`/events/${eventOfB}/ticket-types/${lotOfB}`)
        .set(as(userName))
        .expect(404);
    },
  );

  it('ADMIN global gerencia lotes de qualquer organização', async () => {
    const created = await http()
      .post(`/events/${eventOfB}/ticket-types`)
      .set(as('admin'))
      .send(newLot('Lote Admin'))
      .expect(201);

    await http()
      .patch(`/events/${eventOfB}/ticket-types/${created.body.id}`)
      .set(as('admin'))
      .send({ price: 80 })
      .expect(200);
    await http()
      .delete(`/events/${eventOfB}/ticket-types/${created.body.id}`)
      .set(as('admin'))
      .expect(204);
  });

  it('recusa com 422 criar, editar ou remover lote de evento cancelado', async () => {
    await http()
      .post(`/events/${cancelledEventOfA}/ticket-types`)
      .set(as('organizer'))
      .send(newLot())
      .expect(422);
    await http()
      .patch(`/events/${cancelledEventOfA}/ticket-types/${lotOfCancelled}`)
      .set(as('organizer'))
      .send({ price: 90 })
      .expect(422);
    await http()
      .delete(`/events/${cancelledEventOfA}/ticket-types/${lotOfCancelled}`)
      .set(as('organizer'))
      .expect(422);
  });

  it('grava modalidade e janela de vendas do lote e apaga a janela com null', async () => {
    const created = await http()
      .post(`/events/${eventOfA}/ticket-types`)
      .set(as('organizer'))
      .send({
        ...newLot('Meia'),
        modality: 'meia',
        salesStartDate: '2026-11-01T12:00:00.000Z',
        salesEndDate: '2026-12-01T12:00:00.000Z',
      })
      .expect(201);
    expect(created.body).toMatchObject({
      modality: 'meia',
      salesStartDate: '2026-11-01T12:00:00.000Z',
      salesEndDate: '2026-12-01T12:00:00.000Z',
    });

    const cleared = await http()
      .patch(`/events/${eventOfA}/ticket-types/${created.body.id}`)
      .set(as('organizer'))
      .send({ salesStartDate: null, salesEndDate: null })
      .expect(200);
    expect(cleared.body).toMatchObject({
      modality: 'meia',
      salesStartDate: null,
      salesEndDate: null,
    });

    await http()
      .post(`/events/${eventOfA}/ticket-types`)
      .set(as('organizer'))
      .send({ ...newLot(), modality: 'vip-plus' })
      .expect(400);
  });

  it('grava, devolve e apaga a descrição do lote', async () => {
    const created = await http()
      .post(`/events/${eventOfA}/ticket-types`)
      .set(as('organizer'))
      .send({
        ...newLot('VIP'),
        modality: 'vip',
        description: '  Área exclusiva e entrada sem fila.  ',
      })
      .expect(201);
    expect(created.body.description).toBe('Área exclusiva e entrada sem fila.');

    const listed = await http()
      .get(`/events/${eventOfA}/ticket-types`)
      .expect(200);
    expect(
      listed.body.find((lot: { id: string }) => lot.id === created.body.id),
    ).toMatchObject({ description: 'Área exclusiva e entrada sem fila.' });

    const cleared = await http()
      .patch(`/events/${eventOfA}/ticket-types/${created.body.id}`)
      .set(as('organizer'))
      .send({ description: '   ' })
      .expect(200);
    expect(cleared.body.description).toBeNull();

    await http()
      .post(`/events/${eventOfA}/ticket-types`)
      .set(as('organizer'))
      .send({ ...newLot(), description: 'a'.repeat(501) })
      .expect(400);
  });

  it.each(['batch', 'price', 'quantity', 'modality'])(
    'PATCH com %s null responde 400',
    async (field) => {
      const created = await http()
        .post(`/events/${eventOfA}/ticket-types`)
        .set(as('organizer'))
        .send(newLot(`Lote PATCH ${field}`))
        .expect(201);

      await http()
        .patch(`/events/${eventOfA}/ticket-types/${created.body.id}`)
        .set(as('organizer'))
        .send({ [field]: null })
        .expect(400);
    },
  );

  describe('lotes em sequência com categorias', () => {
    const batchesOf = async () =>
      (await http().get(`/events/${batchEvent}/batches`).expect(200)).body;

    it('só o lote da vez vende; encerrar passa para o próximo e não tem volta', async () => {
      const primeiro = await http()
        .post(`/events/${batchEvent}/batches`)
        .set(as('organizer'))
        .send({ name: '1º Lote' })
        .expect(201);
      const segundo = await http()
        .post(`/events/${batchEvent}/batches`)
        .set(as('organizer'))
        .send({ name: '2º Lote' })
        .expect(201);
      expect([primeiro.body.position, segundo.body.position]).toEqual([1, 2]);

      for (const [batchId, modality, price] of [
        [primeiro.body.id, 'inteira', 80],
        [primeiro.body.id, 'meia', 40],
        [primeiro.body.id, 'cortesia', 0],
        [segundo.body.id, 'inteira', 100],
      ] as const) {
        const created = await http()
          .post(`/events/${batchEvent}/ticket-types`)
          .set(as('organizer'))
          .send({ batchId, modality, price, quantity: 50, description: null })
          .expect(201);
        expect(created.body.batchId).toBe(batchId);
        expect(created.body.price).toBe(price);
      }

      await http()
        .post(`/events/${batchEvent}/ticket-types`)
        .set(as('organizer'))
        .send({
          batchId: primeiro.body.id,
          modality: 'meia',
          price: 45,
          quantity: 5,
        })
        .expect(409);

      let lista = await batchesOf();
      expect(lista.mode).toBe('dated');
      expect(
        lista.batches.map((batch: { state: string }) => batch.state),
      ).toEqual(['on_sale', 'waiting']);
      expect(
        lista.batches[0].categories.map(
          (category: { batch: string; onSale: boolean }) => [
            category.batch,
            category.onSale,
          ],
        ),
      ).toEqual([
        ['1º Lote - Inteira', true],
        ['1º Lote - Meia', true],
        ['1º Lote - Cortesia', true],
      ]);

      await database
        .update(schema.events)
        .set({ batchMode: 'manual' })
        .where(eq(schema.events.id, batchEvent));

      const fechado = await http()
        .post(`/events/${batchEvent}/batches/${primeiro.body.id}/close`)
        .set(as('organizer'))
        .expect(200);
      expect(fechado.body.state).toBe('closed');

      lista = await batchesOf();
      expect(lista.mode).toBe('manual');
      expect(
        lista.batches.map((batch: { state: string }) => batch.state),
      ).toEqual(['closed', 'on_sale']);

      await http()
        .post(`/events/${batchEvent}/batches/${primeiro.body.id}/close`)
        .set(as('organizer'))
        .expect(422);
      await http()
        .patch(`/events/${batchEvent}/batches/${primeiro.body.id}`)
        .set(as('organizer'))
        .send({ salesEndDate: '2027-12-01T00:00:00.000Z' })
        .expect(422);
    });

    it('renomear o lote atualiza o rótulo das categorias e excluir remove tudo', async () => {
      const lote = await http()
        .post(`/events/${batchEvent}/batches`)
        .set(as('organizer'))
        .send({ name: 'Lote extra' })
        .expect(201);
      await http()
        .post(`/events/${batchEvent}/ticket-types`)
        .set(as('organizer'))
        .send({
          batchId: lote.body.id,
          modality: 'vip',
          price: 200,
          quantity: 10,
        })
        .expect(201);

      const renomeado = await http()
        .patch(`/events/${batchEvent}/batches/${lote.body.id}`)
        .set(as('organizer'))
        .send({ name: 'Lote final' })
        .expect(200);
      expect(renomeado.body.categories[0].batch).toBe('Lote final - VIP');

      await http()
        .post(`/events/${batchEvent}/batches`)
        .set(as('organizer'))
        .send({ name: 'Lote final' })
        .expect(409);

      await http()
        .delete(`/events/${batchEvent}/batches/${lote.body.id}`)
        .set(as('organizer'))
        .expect(204);
      const lista = await batchesOf();
      expect(
        lista.batches.some(
          (batch: { id: string }) => batch.id === lote.body.id,
        ),
      ).toBe(false);
    });

    it('membro read_only não cria nem encerra lote', async () => {
      await http()
        .post(`/events/${batchEvent}/batches`)
        .set(as('readOnly'))
        .send({ name: 'Proibido' })
        .expect(403);
    });
  });
});
