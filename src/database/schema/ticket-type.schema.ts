import { relations, sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { events } from './event.schema';

export const ticketTypeModality = pgEnum('ticket_type_modality', [
  'inteira',
  'meia',
  'estudante',
  'vip',
  'cortesia',
]);

export type TicketTypeModality = (typeof ticketTypeModality.enumValues)[number];

export const ticketBatches = pgTable(
  'ticket_batches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    // Ordem de venda: o lote de menor posição ainda aberto é o da vez.
    position: integer('position').notNull(),
    salesStartDate: timestamp('sales_start_date', { withTimezone: true }),
    salesEndDate: timestamp('sales_end_date', { withTimezone: true }),
    // Encerramento manual: definitivo, o lote não volta a vender.
    closedAt: timestamp('closed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index('ticket_batches_event_id_idx').on(table.eventId)],
);

export const ticketTypes = pgTable(
  'ticket_types',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // `cascade`: um tipo de ingresso só existe dentro do evento que o define.
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    // Lote a que a categoria pertence; `batch` guarda o rótulo exibido.
    batchId: uuid('batch_id')
      .notNull()
      .references(() => ticketBatches.id, { onDelete: 'cascade' }),
    batch: varchar('batch', { length: 100 }).notNull(),
    // `numeric` em vez de float: valor monetário não tolera o erro de
    // arredondamento binário (0.1 + 0.2 !== 0.3).
    price: numeric('price', {
      precision: 12,
      scale: 2,
      mode: 'number',
    }).notNull(),
    quantity: integer('quantity').notNull().default(0),
    modality: ticketTypeModality('modality').notNull().default('inteira'),
    description: varchar('description', { length: 500 }),
    // Janela de vendas do lote; `null` deixa o lote seguir a janela do evento.
    salesStartDate: timestamp('sales_start_date', { withTimezone: true }),
    salesEndDate: timestamp('sales_end_date', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('ticket_types_event_id_idx').on(table.eventId),
    check('ticket_types_price_non_negative', sql`${table.price} >= 0`),
  ],
);

export const ticketTypesRelations = relations(ticketTypes, ({ one }) => ({
  event: one(events, {
    fields: [ticketTypes.eventId],
    references: [events.id],
  }),
  ticketBatch: one(ticketBatches, {
    fields: [ticketTypes.batchId],
    references: [ticketBatches.id],
  }),
}));

export const ticketBatchesRelations = relations(
  ticketBatches,
  ({ one, many }) => ({
    event: one(events, {
      fields: [ticketBatches.eventId],
      references: [events.id],
    }),
    ticketTypes: many(ticketTypes),
  }),
);
