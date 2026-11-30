import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  check,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { organizations } from './organization.schema';
import { ticketBatches, ticketTypes } from './ticket-type.schema';
import { venues } from './venue.schema';

export const eventStatus = pgEnum('event_status', [
  'draft',
  'published',
  'finished',
  'cancelled',
]);

export type EventStatus = (typeof eventStatus.enumValues)[number];

export const eventAgeRating = pgEnum('event_age_rating', [
  'L',
  '10',
  '12',
  '14',
  '16',
  '18',
]);

export type EventAgeRating = (typeof eventAgeRating.enumValues)[number];

// `dated`: cada lote abre e fecha pelas datas; `manual`: o organizador encerra
// o lote quando quiser. Nos dois modos o lote também vira quando esgota.
export const ticketBatchMode = pgEnum('ticket_batch_mode', ['dated', 'manual']);

export type TicketBatchMode = (typeof ticketBatchMode.enumValues)[number];

export const EVENT_CATEGORIES = [
  'festas',
  'shows',
  'palestras',
  'esportes',
  'academicos',
  'outros',
] as const;

export type EventCategory = (typeof EVENT_CATEGORIES)[number];

/** Limite do público esperado aceito na API (cabe com folga em `integer`). */
export const MAX_EXPECTED_AUDIENCE = 10_000_000;

export const events = pgTable(
  'events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 255 }).notNull(),
    description: text('description'),
    ageRating: eventAgeRating('age_rating'),
    organizerId: uuid('organizer_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict' }),
    venueId: uuid('venue_id')
      .notNull()
      .references(() => venues.id, { onDelete: 'restrict' }),
    startDate: timestamp('start_date', { withTimezone: true }).notNull(),
    endDate: timestamp('end_date', { withTimezone: true }).notNull(),
    salesStartDate: timestamp('sales_start_date', { withTimezone: true }),
    status: eventStatus('status').notNull().default('draft'),
    category: varchar('category', { length: 100 }),
    edition: varchar('edition', { length: 100 }),
    photoUrl: varchar('photo_url', { length: 2048 }),
    featured: boolean('featured').notNull().default(false),
    // Público esperado usado no planejamento financeiro (break-even, GOL-297).
    expectedAudience: integer('expected_audience'),
    batchMode: ticketBatchMode('batch_mode').notNull().default('dated'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('events_end_after_start', sql`${table.endDate} > ${table.startDate}`),
    check(
      'events_sales_start_before_event',
      sql`${table.salesStartDate} <= ${table.startDate}`,
    ),
    check(
      'events_expected_audience_positive',
      sql`${table.expectedAudience} > 0`,
    ),
  ],
);

export const eventsRelations = relations(events, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [events.organizerId],
    references: [organizations.id],
  }),
  venue: one(venues, {
    fields: [events.venueId],
    references: [venues.id],
  }),
  ticketTypes: many(ticketTypes),
  ticketBatches: many(ticketBatches),
}));
