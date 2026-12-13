/**
 * Parser de extrato de conta corrente do Itaú (PDF).
 *
 * Baseado exclusivamente nas fixtures reais em `fixtures/itau/`:
 * 1) Layout NOVO (5 colunas — `shareFile.PDF`, `Itau2.pdf`):
 *    - Cabeçalho: `Data` (x≈40) | `Lançamentos` (x≈100) | `Descrição` (x≈256) | `Valor (R$)` (x≈416) | `Saldo (R$)` (x≈500).
 *    - Pode ter seção `Lançamentos futuros` / `Saídas futuras` antes de `Lançamentos` (ignorada).
 *    - Descrições e tipos podem quebrar em 2+ linhas simultaneamente (ex.: `CODE` + `DE ALIMENTOS LTDA`).
 *    - Saldo diário aparece apenas como `DD/MM/AAAA` + valor na coluna `Saldo (R$)` (sem rótulo "SALDO DO DIA").
 *    - Saldos diários negativos no layout novo vêm SEM `-` no texto do PDF; o sinal é reconciliado
 *      exatamente contra os movimentos diários.
 *    - Encerra em `Posição consolidada` / `Limites` / `Aviso`.
 * 2) Layout ANTIGO (4 colunas — `Itau-10.pdf`):
 *    - Cabeçalho: `data` (x≈31) | `lançamentos` (x≈96) | `valor (R$)` (x≈410) | `saldo (R$)` (x≈516).
 *    - Saldo diário traz `SALDO DO DIA` explícito com sinal `-` quando negativo e pode aparecer
 *      no meio dos lançamentos do mesmo dia.
 *    - Encerra em `Aviso!` / `Aviso`.
 */
import { joinRowTokens } from '../pdf/groupLines';
import { parseDateBR } from '../shared/dates';
import { parseBRLToCents } from '../shared/money';
import {
  type DailyBalanceCheckpoint,
  findUnparsedLines,
  validateBalances,
} from '../shared/validate';
import type {
  ParseContext,
  ParsedStatement,
  ParseIssue,
  PdfRow,
  PdfToken,
  RawEntry,
  StatementParser,
} from '../types';

/** Constantes de margem X (em pontos PDF) para separação de colunas do Itaú. */
export const ITAU_COLUMN_MARGINS = {
  defaultLancX: 95,
  defaultDescX: 250,
  defaultValorX: 410,
  defaultSaldoX: 490,
  descLeftSlack: 10,
  valorLeftSlack: 18,
  saldoLeftSlack: 15,
} as const;

interface RawDailyBalance {
  date: string;
  cents: number;
  hasExplicitSign: boolean;
}

interface PendingItauEntry {
  date: string;
  lancamento: string;
  descricao: string;
  amountCents: number;
  page: number;
  line: number;
}

function norm(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extrairPeriodo(rows: PdfRow[], referenceYear: number): { start: string; end: string } | undefined {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const m = rows[i].text.match(
      /(\d{2}\/\d{2}\/\d{4})\s*(?:a|at[eé]|-)\s*(\d{2}\/\d{2}\/\d{4})/i
    );
    if (m) {
      const start = parseDateBR(m[1], { referenceYear });
      const end = parseDateBR(m[2], { referenceYear });
      if (start && end) return { start, end };
    }
  }
  return undefined;
}

function extrairTitular(rows: PdfRow[]): string | undefined {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const line = rows[i].text;
    // Layout antigo: "NOME COMPLETO 000.000.000-00 agência: ... conta: ..."
    const mOld = line.match(
      /(?:^|\bita[uú]\s+)([A-ZÀ-Ú][A-ZÀ-Ú\s]{5,}?)\s+\d{3}\.\d{3}\.\d{3}-\d{2}/i
    );
    if (mOld?.[1]) {
      const cand = mOld[1].replace(/^ita[uú]\s+/i, '').trim();
      if (cand.split(/\s+/).length >= 2) return cand;
    }

    // Layout novo: linha imediatamente acima de "CPF: ..."
    if (/cpf\s*:/i.test(line) && i > 0) {
      const prev = rows[i - 1].text.trim();
      const prevNorm = norm(prev);
      if (
        prev.length >= 6 &&
        prev.split(/\s+/).length >= 2 &&
        !/\d/.test(prev) &&
        !prevNorm.includes('extrato') &&
        !prevNorm.includes('saldo')
      ) {
        return prev;
      }
    }
  }
  return undefined;
}

