import * as XLSX from 'xlsx';
import {
  type Transaction,
  type TransactionType,
  type PaymentMethod,
  type SaldoFinalBancoMes,
  CATEGORIAS_RESGATE,
  normalizarTextoBusca,
  sugerirCategoriaPorDescricao,
} from '../types';
import { DB_CONTA_ID } from './supabaseService';

export interface PdfToken {
  x: number;
  y: number;
  width: number;
  str: string;
}

export interface PdfRow {
  page: number;
  y: number;
  tokens: PdfToken[];
  text: string;
}

export interface ItemPreview {
  idTemp: string;
  selecionado: boolean;
  data: string; // YYYY-MM-DD
  horario?: string;
  local: string;
  valor: number;
  sinalOriginal: 'entrada' | 'saida';
  tipo: TransactionType;
  categoria: string;
  responsavel: string;
  metodoPagamento: PaymentMethod;
  origemArquivo: string;
  motivoAuto?: string;
  jaImportado?: boolean;
}

export interface StatementParseOutput {
  validos: ItemPreview[];
  ignoradosOutroMes: number;
  ultimoSaldoMes: SaldoFinalBancoMes | null;
  bancoDetectado: string;
  mesDetectado: string | null;
  titularDetectado: string | null;
  saldosDiariosIgnorados: number;
}

export interface ParseContext {
  mesAlvo: string; // YYYY-MM
  pessoa1: string;
  pessoa2: string;
  responsavelPadrao: string;
  metodoPadrao: PaymentMethod;
  origemLabel: string;
}

const MESES_PT: Record<string, string> = {
  janeiro: '01',
  jan: '01',
  fevereiro: '02',
  fev: '02',
  marco: '03',
  mar: '03',
  abril: '04',
  abr: '04',
  maio: '05',
  mai: '05',
  junho: '06',
  jun: '06',
  julho: '07',
  jul: '07',
  agosto: '08',
  ago: '08',
  setembro: '09',
  set: '09',
  outubro: '10',
  out: '10',
  novembro: '11',
  nov: '11',
  dezembro: '12',
  dez: '12',
};

const REGEX_VALOR_BR =
  /(?:[-+]\s*(?:R\$\s*)?|(?:R\$\s*)[-+]\s*|R\$\s*|\b)\d{1,3}(?:\.\d{3})*,\d{2}(?!\d)/gi;

const REGEX_VALOR_INTER = /[-+]?\s*R\$\s*[-+]?\s*\d{1,3}(?:\.\d{3})*,\d{2}(?!\d)/gi;

export const ultimoDiaDoMesISO = (anoMes: string): string => {
  const [ano, mes] = anoMes.split('-').map(Number);
  if (!ano || !mes) return `${anoMes}-31`;
  const ultimo = new Date(ano, mes, 0).getDate();
  return `${ano}-${String(mes).padStart(2, '0')}-${String(ultimo).padStart(2, '0')}`;
};

export const extrairNumeroBR = (val: unknown): number | null => {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isNaN(val) ? null : Number(val.toFixed(2));

  let s = String(val)
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/R\$/gi, '')
    .replace(/\u00a0/g, '')
    .replace(/\s/g, '')
    .trim();
  if (!s) return null;

  let multiplicador = 1;
  if (s.endsWith('-') || s.startsWith('-') || /d$/i.test(s)) {
    multiplicador = -1;
    s = s.replace(/[-+dD]+/g, '');
  } else if (s.startsWith('+') || /c$/i.test(s)) {
    s = s.replace(/[+cC]+/g, '');
  }

  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }

  const num = parseFloat(s);
  if (Number.isNaN(num)) return null;
  return Number((num * multiplicador).toFixed(2));
};

export const extrairDataISO = (
  textoData: unknown
): { dataISO: string | null; horario?: string } => {
  if (!textoData) return { dataISO: null };

  if (textoData instanceof Date && !Number.isNaN(textoData.getTime())) {
    const y = textoData.getUTCFullYear();
    const m = String(textoData.getUTCMonth() + 1).padStart(2, '0');
    const d = String(textoData.getUTCDate()).padStart(2, '0');
    return { dataISO: `${y}-${m}-${d}` };
  }

  if (typeof textoData === 'number' && textoData > 20000 && textoData < 80000) {
    const parsed = XLSX.SSF.parse_date_code(textoData);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return {
        dataISO: `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(
          2,
          '0'
        )}`,
      };
    }
  }

  const str = String(textoData).replace(/\u00a0/g, ' ').trim();
  const norm = normalizarTextoBusca(str);
  const matchHora = str.match(/(\d{2}:\d{2})/);
  const horario = matchHora ? matchHora[1] : undefined;

  const mExtenso = norm.match(
    /(?:^|\s|\D)(\d{1,2})\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+(\d{4})/
  );
  if (mExtenso) {
    const dia = mExtenso[1].padStart(2, '0');
    const mes = MESES_PT[mExtenso[2]];
    const ano = mExtenso[3];
    return { dataISO: `${ano}-${mes}-${dia}`, horario };
  }

  const mBR = str.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (mBR) {
    return { dataISO: `${mBR[3]}-${mBR[2]}-${mBR[1]}`, horario };
  }

  const mISO = str.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (mISO) {
    return { dataISO: `${mISO[1]}-${mISO[2]}-${mISO[3]}`, horario };
  }

  const mCurtoAno = str.match(/^(\d{2})\/(\d{2})\/(\d{2})(?!\d)/);
  if (mCurtoAno) {
    return { dataISO: `20${mCurtoAno[3]}-${mCurtoAno[2]}-${mCurtoAno[1]}`, horario };
  }

  return { dataISO: null };
};

/**
 * Reconstrói tokens de uma página do pdfjs-dist em linhas horizontais ordenadas,
 * preservando coordenadas X de cada token para detecção precisa de colunas.
 */
export function agruparTokensEmLinhas(
  page: number,
  rawItems: Array<{ str?: string; transform?: number[]; width?: number }>
): PdfRow[] {
  const gruposY: { yMedio: number; tokens: PdfToken[] }[] = [];

  for (const item of rawItems) {
    const str = String(item.str || '')
      .replace(/\u00a0/g, ' ')
      .replace(/[\u2212\u2013\u2014]/g, '-')
      .trim();
    if (!str) continue;

    const x = Number(item.transform?.[4]) || 0;
    const y = Number(item.transform?.[5]) || 0;
    const width = Number(item.width) || 0;

    let grupo = gruposY.find((g) => Math.abs(g.yMedio - y) <= 3.5);
    if (!grupo) {
      grupo = { yMedio: y, tokens: [] };
      gruposY.push(grupo);
    } else {
      grupo.yMedio = (grupo.yMedio * grupo.tokens.length + y) / (grupo.tokens.length + 1);
    }
    grupo.tokens.push({ x, y, width, str });
  }

  gruposY.sort((a, b) => b.yMedio - a.yMedio);

  return gruposY.map((g) => {
    g.tokens.sort((a, b) => a.x - b.x);
    const text = juntarTokensLinha(g.tokens);
    return {
      page,
      y: g.yMedio,
      tokens: g.tokens,
      text,
    };
  });
}

