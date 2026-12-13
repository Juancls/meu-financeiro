/**
 * Lógica pura da Fase 5: compras no crédito lançadas manualmente, geração de
 * parcelas em centavos inteiros, edição/exclusão por escopo de grupo e
 * conferência de ciclo fechado contra o total da fatura.
 */
import {
  type CreditCard,
  type FaturaCartaoTotal,
  type Transaction,
  MESES_CURTOS,
  aplicarCartaoNasTags,
  extrairCartaoDaTransacao,
  obterGrupoCompraId,
  normalizarTextoBusca,
} from '../types';
import { splitCents, sumCents, toCents, toReais } from './money';

export const MAX_PARCELAS_CREDITO = 48;
export const CHIPS_PARCELAS_CREDITO = [1, 2, 3, 6, 10, 12] as const;

export type ModoValorCompra = 'total' | 'parcela';
export type EscopoParcela = 'unica' | 'seguintes' | 'todas';

export interface CompraCreditoInput {
  descricao: string;
  valorTexto: string;
  modoValor: ModoValorCompra;
  parcelas: number;
  dataCompra: string; // YYYY-MM-DD
  cartaoNome: string;
  cartaoId?: string;
  responsavel: string;
  categoria: string;
  tagsExtras?: string[];
}

export type ResultadoValidacaoCompra<T> =
  | { ok: true; valor: T }
  | { ok: false; erro: string };

export interface CicloFechadoInfo {
  inicioISO: string;
  fimISO: string;
  rotulo: string;
  lancadoCents: number;
  transacoesCiclo: Transaction[];
}

export type StatusConferenciaFatura = 'conferido' | 'faltando' | 'excedendo';

export interface ResultadoConferenciaFatura {
  lancadoCents: number;
  totalInformadoCents: number;
  /** `totalInformadoCents - lancadoCents`: 0 = conferido, > 0 = faltando, < 0 = excedendo. */
  diferencaCents: number;
  status: StatusConferenciaFatura;
}

const REGEX_DATA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function ehDataCalendarioValida(iso: string): boolean {
  const m = iso.match(REGEX_DATA_ISO);
  if (!m) return false;
  const ano = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  if (mes < 1 || mes > 12 || dia < 1) return false;
  const ultimo = new Date(ano, mes, 0).getDate();
  return dia <= ultimo;
}

/**
 * Valida texto monetário em reais com no máximo 2 casas decimais e valor estritamente > 0.
 * Retorna centavos inteiros.
 */
export function validarValorCompraPositivoCents(texto: string): ResultadoValidacaoCompra<number> {
  const s = texto
    .replace(/\u00a0/g, ' ')
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '');

  if (!s) return { ok: false, erro: 'Informe o valor da compra.' };
  if (s.startsWith('-')) return { ok: false, erro: 'O valor deve ser maior que zero.' };

  const limpo = s.startsWith('+') ? s.slice(1) : s;
  let inteiro: string;
  let decimal = '';

  if (limpo.includes(',')) {
    const partes = limpo.split(',');
    if (partes.length !== 2) return { ok: false, erro: 'Valor inválido.' };
    const [pInt, pDec] = partes;
    if (pInt.includes('.') && !/^\d{1,3}(\.\d{3})+$/.test(pInt)) {
      return { ok: false, erro: 'Valor inválido.' };
    }
    inteiro = pInt.replace(/\./g, '');
    decimal = pDec;
  } else {
    const pontos = limpo.split('.');
    if (pontos.length > 2) {
      if (!/^\d{1,3}(\.\d{3})+$/.test(limpo)) return { ok: false, erro: 'Valor inválido.' };
      inteiro = limpo.replace(/\./g, '');
    } else {
      inteiro = pontos[0];
      decimal = pontos[1] ?? '';
    }
  }

  if (inteiro === '') inteiro = '0';
  if (!/^\d+$/.test(inteiro) || (decimal !== '' && !/^\d+$/.test(decimal))) {
    return { ok: false, erro: 'Valor inválido.' };
  }
  if (decimal.length > 2) {
    return { ok: false, erro: 'Use no máximo 2 casas decimais.' };
  }

  const cents = parseInt(inteiro, 10) * 100 + parseInt(decimal.padEnd(2, '0') || '0', 10);
  if (!Number.isSafeInteger(cents) || cents <= 0) {
    return { ok: false, erro: 'O valor deve ser maior que zero.' };
  }

  return { ok: true, valor: cents };
}

