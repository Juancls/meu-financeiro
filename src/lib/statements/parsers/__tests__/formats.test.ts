import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { detectSourceFormat, parseStatementText } from '../../index';
import { parseCsv } from '../csv';
import { parseOfx } from '../ofx';
import { parseXlsx } from '../xlsx';
import { validateStatement } from '../../shared/validate';
import type { ParsedStatement } from '../../types';

describe('parseOfx', () => {
  it('lê OFX 1.x SGML sem tags de fechamento, LEDGERBAL e detecta FITID duplicado', () => {
    const sgml = `
OFXHEADER:100
DATA:OFXSGML
<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<BANKACCTFROM><BANKID>0341<ACCTID>12345</BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20261101
<DTEND>20261130
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261105120000[-3:BRT]
<TRNAMT>-45.90
<FITID>TXN001
<MEMO>PADARIA CENTRAL
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261110
<TRNAMT>1200.00
<FITID>TXN002
<NAME>SALARIO
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261105
<TRNAMT>-45.90
<FITID>TXN001
<MEMO>PADARIA CENTRAL
</BANKTRANLIST>
<LEDGERBAL><BALAMT>1108.20<DTASOF>20261130</LEDGERBAL>
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;

    const res = parseOfx(sgml);
    expect(res.bank).toBe('itau');
    expect(res.format).toBe('ofx');
    expect(res.period).toEqual({ start: '2026-11-01', end: '2026-11-30' });
    expect(res.closingBalanceCents).toBe(110820);
    expect(res.entries).toHaveLength(3);
    expect(res.entries[0]).toMatchObject({
      date: '2026-11-05',
      rawDescription: 'PADARIA CENTRAL',
      amountCents: -4590,
    });
    expect(res.entries[1].amountCents).toBe(120000);
    expect(res.issues.some((i) => i.code === 'DUPLICATE_SUSPECT' && i.entryIndex === 2)).toBe(true);
  });
});

describe('parseCsv & parseXlsx', () => {
  it('lê CSV com ponto e vírgula, valores BR e colunas Crédito/Débito separadas', () => {
    const csv = [
      'Extrato Conta Corrente',
      'Data;Histórico;Débito;Crédito;Saldo',
      '05/11/2026;"Mercado Big; Loja 1";50,25;;949,75',
      '06/11/2026;Salário;;1.500,00;2.449,75',
    ].join('\n');

    const res = validateStatement(parseCsv(csv));
    expect(res.entries).toHaveLength(2);
    expect(res.entries[0]).toMatchObject({
      date: '2026-11-05',
      rawDescription: 'Mercado Big; Loja 1',
      amountCents: -5025,
      balanceCents: 94975,
    });
    expect(res.entries[1]).toMatchObject({
      date: '2026-11-06',
      rawDescription: 'Salário',
      amountCents: 150000,
      balanceCents: 244975,
    });
    expect(res.openingBalanceCents).toBe(100000);
    expect(res.closingBalanceCents).toBe(244975);
    expect(res.issues).toHaveLength(0);
  });

  it('lê CSV com vírgula e formato numérico US', () => {
    const csv = [
      'Date,Description,Amount',
      '2026-11-01,Coffee Shop,-12.50',
      '2026-11-02,Refund,25.00',
    ].join('\n');

    const res = parseCsv(csv);
    expect(res.entries).toHaveLength(2);
    expect(res.entries[0].amountCents).toBe(-1250);
    expect(res.entries[1].amountCents).toBe(2500);
  });

  it('lê planilha XLSX a partir de ArrayBuffer', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['Data', 'Descrição', 'Valor'],
      ['10/11/2026', 'Padaria', '-18,90'],
      ['11/11/2026', 'Reembolso', '100,00'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Extrato');
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const res = parseXlsx(out, { fileName: 'extrato.xlsx' });
    expect(res.format).toBe('xlsx');
    expect(res.entries).toHaveLength(2);
    expect(res.entries[0]).toMatchObject({
      date: '2026-11-10',
      rawDescription: 'Padaria',
      amountCents: -1890,
    });
    expect(res.entries[1].amountCents).toBe(10000);
  });
});

describe('genericText & detectSourceFormat & validateStatement', () => {
  it('texto genérico sempre emite warning UNKNOWN_FORMAT', () => {
    const res = parseStatementText('10/11/2026 PADARIA -15,00\n11/11/2026 PIX +50,00');
    expect(res.entries).toHaveLength(2);
    expect(res.issues.some((i) => i.code === 'UNKNOWN_FORMAT' && i.severity === 'warning')).toBe(
      true
    );
  });

  it('detecta formato por assinatura de conteúdo além da extensão', () => {
    const pdfBytes = new TextEncoder().encode('%PDF-1.7\n...');
    expect(detectSourceFormat('arquivo.bin', pdfBytes)).toBe('pdf');
    const ofxBytes = new TextEncoder().encode('OFXHEADER:100\n<OFX>');
    expect(detectSourceFormat('extrato.txt', ofxBytes)).toBe('ofx');
  });

  it('validateStatement aponta BALANCE_MISMATCH com linha candidata, TOTALS_MISMATCH, DATE_OUT_OF_PERIOD e DUPLICATE_SUSPECT', () => {
    const stmt: ParsedStatement = {
      kind: 'bank_statement',
      bank: 'generic',
      format: 'pdf',
      period: { start: '2026-11-01', end: '2026-11-30' },
      openingBalanceCents: 10000,
      closingBalanceCents: 5000,
      entries: [
        { date: '2026-11-01', rawDescription: 'COMPRA A', amountCents: -1000, balanceCents: 9000, source: { page: 1, line: 0 } },
        // Falta um lançamento de -2000 (candidato na linha 1!) -> saldo pula de 9000 para 6000 com valor -1000
        { date: '2026-11-02', rawDescription: 'COMPRA B', amountCents: -1000, balanceCents: 6000, source: { page: 1, line: 2 } },
        // Duplicata + fora do período
        { date: '2026-12-01', rawDescription: 'COMPRA B', amountCents: -1000, source: { page: 1, line: 3 } },
        { date: '2026-12-01', rawDescription: 'COMPRA B', amountCents: -1000, source: { page: 1, line: 4 } },
      ],
      issues: [],
    };

    const rawRows = [
      { page: 1, y: 500, text: '01/11/2026 COMPRA A -10,00 90,00', tokens: [] },
      { page: 1, y: 480, text: '02/11/2026 LINHA PERDIDA -20,00', tokens: [] },
      { page: 1, y: 460, text: '02/11/2026 COMPRA B -10,00 60,00', tokens: [] },
      { page: 1, y: 440, text: '01/12/2026 COMPRA B -10,00', tokens: [] },
      { page: 1, y: 420, text: '01/12/2026 COMPRA B -10,00', tokens: [] },
    ];

    const validated = validateStatement(stmt, { rawRows });
    const codes = validated.issues.map((i) => i.code);
    expect(codes).toContain('BALANCE_MISMATCH');
    expect(codes).toContain('TOTALS_MISMATCH');
    expect(codes).toContain('UNPARSED_LINE');
    expect(codes).toContain('DATE_OUT_OF_PERIOD');
    expect(codes).toContain('DUPLICATE_SUSPECT');

    const mismatch = validated.issues.find((i) => i.code === 'BALANCE_MISMATCH');
    expect(mismatch?.rawLine).toContain('LINHA PERDIDA');
    // Duplicata suspeita NÃO foi removida
    expect(validated.entries).toHaveLength(4);
  });
});