/**
 * Reconcilia sinais dos saldos diários no layout novo do Itaú (onde saldos negativos
 * vêm sem `-` no stream de texto do PDF). Só infere sinal negativo se existir uma
 * cadeia exata no centavo ligando os dias consecutivos.
 */
function resolverSinaisSaldosDiarios(
  rawBalances: RawDailyBalance[],
  entries: RawEntry[],
  canOmitNegativeSign: boolean
): DailyBalanceCheckpoint[] {
  // Deduplica por data mantendo a ocorrência mais recente do dia
  const byDate = new Map<string, RawDailyBalance>();
  for (const b of rawBalances) {
    if (!byDate.has(b.date)) {
      byDate.set(b.date, b);
    }
  }

  const ordered = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  if (ordered.length === 0) return [];

  if (!canOmitNegativeSign || ordered.length === 1) {
    return ordered.map((b) => ({ date: b.date, balanceCents: b.cents }));
  }

  const deltas: number[] = [0];
  for (let i = 1; i < ordered.length; i++) {
    const prevDate = ordered[i - 1].date;
    const currDate = ordered[i].date;
    let sum = 0;
    for (const e of entries) {
      if (e.date > prevDate && e.date <= currDate) {
        sum += e.amountCents;
      }
    }
    deltas.push(sum);
  }

  // DP sobre os 2 estados de sinal possíveis (+1 / -1) por dia
  const allowedSigns = (b: RawDailyBalance): number[] => {
    if (b.cents === 0) return [1];
    if (b.hasExplicitSign) return [b.cents < 0 ? -1 : 1];
    return [1, -1];
  };

  // parent[i] mapeia sinal de i -> sinal anterior de i-1
  const reachable: Array<Map<number, number | null>> = [];
  const initMap = new Map<number, number | null>();
  for (const s of allowedSigns(ordered[0])) {
    initMap.set(s, null);
  }
  reachable.push(initMap);

  for (let i = 1; i < ordered.length; i++) {
    const prevMap = reachable[i - 1];
    const currMap = new Map<number, number | null>();
    const absPrev = Math.abs(ordered[i - 1].cents);
    const absCurr = Math.abs(ordered[i].cents);

    for (const sCurr of allowedSigns(ordered[i])) {
      for (const sPrev of prevMap.keys()) {
        if (sPrev * absPrev + deltas[i] === sCurr * absCurr) {
          currMap.set(sCurr, sPrev);
          break;
        }
      }
    }
    reachable.push(currMap);
  }

  const lastMap = reachable[ordered.length - 1];
  if (lastMap.size === 0) {
    // Não há cadeia exata: devolve saldos crus para que `validateBalances` acuse a divergência real
    return ordered.map((b) => ({ date: b.date, balanceCents: b.cents }));
  }

  // Prefere saldo final positivo se ambos os sinais forem possíveis (caso raro)
  const chosenLastSign = lastMap.has(1) ? 1 : -1;
  const signs = Array.from({ length: ordered.length }, () => 1);
  signs[ordered.length - 1] = chosenLastSign;
  for (let i = ordered.length - 1; i >= 1; i--) {
    const prevSign = reachable[i].get(signs[i]);
    signs[i - 1] = prevSign ?? 1;
  }

  return ordered.map((b, i) => ({
    date: b.date,
    balanceCents: b.cents === 0 ? 0 : signs[i] * Math.abs(b.cents),
  }));
}