/**
 * Soma `offsetMeses` à `dataISO` mantendo o dia quando possível e ajustando para
 * o último dia quando o mês destino for mais curto (ex.: 31/01 + 1 mês → 28/02 ou 29/02).
 */
export function adicionarMesesPreservandoDia(dataISO: string, offsetMeses: number): string {
  const [anoBase, mesBase, diaBase] = dataISO.split('-').map(Number);
  const alvo = new Date(anoBase, mesBase - 1 + offsetMeses, 1);
  const ano = alvo.getFullYear();
  const mes = alvo.getMonth() + 1;
  const ultimoDia = new Date(ano, mes, 0).getDate();
  const diaSeguro = Math.min(diaBase, ultimoDia);
  return `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(diaSeguro).padStart(2, '0')}`;
}

/**
 * Gera os N lançamentos (`Transaction[]`) de uma compra no crédito seguindo a
 * convenção do app:
 * - 1 `Transaction` por parcela, `tipo: 'despesa'`, `metodoPagamento: 'Cartão de Crédito'`
 * - `#cartao:<nome>` nas tags + `#compra:<grupoId>` quando `parcelas > 1`
 * - `parcelaInfo: "i/n"` quando `parcelas > 1` (e `undefined` para 1x)
 * - divisão em centavos inteiros sem perder nem criar centavo.
 */
export function gerarLancamentosCompraCredito(
  input: CompraCreditoInput,
  opts: { contaId: string; grupoId?: string; timestamp?: number }
): ResultadoValidacaoCompra<Transaction[]> {
  const descricao = input.descricao.trim();
  const cartaoNome = input.cartaoNome.trim();
  const responsavel = input.responsavel.trim();
  const categoria = input.categoria.trim();
  const dataCompra = input.dataCompra.trim();

  if (!descricao) return { ok: false, erro: 'Informe a descrição da compra.' };
  if (!cartaoNome) return { ok: false, erro: 'Selecione um cartão de crédito.' };
  if (!responsavel) return { ok: false, erro: 'Selecione a pessoa.' };
  if (!categoria) return { ok: false, erro: 'Selecione uma categoria.' };
  if (!ehDataCalendarioValida(dataCompra)) {
    return { ok: false, erro: 'Data da compra inválida.' };
  }

  const qtd = Math.round(input.parcelas);
  if (!Number.isInteger(qtd) || qtd < 1 || qtd > MAX_PARCELAS_CREDITO) {
    return { ok: false, erro: `Parcelas deve estar entre 1 e ${MAX_PARCELAS_CREDITO}.` };
  }

  const valRes = validarValorCompraPositivoCents(input.valorTexto);
  if (!valRes.ok) return valRes;

  const totalCents = input.modoValor === 'total' ? valRes.valor : valRes.valor * qtd;
  const parcelasCents =
    input.modoValor === 'total'
      ? splitCents(totalCents, qtd)
      : Array.from({ length: qtd }, () => valRes.valor);

  const ts = opts.timestamp ?? Date.now();
  const grupoId =
    qtd > 1
      ? (opts.grupoId ?? `${ts.toString(36)}-${Math.random().toString(36).slice(2, 7)}`)
      : null;

  const tags = aplicarCartaoNasTags(input.tagsExtras ?? [], cartaoNome);
  const sufixo = grupoId ?? Math.random().toString(36).slice(2, 7);

  const transacoes: Transaction[] = parcelasCents.map((cents, idx) => ({
    id: `${opts.contaId}-cc-${ts}-${sufixo}-${idx}`,
    tipo: 'despesa',
    valor: toReais(cents),
    data: adicionarMesesPreservandoDia(dataCompra, idx),
    local: descricao,
    categoria,
    tags: [...tags],
    metodoPagamento: 'Cartão de Crédito',
    ...(qtd > 1
      ? {
          parcelaInfo: `${idx + 1}/${qtd}`,
          parcelaNumero: idx + 1,
          parcelaTotal: qtd,
        }
      : {}),
    ...(grupoId ? { grupoCompraId: grupoId } : {}),
    ...(input.cartaoId ? { cartaoId: input.cartaoId } : {}),
    origem: 'manual',
    responsavel,
    pendenteSync: false,
  }));

  return { ok: true, valor: transacoes };
}

