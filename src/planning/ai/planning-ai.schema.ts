import { expenseGroup } from '../../database/schema';
import { INTERVIEW_TOPICS } from './dto/planning-interview.dto';
import { SCHEDULE_SUGGESTION_KINDS } from './dto/planning-schedule.dto';
import {
  REVIEW_ACTION_TYPES,
  REVIEW_SEVERITIES,
} from './dto/planning-review.dto';

type JsonSchema = Record<string, unknown>;

const interviewItemSchema: JsonSchema = {
  type: 'object',
  properties: {
    description: { type: 'string' },
    group: { type: 'string', enum: expenseGroup.enumValues },
    category: { type: 'string' },
    quantity: { type: 'number' },
    unitPrice: { anyOf: [{ type: 'number' }, { type: 'null' }] },
    notes: { type: 'string' },
    topic: { type: 'string', enum: INTERVIEW_TOPICS },
  },
  required: [
    'description',
    'group',
    'category',
    'quantity',
    'unitPrice',
    'notes',
    'topic',
  ],
  additionalProperties: false,
};

export const PLANNING_INTERVIEW_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    items: {
      anyOf: [{ type: 'array', items: interviewItemSchema }, { type: 'null' }],
    },
    reply: { type: 'string' },
  },
  required: ['items', 'reply'],
  additionalProperties: false,
};

const reviewActionSchema: JsonSchema = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: REVIEW_ACTION_TYPES },
    expenseId: { type: 'string' },
  },
  required: ['type', 'expenseId'],
  additionalProperties: false,
};

const reviewInsightSchema: JsonSchema = {
  type: 'object',
  properties: {
    severity: { type: 'string', enum: REVIEW_SEVERITIES },
    title: { type: 'string' },
    detail: { type: 'string' },
    action: { anyOf: [reviewActionSchema, { type: 'null' }] },
  },
  required: ['severity', 'title', 'detail', 'action'],
  additionalProperties: false,
};

export const PLANNING_REVIEW_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    insights: { type: 'array', items: reviewInsightSchema },
  },
  required: ['insights'],
  additionalProperties: false,
};

const scheduleSuggestionSchema: JsonSchema = {
  type: 'object',
  properties: {
    date: { type: 'string' },
    kind: { type: 'string', enum: SCHEDULE_SUGGESTION_KINDS },
    title: { type: 'string' },
    detail: { type: 'string' },
    expenseId: { type: 'string' },
    amount: { anyOf: [{ type: 'number' }, { type: 'null' }] },
  },
  required: ['date', 'kind', 'title', 'detail', 'expenseId', 'amount'],
  additionalProperties: false,
};

export const PLANNING_SCHEDULE_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    suggestions: { type: 'array', items: scheduleSuggestionSchema },
  },
  required: ['suggestions'],
  additionalProperties: false,
};
