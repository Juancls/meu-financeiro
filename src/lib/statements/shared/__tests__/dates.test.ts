import { describe, it, expect } from 'vitest';
import { isValidISODate, parseDateBR } from '../dates';

describe('parseDateBR', () => {
  it('aceita dd/mm/aaaa, dd/mm/aa e ISO', () => {
    expect(parseDateBR('03/12/2026', { referenceYear: 2026 })).toBe('2026-12-03');
    expect(parseDateBR('3/1/2026', { referenceYear: 2026 })).toBe('2026-01-03');
    expect(parseDateBR('03/12/26', { referenceYear: 2020 })).toBe('2026-12-03');
    expect(parseDateBR('2026-11-30', { referenceYear: 2025 })).toBe('2026-11-30');
  });

  it('infere o ano em dd/mm inclusive quando o período cruza virada de ano', () => {
    const optsVirada = {
      referenceYear: 2026,
      periodStart: '2025-12-15',
      periodEnd: '2026-01-14',
    };
    expect(parseDateBR('28/12', optsVirada)).toBe('2025-12-28');
    expect(parseDateBR('05/01', optsVirada)).toBe('2026-01-05');
    expect(parseDateBR('10/11', { referenceYear: 2026 })).toBe('2026-11-10');
  });

  it('aceita meses por extenso e abreviados (com e sem ano)', () => {
    expect(parseDateBR('03 dez 2026', { referenceYear: 2026 })).toBe('2026-12-03');
    expect(parseDateBR('5 de Outubro de 2026', { referenceYear: 2026 })).toBe('2026-10-05');
    expect(parseDateBR('15 de Março de 2026', { referenceYear: 2026 })).toBe('2026-03-15');
    expect(parseDateBR('03/dez', { referenceYear: 2026 })).toBe('2026-12-03');
    expect(
      parseDateBR('29/dez', {
        referenceYear: 2026,
        periodStart: '2025-12-20',
        periodEnd: '2026-01-19',
      })
    ).toBe('2025-12-29');
  });

  it('rejeita datas inexistentes no calendário', () => {
    expect(parseDateBR('31/02/2026', { referenceYear: 2026 })).toBeNull();
    expect(parseDateBR('29/02/2025', { referenceYear: 2025 })).toBeNull();
    expect(parseDateBR('29/02/2024', { referenceYear: 2024 })).toBe('2024-02-29');
    expect(parseDateBR('31/04/2026', { referenceYear: 2026 })).toBeNull();
    expect(parseDateBR('00/05/2026', { referenceYear: 2026 })).toBeNull();
    expect(parseDateBR('15/13/2026', { referenceYear: 2026 })).toBeNull();
    expect(parseDateBR('texto qualquer', { referenceYear: 2026 })).toBeNull();
    expect(isValidISODate('2026-02-29')).toBe(false);
    expect(isValidISODate('2024-02-29')).toBe(true);
  });
});