/** Extrai `{ atual, total }` de `parcelaInfo` no formato `"3/10"`. */
export function parseParcelaInfo(
  parcelaInfo?: string
): { atual: number; total: number } | null {
  if (!parcelaInfo) return null;
  const m = parcelaInfo.match(/(\d+)\s*\/\s*(\d+)/);
  if (!m) return null;
  const atual = Number(m[1]);
  const total = Number(m[2]);
  if (!Number.isInteger(atual) || !Number.isInteger(total) || total < 1) return null;
  return { atual, total };
}

/** Retorna todas as transações irmãs de um mesmo grupo (`grupoCompraId` ou tag legada `#compra:<id>`), ordenadas. */
export function obterParcelasDoGrupo(
  transacoes: readonly Transaction[],
  alvo: Transaction
): Transaction[] {
  const grupoId = obterGrupoCompraId(alvo);
  if (!grupoId) return [alvo];

  return transacoes
    .filter((t) => obterGrupoCompraId(t) === grupoId)
    .sort((a, b) => {
      const pa = a.parcelaNumero ?? parseParcelaInfo(a.parcelaInfo)?.atual ?? 0;
      const pb = b.parcelaNumero ?? parseParcelaInfo(b.parcelaInfo)?.atual ?? 0;
      if (pa !== pb) return pa - pb;
      return a.data.localeCompare(b.data);
    });
}

/** Seleciona os IDs afetados por uma ação de edição/exclusão conforme o escopo escolhido. */
export function selecionarIdsPorEscopo(
  transacoes: readonly Transaction[],
  alvo: Transaction,
  escopo: EscopoParcela
): string[] {
  if (escopo === 'unica') return [alvo.id];

  const irmas = obterParcelasDoGrupo(transacoes, alvo);
  if (escopo === 'todas') {
    return irmas.map((t) => t.id);
  }

  // 'seguintes': a parcela atual e todas as posteriores do mesmo grupo
  const numAlvo = alvo.parcelaNumero ?? parseParcelaInfo(alvo.parcelaInfo)?.atual;
  return irmas
    .filter((t) => {
      if (t.id === alvo.id) return true;
      const numT = t.parcelaNumero ?? parseParcelaInfo(t.parcelaInfo)?.atual;
      if (numAlvo !== undefined && numT !== undefined) {
        return numT >= numAlvo;
      }
      return t.data >= alvo.data;
    })
    .map((t) => t.id);
}

export interface EdicaoParcelaPatch {
  local?: string;
  categoria?: string;
  responsavel?: string;
  valor?: number;
  data?: string;
  cartaoNome?: string | null;
  cartaoId?: string | null;
  tagsVisiveis?: string[];
}

/**
 * Produz a lista de transações modificadas ao editar uma parcela com escopo
 * (`'unica'`, `'seguintes'` ou `'todas'`).
 * - No escopo `'unica'`, atualiza todos os campos inclusive `data`.
 * - Nos escopos `'seguintes'` e `'todas'`, preserva a data de cada parcela e seu `parcelaInfo`
 *   e propaga descrição, categoria, responsável, valor e cartão.
 */