function combinarDescricaoCrua(lancamento: string, descricao: string): string {
  const lanc = lancamento.replace(/\s+/g, ' ').trim();
  const desc = descricao.replace(/\s+/g, ' ').trim();
  if (lanc && desc) return `${lanc} - ${desc}`;
  return desc || lanc;
}

export const itauParser: StatementParser = {
  id: 'itau',
  kind: 'bank_statement',

  detect(rows: PdfRow[]): number {
    if (rows.length === 0) return 0;
    const texto = norm(rows.map((r) => r.text).join('\n'));

    // Evita falso positivo em extratos do Banco Inter
    if (texto.includes('banco inter') || texto.includes('saldo por transacao')) {
      return 0;
    }

    let score = 0;
    if (texto.includes('itau')) score += 0.45;
    if (texto.includes('extrato conta corrente') || texto.includes('extrato conta / lancamentos')) {
      score += 0.35;
    }
    if (texto.includes('posicao consolidada') || texto.includes('limite da conta disponivel')) {
      score += 0.2;
    }
    if (texto.includes('data lancamentos') && texto.includes('valor (r$)')) {
      score += 0.25;
    }

    return Math.min(1, score);
  },

  parse(rows: PdfRow[], ctx: ParseContext): ParsedStatement {
    const referenceYear = ctx.referenceYear ?? new Date().getFullYear();
    const period = extrairPeriodo(rows, referenceYear);
    const holderName = extrairTitular(rows);
    const dateOpts = {
      referenceYear: period ? Number(period.end.slice(0, 4)) : referenceYear,
      periodStart: period?.start,
      periodEnd: period?.end,
    };

    let lancColX: number = ITAU_COLUMN_MARGINS.defaultLancX;
    let descColX: number = ITAU_COLUMN_MARGINS.defaultDescX;
    let valorColX: number = ITAU_COLUMN_MARGINS.defaultValorX;
    let saldoColX: number = ITAU_COLUMN_MARGINS.defaultSaldoX;
    let isNewLayout = false;

    let inFuturos = false;
    let inLancamentos = false;
    let ended = false;

    const handledRowIndices = new Set<number>();
    const rawEntriesDesc: PendingItauEntry[] = [];
    const rawDailyBalances: RawDailyBalance[] = [];
    const issues: ParseIssue[] = [];
    let pending: PendingItauEntry | null = null;

    const flushPending = () => {
      if (pending) {
        rawEntriesDesc.push(pending);
        pending = null;
      }
    };

    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx];
      const text = row.text.trim();
      if (!text) {
        handledRowIndices.add(idx);
        continue;
      }
      const n = norm(text);

      // Seções de encerramento (Posição consolidada / Limites / Aviso)
      if (
        ended ||
        n === 'posicao consolidada' ||
        n === 'limites' ||
        n === 'aviso' ||
        n === 'aviso!' ||
        n.startsWith('os saldos acima sao baseados')
      ) {
        flushPending();
        ended = true;
        handledRowIndices.add(idx);
        continue;
      }

      // Seção de lançamentos futuros / agendados (não entram como realizados)
      if (n === 'lancamentos futuros' || n === 'saidas futuras' || n === 'entradas futuras') {
        flushPending();
        inFuturos = true;
        inLancamentos = false;
        handledRowIndices.add(idx);
        continue;
      }

      // Início da seção principal de lançamentos realizados
      if (n === 'lancamentos') {
        flushPending();
        inFuturos = false;
        inLancamentos = true;
        handledRowIndices.add(idx);
        continue;
      }

      // Cabeçalho de colunas da tabela ("Data | Lançamentos | [Descrição] | Valor (R$) | Saldo (R$)")
      if (n.includes('data') && n.includes('lancamentos') && n.includes('valor')) {
        for (const tok of row.tokens) {
          const tn = norm(tok.text);
          if (tn.startsWith('lancamento')) lancColX = tok.x;
          else if (tn.startsWith('descri')) descColX = tok.x;
          else if (tn.startsWith('valor')) valorColX = tok.x;
          else if (tn.startsWith('saldo')) saldoColX = tok.x;
        }
        if (n.includes('descricao') && n.includes('saldo')) {
          isNewLayout = true;
        }
        if (!inFuturos) {
          inLancamentos = true;
        }
        handledRowIndices.add(idx);
        continue;
      }

      if (inFuturos) {
        handledRowIndices.add(idx);
        continue;
      }

      // Cabeçalho superior do documento (antes da tabela)
      if (!inLancamentos) {
        handledRowIndices.add(idx);
        continue;
      }

      // Verifica se o primeiro token da linha é uma data
      const firstTok = row.tokens[0];
      const parsedDate = firstTok ? parseDateBR(firstTok.text, dateOpts) : null;

      if (parsedDate) {
        flushPending();
        const restTokens = row.tokens.slice(1);
        const limValor = valorColX - ITAU_COLUMN_MARGINS.valorLeftSlack;
        const limSaldo = saldoColX - ITAU_COLUMN_MARGINS.saldoLeftSlack;

        if (isNewLayout) {
          const limDesc = descColX - ITAU_COLUMN_MARGINS.descLeftSlack;
          const lancToks: PdfToken[] = [];
          const descToks: PdfToken[] = [];
          const valorToks: PdfToken[] = [];
          const saldoToks: PdfToken[] = [];

          for (const tok of restTokens) {
            if (tok.x >= limSaldo) saldoToks.push(tok);
            else if (tok.x >= limValor) valorToks.push(tok);
            else if (tok.x >= limDesc) descToks.push(tok);
            else lancToks.push(tok);
          }

          const lancStr = joinRowTokens(lancToks);
          const descStr = joinRowTokens(descToks);
          const valorStr = joinRowTokens(valorToks);
          const saldoStr = joinRowTokens(saldoToks);
          const textoSemData = norm(`${lancStr} ${descStr}`);

          const ehSaldo =
            (!valorStr && Boolean(saldoStr)) ||
            textoSemData.includes('saldo do dia') ||
            textoSemData.includes('saldo anterior') ||
            textoSemData.includes('saldo final');

          if (ehSaldo) {
            const rawValText = saldoStr || valorStr;
            const cents = parseBRLToCents(rawValText);
            if (cents !== null) {
              rawDailyBalances.push({
                date: parsedDate,
                cents,
                hasExplicitSign: /[-+]/.test(rawValText),
              });
            }
            handledRowIndices.add(idx);
            continue;
          }

          const amountCents = parseBRLToCents(valorStr);
          if (amountCents === null || amountCents === 0) {
            // Deixa sem marcar em handledRowIndices para `findUnparsedLines` acusar
            continue;
          }

          handledRowIndices.add(idx);
          pending = {
            date: parsedDate,
            lancamento: lancStr,
            descricao: descStr,
            amountCents,
            page: row.page,
            line: idx,
          };
        } else {
          // Layout antigo (4 colunas: Data | Lançamentos | Valor (R$) | Saldo (R$))
          const lancToks: PdfToken[] = [];
          const valorToks: PdfToken[] = [];
          const saldoToks: PdfToken[] = [];

          for (const tok of restTokens) {
            if (tok.x >= limSaldo) saldoToks.push(tok);
            else if (tok.x >= limValor) valorToks.push(tok);
            else lancToks.push(tok);
          }

          const lancStr = joinRowTokens(lancToks);
          const valorStr = joinRowTokens(valorToks);
          const saldoStr = joinRowTokens(saldoToks);
          const lancNorm = norm(lancStr);

          const ehSaldo =
            (!valorStr && Boolean(saldoStr)) ||
            lancNorm.includes('saldo do dia') ||
            lancNorm.includes('saldo anterior') ||
            lancNorm.includes('saldo final') ||
            lancNorm.includes('s a l d o');

          if (ehSaldo) {
            const rawValText = saldoStr || valorStr;
            const cents = parseBRLToCents(rawValText);
            if (cents !== null) {
              rawDailyBalances.push({
                date: parsedDate,
                cents,
                hasExplicitSign: true,
              });
            }
            handledRowIndices.add(idx);
            continue;
          }

          const amountCents = parseBRLToCents(valorStr);
          if (amountCents === null || amountCents === 0) {
            continue;
          }

          handledRowIndices.add(idx);
          pending = {
            date: parsedDate,
            lancamento: '',
            descricao: lancStr,
            amountCents,
            page: row.page,
            line: idx,
          };
        }
        continue;
      }

      // Linha de continuação de lançamento (sem data e sem valor/saldo — funciona inclusive cruzando quebra de página!)
      if (pending) {
        const limValor = valorColX - ITAU_COLUMN_MARGINS.valorLeftSlack;
        const temValorOuSaldo = row.tokens.some((t) => t.x >= limValor);
        if (!temValorOuSaldo) {
          if (isNewLayout) {
            const limDesc = descColX - ITAU_COLUMN_MARGINS.descLeftSlack;
            const extraLanc = joinRowTokens(
              row.tokens.filter((t) => t.x >= lancColX - 12 && t.x < limDesc)
            );
            const extraDesc = joinRowTokens(
              row.tokens.filter((t) => t.x >= limDesc && t.x < limValor)
            );
            if (extraLanc) pending.lancamento = `${pending.lancamento} ${extraLanc}`.trim();
            if (extraDesc) pending.descricao = `${pending.descricao} ${extraDesc}`.trim();
          } else {
            const extra = joinRowTokens(row.tokens.filter((t) => t.x < limValor));
            if (extra) pending.descricao = `${pending.descricao} ${extra}`.trim();
          }
          handledRowIndices.add(idx);
        }
      }
    }

    flushPending();

    // Converte para ordem cronológica (mais antigo -> mais recente)
    const entries: RawEntry[] = [...rawEntriesDesc].reverse().map((p) => ({
      date: p.date,
      rawDescription: combinarDescricaoCrua(p.lancamento, p.descricao),
      amountCents: p.amountCents,
      source: { page: p.page, line: p.line },
    }));

    const dailyBalances = resolverSinaisSaldosDiarios(rawDailyBalances, entries, isNewLayout);

    // Determina openingBalanceCents (saldo antes do primeiro lançamento) e closingBalanceCents (último saldo)
    let openingBalanceCents: number | undefined;
    let closingBalanceCents: number | undefined;

    if (dailyBalances.length > 0) {
      const firstEntryDate = entries[0]?.date;
      const lastEntryDate = entries[entries.length - 1]?.date;

      const oldestBalance = dailyBalances[0];
      const newestBalance = dailyBalances[dailyBalances.length - 1];

      if (firstEntryDate && oldestBalance.date < firstEntryDate) {
        openingBalanceCents = oldestBalance.balanceCents;
      }
      if (!lastEntryDate || newestBalance.date >= lastEntryDate) {
        closingBalanceCents = newestBalance.balanceCents;
      }
    }

    const statement: ParsedStatement = {
      kind: 'bank_statement',
      bank: 'itau',
      format: 'pdf',
      period,
      holderName,
      openingBalanceCents,
      closingBalanceCents,
      entries,
      issues,
    };

    const balanceIssues = validateBalances(statement, {
      rawRows: rows,
      handledRowIndices,
      dailyBalances,
    });
    const unparsedIssues = findUnparsedLines(rows, entries, handledRowIndices);

    return {
      ...statement,
      issues: [...statement.issues, ...balanceIssues, ...unparsedIssues],
    };
  },
};
