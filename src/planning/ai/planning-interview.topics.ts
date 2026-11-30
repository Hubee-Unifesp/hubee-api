import { normalizeText } from './planning-ai.prompt';
import {
  INTERVIEW_TOPICS,
  type InterviewDraftDto,
  type InterviewQuestionDto,
  type InterviewTopic,
} from './dto/planning-interview.dto';

interface TopicConfig {
  label: string;
  question: string;
}

export const INTERVIEW_TOPIC_CONFIG: Record<InterviewTopic, TopicConfig> = {
  venue: {
    label: 'local',
    question:
      'Vamos começar pelo local. O espaço é alugado? Quanto custa a locação e o local cobra alguma taxa à parte, como limpeza, segurança obrigatória ou consumação mínima?',
  },
  structure: {
    label: 'estrutura',
    question:
      'Que estrutura você vai contratar? Pense em palco, som, luz, telão, tendas, gerador, banheiros químicos, mobiliário e decoração. Diga o que vai ter e os valores que já souber.',
  },
  attractions: {
    label: 'atrações',
    question:
      'Quem se apresenta no evento? Para cada artista, banda ou DJ, diga o cachê, se souber. Se você paga transporte, hospedagem, alimentação ou camarim, conte também.',
  },
  staff: {
    label: 'equipe',
    question:
      'Que equipe você vai pagar? Seguranças, limpeza, portaria, bartenders, brigadistas, produção, fotógrafo. Quantas pessoas de cada e quanto paga a cada uma?',
  },
  bar: {
    label: 'bar e alimentação',
    question:
      'Vai ter bar, open bar ou comida? O que você compra para isso, como bebidas, gelo, copos e insumos, e quanto pretende gastar? Se o bar é terceirizado e não custa nada a você, diga isso.',
  },
  marketing: {
    label: 'divulgação',
    question:
      'Como vai divulgar o evento? Artes, impulsionamento nas redes, influenciadores, panfletos ou cartazes. Quanto pretende investir em cada um?',
  },
  legal: {
    label: 'taxas e licenças',
    question:
      'O evento precisa de alguma taxa ou licença? Por exemplo alvará, ECAD, vistoria dos bombeiros ou seguro. Diga as que vai pagar e os valores que souber.',
  },
  other: {
    label: 'outros gastos',
    question:
      'Tem mais algum gasto que ainda não falamos, como pulseiras, transporte, brindes ou reserva para imprevistos? Se não tiver, é só dizer.',
  },
};

export interface RegisteredExpense {
  description: string;
  group: string;
  category: string;
  amount?: number;
}

const TOPIC_KEYWORDS: readonly [InterviewTopic, RegExp][] = [
  [
    'venue',
    /\b(local|espaco|locacao do|aluguel do|salao|ginasio|consumacao)\b/,
  ],
  [
    'attractions',
    /\b(atrac\w*|artista\w*|banda\w*|dj\w*|show\w*|cache\w*|camarim|musico\w*)\b/,
  ],
  [
    'staff',
    /\b(staff|equipe|seguranc\w*|limpeza|portaria|bartender\w*|brigadista\w*|garcom|garcons|produc\w*|fotograf\w*)\b/,
  ],
  [
    'bar',
    /\b(bar|open|bebida\w*|gelo|copo\w*|comida|aliment\w*|buffet|insumo\w*|boom)\b/,
  ],
  [
    'marketing',
    /\b(mkt|marketing|divulga\w*|impulsiona\w*|influenciador\w*|panfleto\w*|cartaz\w*|anuncio\w*|trafego)\b/,
  ],
  ['legal', /\b(taxa\w*|licenc\w*|alvara|ecad|bombeiro\w*|seguro|vistoria)\b/],
  [
    'structure',
    /\b(estrutura|palco|som|luz|iluminac\w*|telao|tenda\w*|gerador\w*|banheiro\w*|mobiliario|decorac\w*)\b/,
  ],
];

export function topicOfExpense(
  expense: Pick<RegisteredExpense, 'description' | 'category' | 'group'>,
): InterviewTopic {
  const category = normalizeText(expense.category);
  const description = normalizeText(expense.description);
  for (const text of [description, category]) {
    const match = TOPIC_KEYWORDS.find(([, pattern]) => pattern.test(text));
    if (match) return match[0];
  }
  return expense.group === 'marketing' ? 'marketing' : 'other';
}

const STOPWORDS = new Set([
  'de',
  'do',
  'da',
  'dos',
  'das',
  'e',
  'para',
  'com',
  'o',
  'a',
  'os',
  'as',
]);

function tokens(value: string): string[] {
  return normalizeText(value)
    .split(' ')
    .filter((token) => token.length > 1 && !STOPWORDS.has(token))
    .map((token) =>
      token.length > 3 && token.endsWith('s') ? token.slice(0, -1) : token,
    );
}

export function findRegisteredMatch<
  T extends Pick<RegisteredExpense, 'description'>,
>(description: string, registered: readonly T[]): T | null {
  const candidate = tokens(description);
  if (candidate.length === 0) return null;
  for (const expense of registered) {
    const existing = tokens(expense.description);
    if (existing.length === 0) continue;
    const [shorter, longer] =
      candidate.length <= existing.length
        ? [candidate, existing]
        : [existing, candidate];
    const longerSet = new Set(longer);
    if (shorter.every((token) => longerSet.has(token))) return expense;
  }
  return null;
}

const money = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

function describeRegistered(expense: RegisteredExpense): string {
  return expense.amount && expense.amount > 0
    ? `${expense.description} (${money.format(expense.amount)})`
    : expense.description;
}

export function emptyInterviewDraft(): InterviewDraftDto {
  return { items: [], answered: [] };
}

function formatItems(draft: InterviewDraftDto, topic: InterviewTopic): string {
  return draft.items
    .filter((item) => item.topic === topic)
    .map((item) => item.description)
    .join(', ');
}

export function questionText(
  draft: InterviewDraftDto,
  topic: InterviewTopic,
  registered: readonly RegisteredExpense[] = [],
): string {
  const { label, question } = INTERVIEW_TOPIC_CONFIG[topic];
  const known = formatItems(draft, topic);
  const inBudgetList = registered.filter(
    (expense) => topicOfExpense(expense) === topic,
  );
  const inBudget = inBudgetList.map(describeRegistered).join(', ');

  if (known) {
    const prefix = inBudget
      ? `No orçamento ${inBudgetList.length === 1 ? 'já está' : 'já estão'} ${inBudget}. `
      : '';
    return `${prefix}Sobre ${label}, nesta conversa já anotei: ${known}. Tem mais alguma coisa ou algum valor para completar? Se estiver tudo, é só dizer.`;
  }
  if (inBudget) {
    return `Sobre ${label}, o orçamento já tem ${inBudget}, então não vou repetir. Falta mais alguma coisa de ${label}? Se não faltar, é só dizer.`;
  }
  return question;
}

export function nextInterviewQuestion(
  draft: InterviewDraftDto,
  registered: readonly RegisteredExpense[] = [],
): InterviewQuestionDto | null {
  const topic = INTERVIEW_TOPICS.find(
    (candidate) => !draft.answered.includes(candidate),
  );
  return topic ? { topic, text: questionText(draft, topic, registered) } : null;
}