export function montarTransacoesEditadasPorEscopo(
  transacoes: readonly Transaction[],
  alvo: Transaction,
  escopo: EscopoParcela,
  patch: EdicaoParcelaPatch
): Transaction[] {
  const idsAfetados = new Set(selecionarIdsPorEscopo(transacoes, alvo, escopo));
  const modificadas: Transaction[] = [];

  for (const t of transacoes) {
    if (!idsAfetados.has(t.id)) continue;

    const grupoAtual = obterGrupoCompraId(t);
    let novasTags = patch.tagsVisiveis !== undefined ? [...patch.tagsVisiveis] : [...t.tags];

    const cartaoFinal =
      patch.cartaoNome !== undefined
        ? patch.cartaoNome
        : extrairCartaoDaTransacao(t.tags);

    novasTags = aplicarCartaoNasTags(novasTags, cartaoFinal);

    modificadas.push({
      ...t,
      local: patch.local !== undefined ? patch.local : t.local,
      categoria: patch.categoria !== undefined ? patch.categoria : t.categoria,
      responsavel: patch.responsavel !== undefined ? patch.responsavel : t.responsavel,
      valor: patch.valor !== undefined ? patch.valor : t.valor,
      data: escopo === 'unica' && patch.data !== undefined ? patch.data : t.data,
      tags: novasTags,
      ...(grupoAtual ? { grupoCompraId: grupoAtual } : {}),
      ...(patch.cartaoId !== undefined
        ? { cartaoId: patch.cartaoId ?? undefined }
        : {}),
      pendenteSync: false,
    });
  }

  return modificadas;
}

