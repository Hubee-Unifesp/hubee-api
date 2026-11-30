import { describe, expect, it } from '@jest/globals';
import {
  findRegisteredMatch,
  nextInterviewQuestion,
  questionText,
  topicOfExpense,
} from './planning-interview.topics';

const plain = (text: string | undefined) => (text ?? '').replace(/\s/g, ' ');

const REGISTERED = [
  {
    description: 'Locação do ginásio',
    group: 'fixed',
    category: 'Estrutura',
    amount: 4000,
  },
  {
    description: 'Som e luz',
    group: 'fixed',
    category: 'Estrutura',
    amount: 3500,
  },
  {
    description: 'DJ residente',
    group: 'fixed',
    category: 'Atrações',
    amount: 1200,
  },
  {
    description: 'Seguranças',
    group: 'fixed',
    category: 'Staff',
    amount: 1600,
  },
  {
    description: 'Copos personalizados',
    group: 'variable',
    category: 'Bar',
    amount: 1200,
  },
  {
    description: 'Impulsionamento Instagram',
    group: 'marketing',
    category: 'MKT',
    amount: 800,
  },
  {
    description: 'Pulseiras',
    group: 'variable',
    category: 'Outros',
    amount: 0,
  },
];

describe('topicOfExpense', () => {
  it('usa a descrição antes da categoria para achar o tema', () => {
    expect(REGISTERED.map(topicOfExpense)).toEqual([
      'venue',
      'structure',
      'attractions',
      'staff',
      'bar',
      'marketing',
      'other',
    ]);
  });
});

describe('perguntas com o orçamento atual', () => {
  it('cita as despesas cadastradas do tema, com valor, e diz que não vai repetir', () => {
    expect(
      plain(questionText({ items: [], answered: [] }, 'structure', REGISTERED)),
    ).toBe(
      'Sobre estrutura, o orçamento já tem Som e luz (R$ 3.500,00), então não vou repetir. Falta mais alguma coisa de estrutura? Se não faltar, é só dizer.',
    );
    expect(
      questionText({ items: [], answered: [] }, 'legal', REGISTERED),
    ).toContain('alvará');
  });

  it('junta o que já está no orçamento com o que foi anotado na conversa', () => {
    const text = questionText(
      {
        items: [
          {
            description: 'Banda',
            group: 'fixed',
            category: 'Atrações',
            quantity: 1,
            unitPrice: null,
            notes: null,
            topic: 'attractions',
          },
        ],
        answered: [],
      },
      'attractions',
      REGISTERED,
    );

    expect(plain(text)).toContain(
      'No orçamento já está DJ residente (R$ 1.200,00).',
    );
    expect(text).toContain('nesta conversa já anotei: Banda');
  });

  it('a pergunta seguinte já considera o orçamento', () => {
    expect(
      plain(
        nextInterviewQuestion({ items: [], answered: [] }, REGISTERED)?.text,
      ),
    ).toContain('Locação do ginásio (R$ 4.000,00)');
  });
});

describe('findRegisteredMatch', () => {
  it('reconhece a mesma despesa com outro nome, plural ou acento', () => {
    expect(findRegisteredMatch('Som', REGISTERED)?.description).toBe(
      'Som e luz',
    );
    expect(findRegisteredMatch('DJ', REGISTERED)?.description).toBe(
      'DJ residente',
    );
    expect(findRegisteredMatch('segurança', REGISTERED)?.description).toBe(
      'Seguranças',
    );
    expect(findRegisteredMatch('Copos', REGISTERED)?.description).toBe(
      'Copos personalizados',
    );
  });

  it('não confunde despesas diferentes', () => {
    expect(findRegisteredMatch('Banda convidada', REGISTERED)).toBeNull();
    expect(findRegisteredMatch('Bebidas', REGISTERED)).toBeNull();
    expect(findRegisteredMatch('Locação de tendas', REGISTERED)).toBeNull();
  });
});
