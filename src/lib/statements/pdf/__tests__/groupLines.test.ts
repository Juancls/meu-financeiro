import { describe, it, expect } from 'vitest';
import {
  attachContinuationRows,
  groupDocumentPages,
  groupPageTokens,
  joinRowTokens,
  removeRepeatedHeadersFooters,
} from '../groupLines';

describe('groupPageTokens & joinRowTokens', () => {
  it('agrupa tokens na mesma linha usando tolerância proporcional à altura da fonte e ordena por X', () => {
    const rows = groupPageTokens(1, [
      // Linha 1 (y ≈ 500, altura 10 -> tolerância 5): tokens fora de ordem X
      { str: '-42,50', transform: [10, 0, 0, 10, 420, 501], width: 30, height: 10 },
      { str: '10/11/2026', transform: [10, 0, 0, 10, 40, 500], width: 50, height: 10 },
      { str: 'PADARIA CENTRAL', transform: [10, 0, 0, 10, 120, 498.5], width: 90, height: 10 },
      // Linha 2 (y = 480)
      { str: '09/11/2026', transform: [10, 0, 0, 10, 40, 480], width: 50, height: 10 },
    ]);

    expect(rows).toHaveLength(2);
    expect(rows[0].text).toBe('10/11/2026 PADARIA CENTRAL -42,50');
    expect(rows[0].tokens.map((t) => t.x)).toEqual([40, 120, 420]);
    expect(rows[1].text).toBe('09/11/2026');
  });

  it('evita "M E R C A D O" quando vão é pequeno e insere espaço quando vão supera o limiar proporcional', () => {
    // Letras coladas com gap 0.5pt e largura 6pt -> threshold = 1.5pt -> concatena sem espaço
    const letrasColadas = 'MERCADO'.split('').map((ch, idx) => ({
      text: ch,
      x: 40 + idx * 6.5,
      width: 6,
    }));
    expect(joinRowTokens(letrasColadas)).toBe('MERCADO');

    // Caso real observado no Inter-10.pdf: gap 2.0pt entre tokens com charWidth ≈ 3.85 -> insere espaço!
    const interData = [
      { text: '5 de Outubro de 2026', x: 42, width: 77 },
      { text: 'Saldo do dia:', x: 121, width: 43 },
      { text: 'R$ 1,83', x: 165, width: 26 },
    ];
    expect(joinRowTokens(interData)).toBe('5 de Outubro de 2026 Saldo do dia: R$ 1,83');
  });
});

describe('removeRepeatedHeadersFooters & attachContinuationRows', () => {
  it('descarta rodapés repetidos em todas as páginas e mantém apenas a 1ª ocorrência de cabeçalho de tabela', () => {
    const rows = groupDocumentPages([
      {
        page: 1,
        items: [
          { str: 'Data', transform: [10, 0, 0, 10, 40, 420], width: 24 },
          { str: 'Descrição', transform: [10, 0, 0, 10, 120, 420], width: 50 },
          { str: 'Valor (R$)', transform: [10, 0, 0, 10, 420, 420], width: 45 },
          { str: '10/11/2026', transform: [10, 0, 0, 10, 40, 390], width: 50 },
          { str: 'COMPRA A', transform: [10, 0, 0, 10, 120, 390], width: 50 },
          { str: '-10,00', transform: [10, 0, 0, 10, 420, 390], width: 30 },
          { str: 'SAC: 0800 000 0000', transform: [8, 0, 0, 8, 40, 40], width: 100 },
        ],
      },
      {
        page: 2,
        items: [
          { str: 'Data', transform: [10, 0, 0, 10, 40, 780], width: 24 },
          { str: 'Descrição', transform: [10, 0, 0, 10, 120, 780], width: 50 },
          { str: 'Valor (R$)', transform: [10, 0, 0, 10, 420, 780], width: 45 },
          { str: '09/11/2026', transform: [10, 0, 0, 10, 40, 750], width: 50 },
          { str: 'COMPRA B', transform: [10, 0, 0, 10, 120, 750], width: 50 },
          { str: '-20,00', transform: [10, 0, 0, 10, 420, 750], width: 30 },
          { str: 'SAC: 0800 000 0000', transform: [8, 0, 0, 8, 40, 40], width: 100 },
        ],
      },
      {
        page: 3,
        items: [
          { str: 'Data', transform: [10, 0, 0, 10, 40, 780], width: 24 },
          { str: 'Descrição', transform: [10, 0, 0, 10, 120, 780], width: 50 },
          { str: 'Valor (R$)', transform: [10, 0, 0, 10, 420, 780], width: 45 },
          { str: 'SAC: 0800 000 0000', transform: [8, 0, 0, 8, 40, 40], width: 100 },
        ],
      },
    ]);

    const textos = rows.map((r) => r.text);
    // Rodapé removido de todas as páginas
    expect(textos.some((t) => t.includes('SAC:'))).toBe(false);
    // Cabeçalho da tabela mantido apenas 1 vez (na página 1)
    expect(textos.filter((t) => t.includes('Data Descrição Valor (R$)'))).toHaveLength(1);
    expect(textos).toContain('10/11/2026 COMPRA A -10,00');
    expect(textos).toContain('09/11/2026 COMPRA B -20,00');
  });

  it('anexa linhas de continuação sem data nem valor ao lançamento anterior', () => {
    const base = [
      {
        page: 1,
        y: 500,
        text: '10/11/2026 MOTTA FRETAMENTO E -440,00',
        tokens: [{ text: '10/11/2026 MOTTA FRETAMENTO E -440,00', x: 40, width: 300 }],
      },
      {
        page: 1,
        y: 485,
        text: 'TURISMO LTDA',
        tokens: [{ text: 'TURISMO LTDA', x: 120, width: 80 }],
      },
    ];

    const merged = attachContinuationRows(removeRepeatedHeadersFooters(base));
    expect(merged).toHaveLength(1);
    expect(merged[0].text).toBe('10/11/2026 MOTTA FRETAMENTO E -440,00 TURISMO LTDA');
  });
});