function toISO(dt: Date): string {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

/** Formata intervalo do ciclo no formato legível "11/nov a 10/dez" (com ano se cruzar o ano). */
export function formatarRotuloCiclo(inicioISO: string, fimISO: string): string {
  const [y1, m1, d1] = inicioISO.split('-').map(Number);
  const [y2, m2, d2] = fimISO.split('-').map(Number);
  const mes1 = (MESES_CURTOS[(m1 || 1) - 1] ?? '').toLowerCase();
  const mes2 = (MESES_CURTOS[(m2 || 1) - 1] ?? '').toLowerCase();
  const cruzaAno = y1 !== y2;

  const p1 = `${String(d1).padStart(2, '0')}/${mes1}${cruzaAno ? `/${String(y1).slice(2)}` : ''}`;
  const p2 = `${String(d2).padStart(2, '0')}/${mes2}${cruzaAno ? `/${String(y2).slice(2)}` : ''}`;
  return `${p1} a ${p2}`;
}

/**
 * Calcula um ciclo específico de cartão pelo mês/ano do fechamento (1..12).
 * Ex.: `diaFechamento = 10`, fechamento em `2026-01` → `2025-12-11` a `2026-01-10`.
 */
export function calcularCicloPorFechamento(
  card: CreditCard,
  transacoes: readonly Transaction[],
  anoFechamento: number,
  mesFechamento: number
): CicloFechadoInfo {
  const closing = Math.min(28, Math.max(1, card.diaFechamento || 10));
  const inicio = new Date(anoFechamento, mesFechamento - 2, closing + 1);
  const fim = new Date(anoFechamento, mesFechamento - 1, closing);

  const inicioISO = toISO(inicio);
  const fimISO = toISO(fim);

  const nomeNorm = normalizarTextoBusca(card.nome);
  const transacoesCiclo = transacoes.filter((t) => {
    if (t.tipo !== 'despesa' || t.metodoPagamento !== 'Cartão de Crédito') return false;
    if (t.data < inicioISO || t.data > fimISO) return false;
    if (t.cartaoId) return t.cartaoId === card.id;
    const cartaoTag = extrairCartaoDaTransacao(t.tags);
    return Boolean(cartaoTag && normalizarTextoBusca(cartaoTag) === nomeNorm);
  });

  const lancadoCents = sumCents(transacoesCiclo.map((t) => toCents(t.valor)));

  return {
    inicioISO,
    fimISO,
    rotulo: formatarRotuloCiclo(inicioISO, fimISO),
    lancadoCents,
    transacoesCiclo,
  };
}

/**
 * Calcula o ciclo fechado imediatamente anterior à `refDate`:
 * - Se `dia > diaFechamento`, o fechamento do mês atual já ocorreu → ciclo fechado em `(y, m)`.
 * - Se `dia <= diaFechamento`, o ciclo atual ainda está aberto → ciclo fechado em `(y, m - 1)` (cruza o ano em janeiro).
 */
export function calcularCicloFechadoAnterior(
  card: CreditCard,
  transacoes: readonly Transaction[],
  refDate: Date = new Date()
): CicloFechadoInfo {
  const closing = Math.min(28, Math.max(1, card.diaFechamento || 10));
  const y = refDate.getFullYear();
  const m = refDate.getMonth() + 1; // 1..12
  const d = refDate.getDate();

  if (d > closing) {
    return calcularCicloPorFechamento(card, transacoes, y, m);
  }
  const mesAnt = new Date(y, m - 2, 1);
  return calcularCicloPorFechamento(
    card,
    transacoes,
    mesAnt.getFullYear(),
    mesAnt.getMonth() + 1
  );
}

/** Compara total lançado no ciclo com o total informado da fatura (em centavos inteiros). */
export function conferirFaturaCiclo(
  lancadoCents: number,
  totalInformadoCents: number
): ResultadoConferenciaFatura {
  const lancado = Math.round(lancadoCents);
  const informado = Math.round(totalInformadoCents);
  const diferencaCents = informado - lancado;

  const status: StatusConferenciaFatura =
    diferencaCents === 0 ? 'conferido' : diferencaCents > 0 ? 'faltando' : 'excedendo';

  return {
    lancadoCents: lancado,
    totalInformadoCents: informado,
    diferencaCents,
    status,
  };
}

/** Normaliza um `CreditCard` garantindo compatibilidade com cartões antigos sem `diaVencimento`. */
export function normalizarCartao(raw: CreditCard): CreditCard {
  const diaFechamento = Math.min(28, Math.max(1, Math.round(Number(raw.diaFechamento) || 10)));
  const vencNum =
    raw.diaVencimento !== undefined && raw.diaVencimento !== null
      ? Math.round(Number(raw.diaVencimento))
      : undefined;
  const diaVencimento =
    vencNum !== undefined && Number.isFinite(vencNum) && vencNum >= 1 && vencNum <= 31
      ? vencNum
      : undefined;

  return {
    id: String(raw.id),
    nome: String(raw.nome).trim(),
    diaFechamento,
    ...(diaVencimento !== undefined ? { diaVencimento } : {}),
    limite: Number(raw.limite) || 0,
    ...(raw.favorito !== undefined ? { favorito: Boolean(raw.favorito) } : {}),
    ...(raw.responsavel ? { responsavel: String(raw.responsavel) } : {}),
    ...(raw.ativo !== undefined ? { ativo: Boolean(raw.ativo) } : {}),
  };
}

/** Upsert de total de fatura informado por `(cartaoId, cicloFim)`. */
export function upsertFaturaTotal(
  lista: readonly FaturaCartaoTotal[],
  novo: FaturaCartaoTotal
): FaturaCartaoTotal[] {
  const existe = lista.some(
    (f) => f.cartaoId === novo.cartaoId && f.cicloFim === novo.cicloFim
  );
  if (existe) {
    return lista.map((f) =>
      f.cartaoId === novo.cartaoId && f.cicloFim === novo.cicloFim ? novo : f
    );
  }
  return [...lista, novo];
}

export function removerFaturaTotal(
  lista: readonly FaturaCartaoTotal[],
  cartaoId: string,
  cicloFim: string
): FaturaCartaoTotal[] {
  return lista.filter((f) => !(f.cartaoId === cartaoId && f.cicloFim === cicloFim));
}
