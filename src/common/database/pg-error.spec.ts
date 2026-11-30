import { describe, expect, it } from '@jest/globals';
import { pgErrorCode } from './pg-error';

describe('pgErrorCode()', () => {
  it('lê o código do próprio erro do driver', () => {
    expect(pgErrorCode({ code: '23505' })).toBe('23505');
  });

  it('lê o código do erro encapsulado pelo Drizzle em cause', () => {
    expect(
      pgErrorCode(new Error('Failed query', { cause: { code: '23505' } })),
    ).toBe('23505');
  });

  it.each([undefined, null, 'erro', new Error('sem código')])(
    'devolve undefined quando não há código (%p)',
    (error) => {
      expect(pgErrorCode(error)).toBeUndefined();
    },
  );
});