function juntarTokensLinha(tokens: PdfToken[]): string {
  if (tokens.length === 0) return '';
  let linha = tokens[0].str;

  for (let k = 1; k < tokens.length; k++) {
    const atual = tokens[k];
    const ant = tokens[k - 1];
    const gap = atual.x - (ant.x + ant.width);

    const continuacaoNumerica =
      gap < 6 &&
      ((/[-+R$.\d,]$/i.test(ant.str) && /^[.\d,]/.test(atual.str)) ||
        (/\d$/.test(ant.str) && /^,\d{2}\b/.test(atual.str)));

    if (gap < 2.2 || continuacaoNumerica) {
      linha += atual.str;
    } else {
      linha += ` ${atual.str}`;
    }
  }

  return linha
    .replace(/(\d)\.\s+(\d{3}\b)/g, '$1.$2')
    .replace(/(\d),\s+(\d{2}\b)/g, '$1,$2')
    .replace(/(-)\s+(R\$)/gi, '$1$2')
    .trim();
}

function limparDescricaoInter(desc: string): string {
  const limpa = desc
    .replace(/^Compra no debito:\s*"?No estabelecimento\s*/i, 'Compra Débito - ')
    .replace(/^SAQUE BANCO 24H:\s*"?No estabelecimento\s*/i, 'Saque - ')
    .replace(/^Pix (enviado|recebido):\s*"?Cp\s*:\s*\d+-/i, 'Pix $1 - ')
    .replace(/^(Aplicacao|Resgate|Pagamento efetuado):\s*"?/i, '$1 - ')
    .replace(/"/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return limpa || desc.trim();
}

function formatarDescricaoItau(lancamento: string, descricao: string): string {
  const lanc = lancamento.replace(/\s+/g, ' ').trim();
  const desc = descricao.replace(/\s+/g, ' ').trim();
  const lancNorm = normalizarTextoBusca(lanc);

  if (!desc) return lanc;
  if (!lanc || lancNorm === 'saida' || lancNorm === 'entrada') return desc;

  if (lancNorm.includes('compra debito')) return `Compra Débito - ${desc}`;
  if (lancNorm.includes('pix qr')) return `Pix QR Code - ${desc}`;
  if (lancNorm.includes('pix enviado')) return `Pix enviado - ${desc}`;
  if (lancNorm.includes('pix recebido')) return `Pix recebido - ${desc}`;
  if (lancNorm.includes('salario')) return `Salário - ${desc}`;
  if (lancNorm.includes('pagamento de boleto')) return `Boleto - ${desc}`;
  if (lancNorm.includes('pagamento de fatura')) return `Fatura - ${desc}`;
  if (lancNorm.includes('pagamento de imposto')) return `Imposto - ${desc}`;
  if (lancNorm.includes('debito automatico')) return `Débito Automático - ${desc}`;
  return `${lanc} - ${desc}`;
}

function extrairPeriodoDoExtrato(linhas: string[]): {
  inicioISO: string | null;
  fimISO: string | null;
  mesPrincipal: string | null;
} {
  for (let i = 0; i < Math.min(linhas.length, 30); i++) {
    const l = linhas[i];
    const m = l.match(/(\d{2}\/\d{2}\/\d{4})\s*(?:a|at[eé]|-)\s*(\d{2}\/\d{2}\/\d{4})/i);
    if (m) {
      const inicioISO = extrairDataISO(m[1]).dataISO;
      const fimISO = extrairDataISO(m[2]).dataISO;
      const mesPrincipal = inicioISO ? inicioISO.slice(0, 7) : fimISO ? fimISO.slice(0, 7) : null;
      return { inicioISO, fimISO, mesPrincipal };
    }
  }
  return { inicioISO: null, fimISO: null, mesPrincipal: null };
}

function extrairTitularDoExtrato(linhas: string[]): string | null {
  for (let i = 0; i < Math.min(linhas.length, 20); i++) {
    const linha = linhas[i];

    // Padrão Itaú antigo na mesma linha: "itau NOME COMPLETO 503.561.728-99"
    const mItauMesmaLinha = linha.match(
      /(?:^|\bita[uú]\s+)([A-ZÀ-Ú][A-ZÀ-Ú\s]{5,}?)\s+\d{3}\.\d{3}\.\d{3}-\d{2}/i
    );
    if (mItauMesmaLinha?.[1]) {
      const cand = mItauMesmaLinha[1].replace(/^ita[uú]\s+/i, '').trim();
      if (cand.split(/\s+/).length >= 2) return cand;
    }

    // Padrão Itaú novo e Banco Inter: linha com nome logo acima de "CPF:" ou "CPF/CNPJ:"
    if (/(?:cpf\s*\/\s*cnpj|cpf)\s*:/i.test(linha) && i > 0) {
      for (let k = i - 1; k >= Math.max(0, i - 3); k--) {
        const ant = linhas[k]
          .replace(/solicitado em.*$/i, '')
          .replace(/^inter\s+/i, '')
          .trim();
        const antNorm = normalizarTextoBusca(ant);
        if (
          ant.length >= 6 &&
          ant.split(/\s+/).length >= 2 &&
          !/\d/.test(ant) &&
          !antNorm.includes('solicitado') &&
          !antNorm.includes('extrato') &&
          !antNorm.includes('saldo')
        ) {
          return ant;
        }
      }
    }
  }
  return null;
}

function resolverResponsavelPeloTitular(
  titularExtrato: string | null,
  pessoa1: string,
  pessoa2: string,
  padrao: string
): string {
  if (!titularExtrato) return padrao;
  const tNorm = normalizarTextoBusca(titularExtrato);
  const p1Norm = normalizarTextoBusca(pessoa1);
  const p2Norm = normalizarTextoBusca(pessoa2);

  if (p1Norm.length >= 3 && tNorm.includes(p1Norm)) return pessoa1;
  if (p2Norm.length >= 3 && p2Norm !== 'noiva' && tNorm.includes(p2Norm)) return pessoa2;
  if (tNorm.includes('juan')) return pessoa1;
  if (tNorm.includes('ana karolina') || tNorm.includes('karolina')) return pessoa2;
  return padrao;
}

function obterAssinaturasMesmaTitularidade(
  titularExtrato: string | null,
  responsavelRef: string,
  pessoa1: string,
  pessoa2: string
): string[] {
  const assinaturas = new Set<string>([
    'mesma titularidade',
    'entre contas',
    'transf entre contas',
    'transferencia propria',
  ]);

  const adicionarVariantes = (nomeCompleto: string) => {
    const norm = normalizarTextoBusca(nomeCompleto)
      .replace(/[^a-z\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!norm || norm.length < 4) return;
    assinaturas.add(norm);
    if (norm.length >= 7) assinaturas.add(norm.slice(0, 7).trim());
    const partes = norm.split(' ').filter((p) => p.length >= 2);
    if (partes.length >= 2) {
      assinaturas.add(`${partes[0]} ${partes[1]}`);
    }
  };

  if (titularExtrato) {
    adicionarVariantes(titularExtrato);
  } else {
    const respNorm = normalizarTextoBusca(responsavelRef);
    const p1Norm = normalizarTextoBusca(pessoa1);
    const p2Norm = normalizarTextoBusca(pessoa2);
    if (respNorm === p1Norm || respNorm.includes('juan')) {
      adicionarVariantes('Juan Cecilio de Lima Silva');
      if (p1Norm.length >= 4) adicionarVariantes(pessoa1);
    } else if (respNorm === p2Norm || respNorm.includes('noiva') || respNorm.includes('ana')) {
      adicionarVariantes('Ana Karolina de Oliveira');
      if (p2Norm.length >= 4 && p2Norm !== 'noiva') adicionarVariantes(pessoa2);
    } else if (respNorm.length >= 4) {
      adicionarVariantes(responsavelRef);
    }
  }

  return Array.from(assinaturas).filter((s) => s.length >= 5);
}

export function classificarLancamentoBancario(
  desc: string,
  sinal: 'entrada' | 'saida',
  assinaturasTitular: string[],
  metodoPadrao: PaymentMethod
): { tipo: TransactionType; categoria: string; metodo: PaymentMethod; motivo?: string } {
  const t = normalizarTextoBusca(desc);

  const ehContextoTransferencia =
    t.includes('pix') ||
    t.includes('ted') ||
    t.includes('doc') ||
    t.includes('transf') ||
    t.includes('receb') ||
    t.includes('enviad') ||
    t.includes('entre contas') ||
    t.includes('mesma titularidade');

  if (ehContextoTransferencia && assinaturasTitular.some((a) => t.includes(a))) {
    return {
      tipo: 'transferencia_interna',
      categoria: 'Transferência entre Contas',
      metodo: 'Pix/Débito',
      motivo: 'Mesma titularidade / Entre contas',
    };
  }

  if (
    t.includes('aplicacao') ||
    t.includes('poupanca') ||
    t.includes('guardar dinheiro') ||
    t.includes('rdb') ||
    t.includes('cdb')
  ) {
    if (t.includes('rend pago') || t.includes('rendimento')) {
      return { tipo: 'receita', categoria: 'Rendimentos', metodo: 'Pix/Débito' };
    }
    if (sinal === 'saida' && !t.includes('resgate')) {
      return {
        tipo: 'poupanca',
        categoria: 'Reserva de Emergência',
        metodo: 'Pix/Débito',
        motivo: 'Aplicação CDB / Poupança',
      };
    }
    if (sinal === 'entrada' || t.includes('resgate')) {
      return {
        tipo: 'resgate_poupanca',
        categoria: CATEGORIAS_RESGATE[0],
        metodo: 'Pix/Débito',
        motivo: 'Resgate CDB / Poupança',
      };
    }
  }

  if (sinal === 'entrada') {
    const sug = sugerirCategoriaPorDescricao(desc, 'receita');
    return { tipo: 'receita', categoria: sug || 'Reembolso/Pix', metodo: 'Pix/Débito' };
  }

  const categoria = sugerirCategoriaPorDescricao(desc, 'despesa') || 'Outros';
  const metodo: PaymentMethod =
    t.includes('credito') || t.includes('parc ') ? 'Cartão de Crédito' : metodoPadrao;

  return { tipo: 'despesa', categoria, metodo };
}

function resolverSaldoUltimoDiaMes(
  saldosDiariosDoMes: { data: string; saldo: number }[],
  mesAlvo: string,
  periodoFimISO: string | null,
  nomeBanco: string,
  responsavel: string
): SaldoFinalBancoMes | null {
  if (saldosDiariosDoMes.length === 0) return null;

  const ultimoDiaCalendario = ultimoDiaDoMesISO(mesAlvo);
  const ordenados = [...saldosDiariosDoMes].sort((a, b) => a.data.localeCompare(b.data));
  const ultimo = ordenados[ordenados.length - 1];

  // Só registra o saldo de fim de mês se for o último dia do mês OU se o extrato cobrir até o último dia do mês
  // (ex.: Banco Inter só imprime "Saldo do dia" nos dias com movimentação, mas o período é 01/11 a 30/11).
  const cobreFimDoMes =
    ultimo.data === ultimoDiaCalendario || periodoFimISO === ultimoDiaCalendario;

  if (!cobreFimDoMes) return null;

  return {
    id: `${DB_CONTA_ID}-${mesAlvo}-${normalizarTextoBusca(nomeBanco)}-${normalizarTextoBusca(
      responsavel
    )}`,
    conta_id: DB_CONTA_ID,
    mes: mesAlvo,
    banco: nomeBanco,
    dataUltimoDia: ultimo.data,
    saldoFinal: ultimo.saldo,
    responsavel,
  };
}

/**
 * PARSER PRINCIPAL PARA PDF ESTRUTURADO (COM COORDENADAS X/Y) — BANCO INTER & ITAÚ
 */
export function parseStructuredPdfRows(rows: PdfRow[], ctx: ParseContext): StatementParseOutput {
  const textoCompleto = rows.map((r) => r.text).join('\n');
  const normCompleto = normalizarTextoBusca(textoCompleto);
  const linhasTexto = rows.map((r) => r.text);

  const ehBancoInter =
    normCompleto.includes('banco inter') ||
    normCompleto.includes('saldo por transacao') ||
    normCompleto.includes('cdb porq obj');

  const ehItau =
    !ehBancoInter &&
    (normCompleto.includes('itau') ||
      normCompleto.includes('extrato conta corrente') ||
      normCompleto.includes('posicao consolidada') ||
      normCompleto.includes('extrato conta / lancamentos') ||
      normCompleto.includes('limite da conta disponivel'));

  if (ehItau) {
    return parseItauStructured(rows, linhasTexto, ctx);
  }
  if (ehBancoInter) {
    return parseInterStructured(rows, linhasTexto, ctx);
  }
  return parsePlainTextStatement(textoCompleto, ctx);
}

function parseItauStructured(
  rows: PdfRow[],
  linhasTexto: string[],
  ctx: ParseContext
): StatementParseOutput {
  const nomeBanco = 'Itaú';
  const titular = extrairTitularDoExtrato(linhasTexto);
  const responsavelArquivo = resolverResponsavelPeloTitular(
    titular,
    ctx.pessoa1,
    ctx.pessoa2,
    ctx.responsavelPadrao
  );
  const assinaturas = obterAssinaturasMesmaTitularidade(
    titular,
    responsavelArquivo,
    ctx.pessoa1,
    ctx.pessoa2
  );
  const periodo = extrairPeriodoDoExtrato(linhasTexto);

  // Coordenadas padrão das 5 colunas do novo PDF do Itaú (ajustadas dinamicamente pelo cabeçalho)
  let lancColX = 95;
  let descColX = 250;
  let valorColX = 410;
  let saldoColX = 490;
  let detectouHeaderNovo = false;

  let inFuturos = false;
  let inLancamentos = false;
  let encerrado = false;

  interface PendingTxn {
    page: number;
    data: string;
    lancamento: string;
    descricao: string;
    valor: number;
    idx: number;
  }

  const rawTxns: PendingTxn[] = [];
  const saldosDiariosDoMes: { data: string; saldo: number }[] = [];
  let saldosDiariosIgnorados = 0;
  let pending: PendingTxn | null = null;

  const flushPending = () => {
    if (pending) {
      rawTxns.push(pending);
      pending = null;
    }
  };

  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx];
    const limpa = row.text.trim();
    if (!limpa) continue;
    const norm = normalizarTextoBusca(limpa);

    // Seções de encerramento (Posição consolidada / Limites / Aviso jurídico)
    if (
      norm === 'posicao consolidada' ||
      norm === 'limites' ||
      norm === 'aviso' ||
      norm === 'aviso!' ||
      norm.startsWith('os saldos acima sao baseados') ||
      norm.includes('conforme resolucao')
    ) {
      flushPending();
      encerrado = true;
      break;
    }
    if (encerrado) break;

    // Seção de lançamentos futuros (ignorar completamente!)
    if (
      norm === 'lancamentos futuros' ||
      norm === 'saidas futuras' ||
      norm === 'entradas futuras'
    ) {
      flushPending();
      inFuturos = true;
      inLancamentos = false;
      continue;
    }

    // Título da seção principal de Lançamentos realizados
    if (norm === 'lancamentos') {
      flushPending();
      inFuturos = false;
      inLancamentos = true;
      continue;
    }

    // Cabeçalho da tabela: "Data | Lançamentos | Descrição | Valor (R$) | Saldo (R$)"
    if (norm.includes('data') && norm.includes('lancamentos') && norm.includes('valor')) {
      flushPending();
      for (const tok of row.tokens) {
        const tn = normalizarTextoBusca(tok.str);
        if (tn.startsWith('lancamento')) lancColX = tok.x;
        else if (tn.startsWith('descri')) descColX = tok.x;
        else if (tn.startsWith('valor')) valorColX = tok.x;
        else if (tn.startsWith('saldo')) saldoColX = tok.x;
      }
      detectouHeaderNovo = norm.includes('descricao') && norm.includes('saldo');
      // Se não estamos explicitamente em futuros, garante entrada em lançamentos
      if (!inFuturos) {
        inLancamentos = true;
      }
      continue;
    }

    if (inFuturos) continue;

    // Fallback caso seja layout Itaú antigo sem cabeçalho "Lançamentos" isolado
    if (!inLancamentos && !detectouHeaderNovo && /^\d{2}\/\d{2}\/\d{4}\s+/.test(limpa)) {
      inLancamentos = true;
    }
    if (!inLancamentos) continue;

    // Verifica se a linha começa com DD/MM/YYYY
    const firstTok = row.tokens[0];
    const mData = firstTok?.str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);

    if (mData) {
      flushPending();
      const dataISO = `${mData[3]}-${mData[2]}-${mData[1]}`;
      const restoTokens = row.tokens.slice(1);

      if (detectouHeaderNovo) {
        const lancToks: PdfToken[] = [];
        const descToks: PdfToken[] = [];
        const valorToks: PdfToken[] = [];
        const saldoToks: PdfToken[] = [];

        const limDesc = descColX - 10;
        const limValor = valorColX - 18;
        const limSaldo = saldoColX - 15;

        for (const tok of restoTokens) {
          if (tok.x >= limSaldo) {
            saldoToks.push(tok);
          } else if (tok.x >= limValor) {
            valorToks.push(tok);
          } else if (tok.x >= limDesc) {
            descToks.push(tok);
          } else if (tok.x >= lancColX - 12) {
            lancToks.push(tok);
          } else {
            lancToks.push(tok);
          }
        }

        const lancStr = juntarTokensLinha(lancToks);
        const descStr = juntarTokensLinha(descToks);
        const valorStr = juntarTokensLinha(valorToks);
        const saldoStr = juntarTokensLinha(saldoToks);
        const textoSemDataNorm = normalizarTextoBusca(`${lancStr} ${descStr}`);

        // Linha de SALDO DO DIA (no novo PDF do Itaú só tem Data + número na coluna Saldo!)
        const ehLinhaSaldo =
          (!valorStr && Boolean(saldoStr)) ||
          textoSemDataNorm.includes('saldo do dia') ||
          textoSemDataNorm.includes('saldo anterior') ||
          textoSemDataNorm.includes('saldo final');

        if (ehLinhaSaldo) {
          saldosDiariosIgnorados++;
          const valSaldo = extrairNumeroBR(saldoStr || valorStr);
          if (valSaldo !== null && dataISO.startsWith(ctx.mesAlvo)) {
            saldosDiariosDoMes.push({ data: dataISO, saldo: valSaldo });
          }
          continue;
        }

        const valorNum = extrairNumeroBR(valorStr);
        if (valorNum === null || valorNum === 0) continue;

        pending = {
          page: row.page,
          data: dataISO,
          lancamento: lancStr,
          descricao: descStr,
          valor: valorNum,
          idx,
        };
      } else {
        // Fallback para PDF Itaú antigo (sem coluna Descrição separada)
        const conteudo = limpa.slice(mData[0].length).trim();
        const normCont = normalizarTextoBusca(conteudo);
        if (
          normCont.includes('saldo do dia') ||
          normCont.includes('saldo anterior') ||
          normCont.includes('saldo final') ||
          normCont.includes('s a l d o')
        ) {
          saldosDiariosIgnorados++;
          if (dataISO.startsWith(ctx.mesAlvo) && normCont.includes('saldo do dia')) {
            const ms = Array.from(conteudo.matchAll(REGEX_VALOR_BR));
            if (ms.length > 0) {
              const vs = extrairNumeroBR(ms[ms.length - 1][0]);
              if (vs !== null) saldosDiariosDoMes.push({ data: dataISO, saldo: vs });
            }
          }
          continue;
        }

        const ms = Array.from(conteudo.matchAll(REGEX_VALOR_BR));
        if (ms.length === 0) continue;
        const ultimoMatch = ms[ms.length - 1];
        const valorNum = extrairNumeroBR(ultimoMatch[0]);
        if (valorNum === null || valorNum === 0) continue;
        const rawDesc = conteudo.slice(0, ultimoMatch.index).trim();
        if (!rawDesc || rawDesc.length < 2) continue;

        rawTxns.push({
          page: row.page,
          data: dataISO,
          lancamento: '',
          descricao: rawDesc,
          valor: valorNum,
          idx,
        });
      }
      continue;
    }

    // Linha de continuação de texto quebrado (ex: "CODE", "SILVA", "OLIVEIRA", "IMPORTAD", "DE ALIMENTOS LTDA")
    if (pending && detectouHeaderNovo && row.page === pending.page) {
      const limDesc = descColX - 10;
      const limValor = valorColX - 18;
      const temValorOuSaldo = row.tokens.some((t) => t.x >= limValor);
      if (!temValorOuSaldo) {
        const extraLanc = juntarTokensLinha(
          row.tokens.filter((t) => t.x >= lancColX - 12 && t.x < limDesc)
        );
        const extraDesc = juntarTokensLinha(
          row.tokens.filter((t) => t.x >= limDesc && t.x < limValor)
        );
        if (extraLanc) pending.lancamento = `${pending.lancamento} ${extraLanc}`.trim();
        if (extraDesc) pending.descricao = `${pending.descricao} ${extraDesc}`.trim();
      }
    }
  }

  flushPending();

  const validos: ItemPreview[] = [];
  let ignoradosOutroMes = 0;
  const contagemMeses: Record<string, number> = {};

  for (const t of rawTxns) {
    const mes = t.data.slice(0, 7);
    contagemMeses[mes] = (contagemMeses[mes] || 0) + 1;

    if (!t.data.startsWith(ctx.mesAlvo)) {
      ignoradosOutroMes++;
      continue;
    }

    const descFinal = formatarDescricaoItau(t.lancamento, t.descricao);
    if (!descFinal || descFinal.length < 2) continue;

    const sinal: 'entrada' | 'saida' = t.valor > 0 ? 'entrada' : 'saida';
    const classif = classificarLancamentoBancario(descFinal, sinal, assinaturas, ctx.metodoPadrao);

    validos.push({
      idTemp: `${Date.now()}-itau-${t.idx}-${Math.random().toString(36).slice(2, 6)}`,
      selecionado: true,
      data: t.data,
      local: descFinal,
      valor: Math.abs(t.valor),
      sinalOriginal: sinal,
      tipo: classif.tipo,
      categoria: classif.categoria,
      responsavel: responsavelArquivo,
      metodoPagamento: classif.metodo,
      origemArquivo: nomeBanco,
      motivoAuto: classif.motivo,
    });
  }

  const mesMaisFrequente =
    Object.entries(contagemMeses).sort((a, b) => b[1] - a[1])[0]?.[0] || periodo.mesPrincipal;

  const ultimoSaldoMes = resolverSaldoUltimoDiaMes(
    saldosDiariosDoMes,
    ctx.mesAlvo,
    periodo.fimISO,
    nomeBanco,
    responsavelArquivo
  );

  return {
    validos,
    ignoradosOutroMes,
    ultimoSaldoMes,
    bancoDetectado: nomeBanco,
    mesDetectado: mesMaisFrequente,
    titularDetectado: titular,
    saldosDiariosIgnorados,
  };
}

function parseInterStructured(
  rows: PdfRow[],
  linhasTexto: string[],
  ctx: ParseContext
): StatementParseOutput {
  const nomeBanco = 'Banco Inter';
  const titular = extrairTitularDoExtrato(linhasTexto);
  const responsavelArquivo = resolverResponsavelPeloTitular(
    titular,
    ctx.pessoa1,
    ctx.pessoa2,
    ctx.responsavelPadrao
  );
  const assinaturas = obterAssinaturasMesmaTitularidade(
    titular,
    responsavelArquivo,
    ctx.pessoa1,
    ctx.pessoa2
  );
  const periodo = extrairPeriodoDoExtrato(linhasTexto);

  let saldoColX = 475;
  let ultimaDataDetectada: string | null = null;
  const saldosDiariosDoMes: { data: string; saldo: number }[] = [];
  let saldosDiariosIgnorados = 0;

  const validos: ItemPreview[] = [];
  let ignoradosOutroMes = 0;
  const contagemMeses: Record<string, number> = {};

  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx];
    const limpa = row.text.trim();
    if (!limpa || limpa.length < 4) continue;
    const norm = normalizarTextoBusca(limpa);

    // Cabeçalho / resumo / rodapé do Banco Inter
    if (
      norm.includes('solicitado em') ||
      norm.includes('cpf/cnpj') ||
      /\d{3}\.\d{3}\.\d{3}-\d{2}/.test(limpa) ||
      norm.includes('periodo:') ||
      norm.includes('saldo total') ||
      norm.includes('saldo disponivel') ||
      norm.includes('saldo bloqueado') ||
      norm.includes('bloqueado + disponivel') ||
      norm.includes('fale com a gente') ||
      norm.includes('sac:') ||
      norm.includes('ouvidoria:') ||
      norm.includes('ciencia de fala')
    ) {
      continue;
    }

    // Detecta cabeçalho de data por extenso: "1 de Novembro de 2026 Saldo do dia: R$ 74,45"
    const mExtenso = norm.match(
      /(?:^|\s|\D)(\d{1,2})\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+(\d{4})/
    );
    if (mExtenso) {
      const dia = mExtenso[1].padStart(2, '0');
      const mes = MESES_PT[mExtenso[2]];
      const ano = mExtenso[3];
      ultimaDataDetectada = `${ano}-${mes}-${dia}`;

      // Atualiza X da coluna "Saldo por transação" se presente na primeira linha de data
      for (const tok of row.tokens) {
        if (normalizarTextoBusca(tok.str).includes('saldo por transacao')) {
          saldoColX = tok.x - 10;
        }
      }

      if (norm.includes('saldo do dia')) {
        saldosDiariosIgnorados++;
        const pos = norm.indexOf('saldo do dia');
        const trecho = limpa.slice(pos);
        const mSaldo = Array.from(trecho.matchAll(REGEX_VALOR_BR));
        if (mSaldo.length > 0 && ultimaDataDetectada.startsWith(ctx.mesAlvo)) {
          const valSaldo = extrairNumeroBR(mSaldo[0][0]);
          if (valSaldo !== null) {
            saldosDiariosDoMes.push({ data: ultimaDataDetectada, saldo: valSaldo });
          }
        }
      }
      continue;
    }

    if (!ultimaDataDetectada) continue;

    // Ignora eventuais linhas de resumo de saldo
    if (
      norm.includes('saldo do dia') ||
      norm.includes('saldo anterior') ||
      norm.includes('saldo final')
    ) {
      saldosDiariosIgnorados++;
      continue;
    }

    // Usa posição X para separar Descrição, Valor e ignorar "Saldo por transação"
    const tokensSemSaldo = row.tokens.filter((t) => t.x < saldoColX);
    const textoSemSaldo = juntarTokensLinha(tokensSemSaldo);

    const matchesValores = Array.from(textoSemSaldo.matchAll(REGEX_VALOR_INTER));
    let matchValor = matchesValores[matchesValores.length - 1];

    // Fallback caso o X do saldo tenha deslocado
    if (!matchValor) {
      const todosValores = Array.from(limpa.matchAll(REGEX_VALOR_INTER));
      if (todosValores.length === 0) continue;
      matchValor =
        todosValores.length >= 2 ? todosValores[todosValores.length - 2] : todosValores[0];
    }

    let valorNum = extrairNumeroBR(matchValor[0]);
    if (valorNum === null || valorNum === 0) continue;

    const textoFonteDesc = matchesValores.length > 0 ? textoSemSaldo : limpa;
    const rawDesc = textoFonteDesc.slice(0, matchValor.index).trim();
    const desc = limparDescricaoInter(rawDesc.replace(/^[;\t|\s-]+|[;\t|\s-]+$/g, '').trim());
    if (!desc || desc.length < 2 || /^r\$\s*\d/i.test(desc)) continue;

    const mesItem = ultimaDataDetectada.slice(0, 7);
    contagemMeses[mesItem] = (contagemMeses[mesItem] || 0) + 1;

    if (!ultimaDataDetectada.startsWith(ctx.mesAlvo)) {
      ignoradosOutroMes++;
      continue;
    }

    const descNorm = normalizarTextoBusca(desc);
    if (
      valorNum > 0 &&
      (descNorm.includes('pix enviado') ||
        descNorm.includes('compra') ||
        descNorm.includes('pagamento efetuado') ||
        descNorm.includes('pag boleto') ||
        descNorm.includes('fatura paga') ||
        descNorm.includes('aplicacao') ||
        descNorm.includes('saque')) &&
      !descNorm.includes('receb') &&
      !descNorm.includes('resgate') &&
      !descNorm.includes('estorno')
    ) {
      valorNum = -Math.abs(valorNum);
    }

    const sinal: 'entrada' | 'saida' = valorNum > 0 ? 'entrada' : 'saida';
    const classif = classificarLancamentoBancario(desc, sinal, assinaturas, ctx.metodoPadrao);

    validos.push({
      idTemp: `${Date.now()}-inter-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      selecionado: true,
      data: ultimaDataDetectada,
      local: desc,
      valor: Math.abs(valorNum),
      sinalOriginal: sinal,
      tipo: classif.tipo,
      categoria: classif.categoria,
      responsavel: responsavelArquivo,
      metodoPagamento: classif.metodo,
      origemArquivo: nomeBanco,
      motivoAuto: classif.motivo,
    });
  }

  const mesMaisFrequente =
    Object.entries(contagemMeses).sort((a, b) => b[1] - a[1])[0]?.[0] || periodo.mesPrincipal;

  const ultimoSaldoMes = resolverSaldoUltimoDiaMes(
    saldosDiariosDoMes,
    ctx.mesAlvo,
    periodo.fimISO,
    nomeBanco,
    responsavelArquivo
  );

  return {
    validos,
    ignoradosOutroMes,
    ultimoSaldoMes,
    bancoDetectado: nomeBanco,
    mesDetectado: mesMaisFrequente,
    titularDetectado: titular,
    saldosDiariosIgnorados,
  };
}

/**
 * PARSER PARA TEXTO COLADO / .TXT GENÉRICO (suporta texto copiado de Inter, Itaú e outros bancos)
 */
export function parsePlainTextStatement(texto: string, ctx: ParseContext): StatementParseOutput {
  const linhas = texto
    .split(/\r?\n/)
    .map((l) => l.replace(/\u00a0/g, ' ').replace(/[\u2212\u2013\u2014]/g, '-').trim())
    .filter(Boolean);

  const normTexto = normalizarTextoBusca(texto);
  const ehBancoInter =
    normTexto.includes('banco inter') || normTexto.includes('saldo por transacao');
  const ehItau =
    !ehBancoInter &&
    (normTexto.includes('itau') ||
      normTexto.includes('extrato conta corrente') ||
      normTexto.includes('posicao consolidada'));

  const nomeBanco = ehBancoInter
    ? 'Banco Inter'
    : ehItau
    ? 'Itaú'
    : ctx.origemLabel.replace(/\.(pdf|csv|ofx|txt|xlsx)$/i, '');

  const titular = extrairTitularDoExtrato(linhas);
  const responsavelArquivo = resolverResponsavelPeloTitular(
    titular,
    ctx.pessoa1,
    ctx.pessoa2,
    ctx.responsavelPadrao
  );
  const assinaturas = obterAssinaturasMesmaTitularidade(
    titular,
    responsavelArquivo,
    ctx.pessoa1,
    ctx.pessoa2
  );
  const periodo = extrairPeriodoDoExtrato(linhas);

  const validos: ItemPreview[] = [];
  const saldosDiariosDoMes: { data: string; saldo: number }[] = [];
  let saldosDiariosIgnorados = 0;
  let ignoradosOutroMes = 0;
  let ultimaDataDetectada: string | null = null;
  let inFuturos = false;
  let encerrado = false;
  const contagemMeses: Record<string, number> = {};

  for (let idx = 0; idx < linhas.length; idx++) {
    const limpa = linhas[idx];
    if (limpa.length < 4) continue;
    const norm = normalizarTextoBusca(limpa);

    if (
      ehItau &&
      (norm === 'posicao consolidada' ||
        norm === 'limites' ||
        norm === 'aviso' ||
        norm === 'aviso!' ||
        norm.startsWith('os saldos acima sao baseados'))
    ) {
      encerrado = true;
      break;
    }
    if (encerrado) break;

    if (norm === 'lancamentos futuros' || norm === 'saidas futuras' || norm === 'entradas futuras') {
      inFuturos = true;
      continue;
    }
    if (norm === 'lancamentos') {
      inFuturos = false;
      continue;
    }
    if (inFuturos) continue;

    if (
      norm.includes('solicitado em') ||
      norm.includes('periodo:') ||
      norm.includes('periodo de visualizacao') ||
      norm.includes('emitido em') ||
      norm.includes('cpf/cnpj') ||
      /\d{3}\.\d{3}\.\d{3}-\d{2}/.test(limpa) ||
      norm.includes('agencia:') ||
      norm.includes('fale com a gente') ||
      norm.includes('sac:') ||
      norm.includes('ouvidoria:') ||
      norm.includes('limite da conta') ||
      norm.includes('saldo total') ||
      norm.includes('saldo disponivel') ||
      norm.includes('saldo bloqueado') ||
      norm.includes('saldo em conta') ||
      (norm.includes('lancamentos') && norm.includes('valor (r$)'))
    ) {
      continue;
    }

    // No Itaú texto colado, linhas "DD/MM/YYYY 1.087,21" (somente data + valor, sem descrição) são SALDO DO DIA!
    const mSaldoItauNovo = limpa.match(
      /^(\d{2}\/\d{2}\/\d{4})\s+([-+]?\s*(?:R\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2})$/i
    );
    if (mSaldoItauNovo) {
      saldosDiariosIgnorados++;
      const dt = extrairDataISO(mSaldoItauNovo[1]).dataISO;
      const val = extrairNumeroBR(mSaldoItauNovo[2]);
      if (dt && val !== null && dt.startsWith(ctx.mesAlvo)) {
        saldosDiariosDoMes.push({ data: dt, saldo: val });
      }
      continue;
    }

    const extraida = extrairDataISO(limpa);
    if (extraida.dataISO) ultimaDataDetectada = extraida.dataISO;

    if (
      norm.includes('saldo do dia') ||
      norm.includes('saldo anterior') ||
      norm.includes('saldo final') ||
      norm.includes('s a l d o')
    ) {
      saldosDiariosIgnorados++;
      const dataRef = extraida.dataISO || ultimaDataDetectada;
      if (dataRef && dataRef.startsWith(ctx.mesAlvo) && norm.includes('saldo do dia')) {
        const pos = norm.indexOf('saldo do dia');
        const ms = Array.from(limpa.slice(pos).matchAll(REGEX_VALOR_BR));
        if (ms.length > 0) {
          const vs = extrairNumeroBR(ms[0][0]);
          if (vs !== null) saldosDiariosDoMes.push({ data: dataRef, saldo: vs });
        }
      }
      continue;
    }

    if (ehBancoInter && extraida.dataISO) continue;
    const dataUsada = extraida.dataISO || ultimaDataDetectada;
    if (!dataUsada) continue;

    let resto = limpa;
    const mDataInicio = resto.match(/^(\d{2}\/\d{2}\/\d{2,4}|\d{4}-\d{2}-\d{2})\s+/);
    if (mDataInicio) resto = resto.slice(mDataInicio[0].length).trim();

    const regexBusca = ehBancoInter ? REGEX_VALOR_INTER : REGEX_VALOR_BR;
    const ms = Array.from(resto.matchAll(regexBusca));
    if (ms.length === 0) continue;

    const matchValor =
      ehBancoInter && ms.length >= 2 ? ms[ms.length - 2] : ms[ms.length - 1];
    let valorNum = extrairNumeroBR(matchValor[0]);
    if (valorNum === null || valorNum === 0) continue;

    const rawDesc = resto.slice(0, matchValor.index).trim();
    const desc = limparDescricaoInter(rawDesc.replace(/^[;\t|\s-]+|[;\t|\s-]+$/g, '').trim());
    if (!desc || desc.length < 2 || /^r\$\s*\d/i.test(desc)) continue;

    const mesItem = dataUsada.slice(0, 7);
    contagemMeses[mesItem] = (contagemMeses[mesItem] || 0) + 1;

    if (!dataUsada.startsWith(ctx.mesAlvo)) {
      ignoradosOutroMes++;
      continue;
    }

    const descNorm = normalizarTextoBusca(desc);
    if (
      valorNum > 0 &&
      (descNorm.includes('pix enviado') ||
        descNorm.includes('compra') ||
        descNorm.includes('pagamento efetuado') ||
        descNorm.includes('saque')) &&
      !descNorm.includes('receb') &&
      !descNorm.includes('resgate')
    ) {
      valorNum = -Math.abs(valorNum);
    }

    const sinal: 'entrada' | 'saida' = valorNum > 0 ? 'entrada' : 'saida';
    const classif = classificarLancamentoBancario(desc, sinal, assinaturas, ctx.metodoPadrao);

    validos.push({
      idTemp: `${Date.now()}-txt-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      selecionado: true,
      data: dataUsada,
      horario: extraida.horario,
      local: desc,
      valor: Math.abs(valorNum),
      sinalOriginal: sinal,
      tipo: classif.tipo,
      categoria: classif.categoria,
      responsavel: responsavelArquivo,
      metodoPagamento: classif.metodo,
      origemArquivo: nomeBanco,
      motivoAuto: classif.motivo,
    });
  }

  const mesMaisFrequente =
    Object.entries(contagemMeses).sort((a, b) => b[1] - a[1])[0]?.[0] || periodo.mesPrincipal;

  const ultimoSaldoMes = resolverSaldoUltimoDiaMes(
    saldosDiariosDoMes,
    ctx.mesAlvo,
    periodo.fimISO,
    nomeBanco,
    responsavelArquivo
  );

  return {
    validos,
    ignoradosOutroMes,
    ultimoSaldoMes,
    bancoDetectado: nomeBanco,
    mesDetectado: mesMaisFrequente,
    titularDetectado: titular,
    saldosDiariosIgnorados,
  };
}

/**
 * PARSER OFX
 */
export function parseOfxContent(conteudo: string, ctx: ParseContext): StatementParseOutput {
  const validos: ItemPreview[] = [];
  let ignoradosOutroMes = 0;
  const contagemMeses: Record<string, number> = {};
  const assinaturas = obterAssinaturasMesmaTitularidade(
    null,
    ctx.responsavelPadrao,
    ctx.pessoa1,
    ctx.pessoa2
  );

  const blocos = conteudo.split(/<STMTTRN>/i).slice(1);
  blocos.forEach((bloco, idx) => {
    const dtMatch = bloco.match(/<DTPOSTED>(\d{8})(\d{4,6})?/i);
    const valMatch = bloco.match(/<TRNAMT>([-+]?\d+[.,]?\d*)/i);
    const memoMatch = bloco.match(/<MEMO>([^<\r\n]+)/i);
    const nameMatch = bloco.match(/<NAME>([^<\r\n]+)/i);
    if (!dtMatch || !valMatch) return;

    const rawDate = dtMatch[1];
    const dataISO = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
    const horario = dtMatch[2] ? `${dtMatch[2].slice(0, 2)}:${dtMatch[2].slice(2, 4)}` : undefined;

    const mesItem = dataISO.slice(0, 7);
    contagemMeses[mesItem] = (contagemMeses[mesItem] || 0) + 1;

    if (!dataISO.startsWith(ctx.mesAlvo)) {
      ignoradosOutroMes++;
      return;
    }

    const valorBruto = extrairNumeroBR(valMatch[1]);
    if (valorBruto === null || valorBruto === 0) return;

    const desc = (memoMatch?.[1] || nameMatch?.[1] || 'Lançamento Bancário').trim();
    if (normalizarTextoBusca(desc).includes('saldo')) return;

    const sinal: 'entrada' | 'saida' = valorBruto > 0 ? 'entrada' : 'saida';
    const classif = classificarLancamentoBancario(desc, sinal, assinaturas, ctx.metodoPadrao);

    validos.push({
      idTemp: `${Date.now()}-ofx-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      selecionado: true,
      data: dataISO,
      horario,
      local: desc,
      valor: Math.abs(valorBruto),
      sinalOriginal: sinal,
      tipo: classif.tipo,
      categoria: classif.categoria,
      responsavel: ctx.responsavelPadrao,
      metodoPagamento: classif.metodo,
      origemArquivo: ctx.origemLabel,
      motivoAuto: classif.motivo,
    });
  });

  const mesMaisFrequente =
    Object.entries(contagemMeses).sort((a, b) => b[1] - a[1])[0]?.[0] || null;

  return {
    validos,
    ignoradosOutroMes,
    ultimoSaldoMes: null,
    bancoDetectado: ctx.origemLabel,
    mesDetectado: mesMaisFrequente,
    titularDetectado: null,
    saldosDiariosIgnorados: 0,
  };
}

/**
 * PARSER CSV / XLSX
 */
export function parseSpreadsheetBuffer(
  buffer: ArrayBuffer,
  ctx: ParseContext
): StatementParseOutput {
  const validos: ItemPreview[] = [];
  let ignoradosOutroMes = 0;
  let saldosDiariosIgnorados = 0;
  const contagemMeses: Record<string, number> = {};
  const assinaturas = obterAssinaturasMesmaTitularidade(
    null,
    ctx.responsavelPadrao,
    ctx.pessoa1,
    ctx.pessoa2
  );

  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const linhas: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

    linhas.forEach((linha, idx) => {
      const celulas = linha.map((c) => String(c ?? '').trim()).filter(Boolean);
      if (celulas.length < 2) return;

      let dataEncontrada: string | null = null;
      let horarioEncontrado: string | undefined;
      let colData = -1;

      for (let c = 0; c < linha.length; c++) {
        const { dataISO, horario } = extrairDataISO(linha[c]);
        if (dataISO) {
          dataEncontrada = dataISO;
          horarioEncontrado = horario;
          colData = c;
          break;
        }
      }

      if (!dataEncontrada) return;
      const mesItem = dataEncontrada.slice(0, 7);
      contagemMeses[mesItem] = (contagemMeses[mesItem] || 0) + 1;

      if (!dataEncontrada.startsWith(ctx.mesAlvo)) {
        ignoradosOutroMes++;
        return;
      }

      let valorEncontrado: number | null = null;
      const textosDescricao: string[] = [];

      for (let c = 0; c < linha.length; c++) {
        if (c === colData) continue;
        const valCelula = linha[c];
        if (valCelula === '' || valCelula === null || valCelula === undefined) continue;

        const num = extrairNumeroBR(valCelula);
        const strCelula = String(valCelula).trim();
        const pareceMonetario =
          typeof valCelula === 'number' ||
          /^[-+]?\s*(R\$)?\s*[-+]?\s*\d{1,3}(\.\d{3})*([.,]\d{2})?[-dDcC]?$/.test(strCelula);

        if (num !== null && num !== 0 && pareceMonetario && valorEncontrado === null) {
          valorEncontrado = num;
        } else if (strCelula.length > 1 && !/^(saldo|total)/i.test(strCelula)) {
          textosDescricao.push(strCelula);
        }
      }

      if (valorEncontrado === null || valorEncontrado === 0) return;

      const descFinal = textosDescricao.join(' - ').trim() || 'Lançamento Extrato';
      if (normalizarTextoBusca(descFinal).includes('saldo')) {
        saldosDiariosIgnorados++;
        return;
      }

      const sinal: 'entrada' | 'saida' = valorEncontrado > 0 ? 'entrada' : 'saida';
      const classif = classificarLancamentoBancario(descFinal, sinal, assinaturas, ctx.metodoPadrao);

      validos.push({
        idTemp: `${Date.now()}-csv-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        selecionado: true,
        data: dataEncontrada,
        horario: horarioEncontrado,
        local: descFinal,
        valor: Math.abs(valorEncontrado),
        sinalOriginal: sinal,
        tipo: classif.tipo,
        categoria: classif.categoria,
        responsavel: ctx.responsavelPadrao,
        metodoPagamento: classif.metodo,
        origemArquivo: ctx.origemLabel,
        motivoAuto: classif.motivo,
      });
    });
  });

  const mesMaisFrequente =
    Object.entries(contagemMeses).sort((a, b) => b[1] - a[1])[0]?.[0] || null;

  return {
    validos,
    ignoradosOutroMes,
    ultimoSaldoMes: null,
    bancoDetectado: ctx.origemLabel,
    mesDetectado: mesMaisFrequente,
    titularDetectado: null,
    saldosDiariosIgnorados,
  };
}

