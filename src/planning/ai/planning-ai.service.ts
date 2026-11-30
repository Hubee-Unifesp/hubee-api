import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AiService } from '../../ai/ai.service';
import { toResponse } from '../../common/serialization/to-response';
import { expenseGroup, type ExpenseGroup } from '../../database/schema';
import { MAX_EXPENSE_AMOUNT } from '../../expenses/dto/create-expense.dto';
import { PlanningRepository } from '../planning.repository';
import {
  INTERVIEW_MAX_ITEMS,
  INTERVIEW_REPLY_MAX_LENGTH,
  INTERVIEW_TOPICS,
  PlanningInterviewTurnResponseDto,
  type InterviewDraftDto,
  type InterviewItemDto,
  type InterviewTopic,
  type PlanningInterviewTurnDto,
} from './dto/planning-interview.dto';
import {
  buildPlanningInterviewPrompt,
  eventCategories,
  normalizeText,
  PLANNING_INTERVIEW_SYSTEM_PROMPT,
} from './planning-ai.prompt';
import {
  PLANNING_INTERVIEW_SCHEMA,
  PLANNING_REVIEW_SCHEMA,
  PLANNING_SCHEDULE_SCHEMA,
} from './planning-ai.schema';
import {
  PlanningScheduleResponseDto,
  SCHEDULE_SUGGESTION_KINDS,
  type ScheduleSuggestionDto,
  type ScheduleSuggestionKind,
} from './dto/planning-schedule.dto';
import {
  buildPlanningSchedulePrompt,
  PLANNING_SCHEDULE_MAX_SUGGESTIONS,
  PLANNING_SCHEDULE_SYSTEM_PROMPT,
} from './planning-schedule.prompt';
import {
  emptyInterviewDraft,
  findRegisteredMatch,
  nextInterviewQuestion,
  questionText,
} from './planning-interview.topics';
import {
  PlanningReviewResponseDto,
  REVIEW_ACTION_TYPES,
  REVIEW_SEVERITIES,
  type ReviewActionType,
  type ReviewInsightDto,
  type ReviewSeverity,
} from './dto/planning-review.dto';
import {
  calculatePlanningReviewFacts,
  type PlanningReviewFacts,
} from './planning-review-facts';
import {
  buildPlanningReviewPrompt,
  formatPeople,
  PLANNING_REVIEW_MAX_INSIGHTS,
  PLANNING_REVIEW_SYSTEM_PROMPT,
} from './planning-review.prompt';

const INVALID_REVIEW_MESSAGE =
  'Não foi possível analisar o planejamento com IA. Tente novamente em instantes.';

const INVALID_INTERVIEW_MESSAGE =
  'Não foi possível entender a resposta com IA. Tente novamente em instantes.';

const OPENING_QUESTION =
  'Conte como vai ser o evento e o que você já sabe que vai gastar.';

type PlainObject = Record<string, unknown>;

function isPlainObject(value: unknown): value is PlainObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = Array.from(value.trim()).slice(0, maxLength).join('').trim();
  return trimmed === '' ? null : trimmed;
}

