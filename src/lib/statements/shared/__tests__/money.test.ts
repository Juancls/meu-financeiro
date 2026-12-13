import { describe, it, expect } from 'vitest';
import { formatCents, parseBRLToCents, parseUSToCents } from '../money';

describe('parseBRLToCents', () => {
  it.each([
    ['0,05', 5],
    ['0,00', 0],
    ['-0,00', 0],
    ['-R$ 0,00', 0],
    ['1.000,00', 100000],
    ['1.234,56', 123456],
    ['-1.234,56', -123456],
    ['+1.234,56', 123456],
    ['-0,01', -1],
    ['1.234,56-', -123456],
    ['(1.234,56)', -123456],
    ['R$ 1.234,56', 123456],
    ['-R$ 1.234,56', -123456],
    ['R$ -1.234,56', -123456],
    ['R$ (1.234,56)', -123456],
    ['(R$ 1.234,56)', -123456],
    ['1.234,56 D', -123456],
    ['1.234,56 C', 123456],
    ['1.234,56D', -123456],
    ['1.234,56C', 123456],
    ['\u221212,61', -1261],
    ['100', 10000],
    ['1.000', 100000],
    ['12,5', 1250],
  ])('converte "%s" para %i centavos', (input, expected) => {
    expect(parseBRLToCents(input)).toBe(expected);
  });

  it.each([
    '',
    '   ',
    'R$',
    'abc',
    '12/10/2026',
    '1.23,45',
    '10,123',
    '--10,00',
    '-10,00-',
    '+10,00 D',
    '(10,00-)',
    '10,00 abc',
    '123 456,78',
    ',50',
  ])('retorna null para texto sujo ou inválido: "%s"', (input) => {
    expect(parseBRLToCents(input)).toBeNull();
  });

  it('normaliza -0 para 0 positivo', () => {
    expect(Object.is(parseBRLToCents('-0,00'), 0)).toBe(true);
    expect(Object.is(parseBRLToCents('-R$ 0,00'), 0)).toBe(true);
  });
});

describe('parseUSToCents', () => {
  it('converte números no formato US/OFX sem ponto flutuante', () => {
    expect(parseUSToCents('-1234.56')).toBe(-123456);
    expect(parseUSToCents('1,234.56')).toBe(123456);
    expect(parseUSToCents('0.05')).toBe(5);
    expect(parseUSToCents('.50')).toBe(50);
    expect(parseUSToCents('(45.90)')).toBe(-4590);
    expect(parseUSToCents('10.123')).toBeNull();
  });
});

describe('formatCents', () => {
  it('formata centavos positivos, negativos e zero corretamente', () => {
    expect(formatCents(0)).toBe('R$ 0,00');
    expect(formatCents(5)).toBe('R$ 0,05');
    expect(formatCents(100000)).toBe('R$ 1.000,00');
    expect(formatCents(123456)).toBe('R$ 1.234,56');
    expect(formatCents(-1261)).toBe('-R$ 12,61');
    expect(formatCents(-100000000)).toBe('-R$ 1.000.000,00');
  });
});