/**
 * Cruza pares de transferência de MESMA TITULARIDADE entre bancos diferentes
 * e marca duplicatas já cadastradas no mês.
 */
export function cruzarTransferenciasEMarcarDuplicatas(
  lista: ItemPreview[],
  transacoesExistentes: Transaction[]
): ItemPreview[] {
  const resultado = [...lista];

  const diffDias = (d1: string, d2: string) => {
    const t1 = new Date(`${d1}T12:00:00`).getTime();
    const t2 = new Date(`${d2}T12:00:00`).getTime();
    return Math.abs(Math.round((t1 - t2) / (1000 * 60 * 60 * 24)));
  };

  const pareceTransferencia = (desc: string) => {
    const n = normalizarTextoBusca(desc);
    if (
      n.includes('saque') ||
      n.includes('compra') ||
      n.includes('pix qr') ||
      n.includes('boleto') ||
      n.includes('fatura') ||
      n.includes('salario')
    ) {
      return false;
    }
    return n.includes('pix') || n.includes('ted') || n.includes('transf');
  };

  for (let i = 0; i < resultado.length; i++) {
    const itemA = resultado[i];
    if (itemA.sinalOriginal !== 'saida') continue;
    if (itemA.tipo === 'poupanca' || itemA.tipo === 'resgate_poupanca') continue;
    if (!pareceTransferencia(itemA.local)) continue;

    for (let j = 0; j < resultado.length; j++) {
      if (i === j) continue;
      const itemB = resultado[j];
      if (itemB.sinalOriginal !== 'entrada') continue;
      if (itemB.tipo === 'poupanca' || itemB.tipo === 'resgate_poupanca') continue;
      if (!pareceTransferencia(itemB.local)) continue;
      if (itemA.responsavel !== itemB.responsavel) continue;
      if (itemA.origemArquivo === itemB.origemArquivo) continue;
      if (itemA.tipo !== 'transferencia_interna' && itemB.tipo !== 'transferencia_interna') continue;

      if (Math.abs(itemA.valor - itemB.valor) >= 0.005) continue;
      if (diffDias(itemA.data, itemB.data) <= 1) {
        resultado[i] = {
          ...itemA,
          tipo: 'transferencia_interna',
          categoria: 'Transferência entre Contas',
          motivoAuto: 'Transferência entre bancos (mesma titularidade)',
        };
        resultado[j] = {
          ...itemB,
          tipo: 'transferencia_interna',
          categoria: 'Transferência entre Contas',
          motivoAuto: 'Transferência entre bancos (mesma titularidade)',
        };
        break;
      }
    }
  }

  return resultado.map((item) => {
    if (item.jaImportado !== undefined) return item;
    const descItem = normalizarTextoBusca(item.local);
    const duplicado = transacoesExistentes.some((t) => {
      if (t.data !== item.data) return false;
      if (Math.abs(t.valor - item.valor) >= 0.01) return false;
      const descExistente = normalizarTextoBusca(t.local);
      return (
        descExistente === descItem ||
        descExistente.includes(descItem) ||
        descItem.includes(descExistente)
      );
    });
    if (duplicado) {
      return { ...item, selecionado: false, jaImportado: true };
    }
    return { ...item, jaImportado: false };
  });
}
