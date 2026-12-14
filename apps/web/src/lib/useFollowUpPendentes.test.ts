import { describe, expect, it } from 'vitest';
import { deveBuscarAoNavegar } from './useFollowUpPendentes';

describe('deveBuscarAoNavegar', () => {
  it('busca na primeira vez', () => {
    expect(deveBuscarAoNavegar(null, 1_000)).toBe(true);
  });
  it('nao busca de novo antes de um minuto (cada clique no menu nao recarrega a carteira)', () => {
    expect(deveBuscarAoNavegar(1_000, 1_000 + 59_999)).toBe(false);
  });
  it('busca depois de um minuto', () => {
    expect(deveBuscarAoNavegar(1_000, 1_000 + 60_000)).toBe(true);
  });
});