function money(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface InterviewPatch {
  items: InterviewItemDto[] | null;
  reply: string | null;
  alreadyRegistered: string[];
}

/**
 * Valida a saída da IA na entrevista: descarta itens com grupo ou tema
 * desconhecido, descrição ou categoria vazia, quantidade não positiva, valor
 * negativo ou total acima do limite, e itens repetidos. Item que corresponde a
 * uma despesa já cadastrada, mesmo com outro nome ("Som" e "Som e luz"), sai da
 * lista e volta em `alreadyRegistered` para a resposta avisar o organizador.
 * Valor ausente fica null: o item entra no orçamento a cotar.
 */
export function sanitizeInterviewPatch(
  raw: unknown,
  existing: { description: string; category: string }[],
  fallbackTopic: InterviewTopic,
): { patch: InterviewPatch; dropped: number } {
  if (!isPlainObject(raw)) {
    throw new ServiceUnavailableException(INVALID_INTERVIEW_MESSAGE);
  }
  const reply = text(raw.reply, INTERVIEW_REPLY_MAX_LENGTH);
  if (raw.items === null || raw.items === undefined) {
    return { patch: { items: null, reply, alreadyRegistered: [] }, dropped: 0 };
  }
  if (!Array.isArray(raw.items)) {
    throw new ServiceUnavailableException(INVALID_INTERVIEW_MESSAGE);
  }

  const categoryByKey = new Map(
    eventCategories(existing).map((category) => [
      normalizeText(category),
      category,
    ]),
  );
  const seen = new Set<string>();
  const alreadyRegistered = new Set<string>();
  const items: InterviewItemDto[] = [];
  let dropped = 0;

  for (const entry of raw.items) {
    const item = isPlainObject(entry)
      ? toInterviewItem(entry, fallbackTopic)
      : null;
    const key = item ? normalizeText(item.description) : '';
    if (!item || !key || seen.has(key) || items.length >= INTERVIEW_MAX_ITEMS) {
      dropped += 1;
      continue;
    }
    const registered = findRegisteredMatch(item.description, existing);
    if (registered) {
      alreadyRegistered.add(registered.description);
      dropped += 1;
      continue;
    }
    seen.add(key);
    item.category =
      categoryByKey.get(normalizeText(item.category)) ?? item.category;
    items.push(item);
  }

  return {
    patch: { items, reply, alreadyRegistered: [...alreadyRegistered] },
    dropped,
  };
}

export function registeredNotice(
  descriptions: readonly string[],
): string | null {
  if (descriptions.length === 0) return null;
  const list =
    descriptions.length === 1
      ? descriptions[0]
      : `${descriptions.slice(0, -1).join(', ')} e ${descriptions.at(-1)}`;
  return descriptions.length === 1
    ? `${list} já está no orçamento, então não anotei de novo.`
    : `${list} já estão no orçamento, então não anotei de novo.`;
}

function toInterviewItem(
  item: PlainObject,
  fallbackTopic: InterviewTopic,
): InterviewItemDto | null {
  const description = text(item.description, 500);
  const category = text(item.category, 100);
  const group = expenseGroup.enumValues.includes(item.group as ExpenseGroup)
    ? (item.group as ExpenseGroup)
    : null;
  const quantity = money(item.quantity);
  const unitPrice = item.unitPrice === null ? null : money(item.unitPrice);
  const topic = INTERVIEW_TOPICS.includes(item.topic as InterviewTopic)
    ? (item.topic as InterviewTopic)
    : fallbackTopic;

  if (!description || !category || !group) return null;
  if (quantity === null || quantity <= 0) return null;
  if (item.unitPrice !== null && (unitPrice === null || unitPrice < 0)) {
    return null;
  }
  if (unitPrice !== null && quantity * unitPrice > MAX_EXPENSE_AMOUNT) {
    return null;
  }

  return {
    description,
    group,
    category,
    quantity,
    unitPrice,
    notes: text(item.notes, 1000),
    topic,
  };
}

function cloneInterviewDraft(draft: InterviewDraftDto): InterviewDraftDto {
  return {
    items: draft.items.map((item) => ({ ...item })),
    answered: [...draft.answered],
  };
}

const INVALID_SCHEDULE_MESSAGE =
  'Não foi possível sugerir datas com IA. Tente novamente em instantes.';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function localDay(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function isRealDay(value: string): boolean {
  if (!DATE_ONLY.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export interface ScheduleExpenseLimit {
  id: string;
  remaining: number;
  paid: boolean;
}

/**
 * Valida a saída da IA no calendário: a data precisa ser um dia real entre hoje
 * e o início do evento; a despesa precisa ser do evento; pagamento não vale
 * para despesa paga e não passa do valor que ainda não tem parcela. Descarta
 * repetições de data, tipo e despesa e limita a quantidade.
 */
export function sanitizeScheduleSuggestions(
  raw: unknown,
  limits: ScheduleExpenseLimit[],
  range: { from: string; to: string },
): ScheduleSuggestionDto[] {
  const items = isPlainObject(raw) ? raw.suggestions : undefined;
  if (!Array.isArray(items)) {
    throw new ServiceUnavailableException(INVALID_SCHEDULE_MESSAGE);
  }
  const byId = new Map(limits.map((limit) => [limit.id, limit]));
  const seen = new Set<string>();
  const suggestions: ScheduleSuggestionDto[] = [];

  for (const item of items) {
    if (!isPlainObject(item)) continue;
    const date = typeof item.date === 'string' ? item.date.trim() : '';
    const kind = SCHEDULE_SUGGESTION_KINDS.includes(
      item.kind as ScheduleSuggestionKind,
    )
      ? (item.kind as ScheduleSuggestionKind)
      : null;
    const title = text(item.title, 120);
    const detail = text(item.detail, 400) ?? '';
    const rawId =
      typeof item.expenseId === 'string' ? item.expenseId.trim() : '';
    const expense = rawId ? byId.get(rawId) : undefined;

    if (!kind || !title || !isRealDay(date)) continue;
    if (date < range.from || date > range.to) continue;
    if (rawId && !expense) continue;

    let amount: number | null = null;
    if (kind === 'pay') {
      if (!expense || expense.paid || expense.remaining <= 0) continue;
      const value = money(item.amount);
      amount =
        value !== null && value > 0
          ? Math.min(value, expense.remaining)
          : expense.remaining;
    }

    const key = `${date}:${kind}:${expense?.id ?? title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    suggestions.push({
      date,
      kind,
      title,
      detail,
      expenseId: expense?.id ?? null,
      amount,
    });
    if (suggestions.length >= PLANNING_SCHEDULE_MAX_SUGGESTIONS) break;
  }

  return suggestions.sort((a, b) => a.date.localeCompare(b.date));
}

const SEVERITY_ORDER: Record<ReviewSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

function toInsight(
  item: PlainObject,
  expenseIds: ReadonlySet<string>,
): ReviewInsightDto | null {
  const severity = REVIEW_SEVERITIES.includes(item.severity as ReviewSeverity)
    ? (item.severity as ReviewSeverity)
    : null;
  const title = text(item.title, 120);
  const detail = text(item.detail, 600);
  if (!severity || !title || !detail) return null;
  return { severity, title, detail, action: toAction(item.action, expenseIds) };
}

function toAction(
  raw: unknown,
  expenseIds: ReadonlySet<string>,
): ReviewInsightDto['action'] {
  if (!isPlainObject(raw)) return null;
  const type = REVIEW_ACTION_TYPES.includes(raw.type as ReviewActionType)
    ? (raw.type as ReviewActionType)
    : null;
  if (!type) return null;
  const candidate =
    typeof raw.expenseId === 'string' ? raw.expenseId.trim() : '';
  const expenseId = expenseIds.has(candidate) ? candidate : null;
  if (type === 'edit_expense' && !expenseId) return null;
  return { type, expenseId: type === 'edit_expense' ? expenseId : null };
}

/** Alerta garantido pelo código quando o break-even passa do público esperado. */
export function breakEvenInsight(
  facts: PlanningReviewFacts,
): ReviewInsightDto | null {
  const { breakEven } = facts.result;
  if (
    !facts.breakEvenAboveExpectedAudience ||
    breakEven === null ||
    facts.expectedAudience === null
  ) {
    return null;
  }
  return {
    severity: 'critical',
    title: 'Ponto de equilíbrio acima do público esperado',
    detail: `O evento precisa de ${formatPeople(breakEven)} pagantes para cobrir as despesas, e o público esperado é de ${formatPeople(facts.expectedAudience)}. Revise os lotes, os preços ou as despesas.`,
    action: { type: 'edit_lots', expenseId: null },
  };
}

/**
 * Valida a saída da IA na análise: descarta alertas sem severidade, título ou
 * detalhe, ações de tipo desconhecido e `expenseId` que não é do evento.
 * Ordena por severidade, garante o alerta crítico de break-even e limita a 6.
 */
export function sanitizePlanningReview(
  raw: unknown,
  facts: PlanningReviewFacts,
  expenseIds: ReadonlySet<string>,
): ReviewInsightDto[] {
  const items = isPlainObject(raw) ? raw.insights : undefined;
  if (!Array.isArray(items)) {
    throw new ServiceUnavailableException(INVALID_REVIEW_MESSAGE);
  }

  const insights = items
    .map((item) => (isPlainObject(item) ? toInsight(item, expenseIds) : null))
    .filter((item): item is ReviewInsightDto => item !== null)
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const guaranteed = breakEvenInsight(facts);
  if (guaranteed && !insights.some((item) => item.severity === 'critical')) {
    insights.unshift(guaranteed);
  }

  return insights.slice(0, PLANNING_REVIEW_MAX_INSIGHTS);
}

@Injectable()
export class PlanningAiService {
  private readonly logger = new Logger(PlanningAiService.name);

  constructor(
    private readonly ai: AiService,
    private readonly planningRepository: PlanningRepository,
  ) {}

  async interviewTurn(
    eventId: string,
    dto: PlanningInterviewTurnDto,
  ): Promise<PlanningInterviewTurnResponseDto> {
    const event = await this.planningRepository.findAiEventContext(eventId);
    if (!event) {
      throw new NotFoundException(`Evento ${eventId} não encontrado`);
    }
    const draft = cloneInterviewDraft(dto.draft ?? emptyInterviewDraft());
    const topic = dto.topic;
    let reply: string | null = null;
    const expenses = await this.planningRepository.findExpenseItems(eventId);

    if (dto.skip) {
      if (topic && !draft.answered.includes(topic)) draft.answered.push(topic);
    } else {
      const lots = await this.planningRepository.findLots(eventId);
      const fallbackTopic = topic ?? 'other';
      const raw = await this.ai.generateStructured({
        system: PLANNING_INTERVIEW_SYSTEM_PROMPT,
        prompt: buildPlanningInterviewPrompt(
          {
            event,
            lots,
            expenses,
            items: draft.items,
            question: topic
              ? questionText(draft, topic, expenses)
              : OPENING_QUESTION,
            answer: dto.answer ?? '',
          },
          topic ?? 'abertura',
        ),
        schema: PLANNING_INTERVIEW_SCHEMA,
        maxTokens: 6000,
        feature: 'planning-interview',
      });

      let result: ReturnType<typeof sanitizeInterviewPatch>;
      try {
        result = sanitizeInterviewPatch(raw, expenses, fallbackTopic);
      } catch (error) {
        this.logger.error(
          'Resposta da IA da entrevista de planejamento inválida',
        );
        throw error;
      }
      if (result.dropped > 0) {
        this.logger.warn(
          `Itens descartados da resposta da IA na entrevista: ${result.dropped}`,
        );
      }
      if (result.patch.items) draft.items = result.patch.items;
      reply =
        [result.patch.reply, registeredNotice(result.patch.alreadyRegistered)]
          .filter(Boolean)
          .join(' ') || null;
      if (topic && !draft.answered.includes(topic)) draft.answered.push(topic);
    }

    const question = nextInterviewQuestion(draft, expenses);
    return toResponse(PlanningInterviewTurnResponseDto, {
      draft,
      reply,
      question,
      done: question === null,
    });
  }

  async suggestSchedule(
    eventId: string,
    now: Date = new Date(),
  ): Promise<PlanningScheduleResponseDto> {
    const event = await this.planningRepository.findAiEventContext(eventId);
    if (!event) {
      throw new NotFoundException(`Evento ${eventId} não encontrado`);
    }
    const [expenses, installments] = await Promise.all([
      this.planningRepository.findReviewExpenses(eventId),
      this.planningRepository.findReviewInstallments(eventId),
    ]);

    const today = localDay(now);
    const eventDay = localDay(event.startDate);
    if (eventDay < today || expenses.length === 0) {
      return toResponse(PlanningScheduleResponseDto, { suggestions: [] });
    }

    const scheduledByExpense = new Map<string, number>();
    for (const installment of installments) {
      if (installment.status === 'cancelado') continue;
      scheduledByExpense.set(
        installment.expenseId,
        (scheduledByExpense.get(installment.expenseId) ?? 0) +
          installment.amount,
      );
    }
    const active = expenses.filter(
      (expense) => expense.paymentStatus !== 'cancelado',
    );

    const raw = await this.ai.generateStructured({
      system: PLANNING_SCHEDULE_SYSTEM_PROMPT,
      prompt: buildPlanningSchedulePrompt({
        event,
        today,
        expenses: active.map((expense) => ({
          id: expense.id,
          description: expense.description,
          category: expense.category,
          amount: expense.amount,
          quoted: expense.quoted,
          paymentStatus: expense.paymentStatus,
          scheduled: scheduledByExpense.get(expense.id) ?? 0,
        })),
        installments,
      }),
      schema: PLANNING_SCHEDULE_SCHEMA,
      maxTokens: 3000,
      feature: 'planning-schedule',
    });

    let suggestions: ScheduleSuggestionDto[];
    try {
      suggestions = sanitizeScheduleSuggestions(
        raw,
        active.map((expense) => ({
          id: expense.id,
          remaining:
            Math.round(
              (expense.amount - (scheduledByExpense.get(expense.id) ?? 0)) *
                100,
            ) / 100,
          paid: expense.paymentStatus === 'pago',
        })),
        { from: today, to: eventDay },
      );
    } catch (error) {
      this.logger.error('Resposta da IA de sugestão de datas inválida');
      throw error;
    }

    return toResponse(PlanningScheduleResponseDto, { suggestions });
  }

  async reviewPlanning(
    eventId: string,
    now: Date = new Date(),
  ): Promise<PlanningReviewResponseDto> {
    const event = await this.planningRepository.findAiEventContext(eventId);
    if (!event) {
      throw new NotFoundException(`Evento ${eventId} não encontrado`);
    }
    const [expenses, installments, lots] = await Promise.all([
      this.planningRepository.findReviewExpenses(eventId),
      this.planningRepository.findReviewInstallments(eventId),
      this.planningRepository.findLots(eventId),
    ]);

    const facts = calculatePlanningReviewFacts({
      startDate: event.startDate,
      expectedAudience: event.expectedAudience,
      expenses,
      installments,
      lots,
      now,
    });

    const raw = await this.ai.generateStructured({
      system: PLANNING_REVIEW_SYSTEM_PROMPT,
      prompt: buildPlanningReviewPrompt(facts),
      schema: PLANNING_REVIEW_SCHEMA,
      maxTokens: 3000,
      feature: 'planning-review',
    });

    let insights: ReviewInsightDto[];
    try {
      insights = sanitizePlanningReview(
        raw,
        facts,
        new Set(expenses.map((expense) => expense.id)),
      );
    } catch (error) {
      this.logger.error('Resposta da IA de análise do planejamento inválida');
      throw error;
    }

    return toResponse(PlanningReviewResponseDto, {
      insights,
      generatedAt: now,
    });
  }
}
