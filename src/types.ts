import { sumCents, toCents, toReais } from './lib/money';

export type TransactionType =
  | 'despesa'
  | 'receita'
  | 'poupanca'
  | 'resgate_poupanca'
  | 'transferencia_interna';

export type TransactionOrigin =
  | 'manual'
  | 'importacao_extrato'
  | 'importacao_fatura'
  | 'sistema';

export type PaymentMethod = 'Pix/Débito' | 'Cartão de Crédito' | 'Dinheiro';

export type PrimaryTab = 'home' | 'extrato' | 'metas' | 'analise';
export type ExtratoSubTab = 'lancamentos' | 'notas';
export type MetasSubTab = 'poupanca' | 'enxoval' | 'orcamentos';
export type AnaliseSubTab = 'resumo' | 'parcelas' | 'cartoes';

export type PrioridadeItem = 'Alta' | 'Média' | 'Baixa';

export interface Transaction {
  id: string;
  tipo: TransactionType;
  valor: number;
  data: string; // YYYY-MM-DD
  local: string;
  categoria: string;
  tags: string[];
  metodoPagamento: PaymentMethod;
  parcelaInfo?: string;
  responsavel: string;
  pendenteSync?: boolean;
  /** Colunas do schema migrado (`migracao-banco-v1.sql`) — opcionais para compatibilidade com dados antigos. */
  descricaoOriginal?: string;
  origem?: TransactionOrigin;
  cartaoId?: string;
  grupoCompraId?: string;
  parcelaNumero?: number;
  parcelaTotal?: number;
  /** Data de fechamento do ciclo da fatura (`YYYY-MM-DD`). */
  cicloFatura?: string;
  /** Hash único por `conta_id` para deduplicação de importação. */
  importHash?: string;
}

export interface CreditCard {
  id: string;
  nome: string;
  diaFechamento: number; // 1..28
  /** Dia de vencimento da fatura (opcional, 1..31; cartões antigos sem este campo continuam válidos). */
  diaVencimento?: number;
  limite: number;
  favorito?: boolean;
  responsavel?: string;
  ativo?: boolean;
}

export interface FaturaCartaoTotal {
  cartaoId: string;
  /** Data de fechamento do ciclo (YYYY-MM-DD). */
  cicloFim: string;
  /** Total da fatura informado pelo usuário em centavos inteiros. */
  totalFaturaCents: number;
  atualizadoEm: string; // ISO
}

export interface SavingsGoal {
  id: string;
  nome: string;
  meta: number;
  guardado: number;
  prazo: string; // Ex: "Dez/2026" ou "Sem prazo"
}

export interface EnxovalItem {
  id: string;
  comodo: string;
  item: string;
  quantidade: number;
  valor: number;
  prioridade: PrioridadeItem;
  observacao: string;
  comprado: boolean;
}

export interface ObservacaoMes {
  id: string;
  mes: string; // YYYY-MM
  autor: string;
  titulo: string;
  texto: string;
  valor?: number;
  resolvido: boolean;
  dataCriacao: string; // YYYY-MM-DD
}

export interface CategoryBudget {
  categoria: string;
  /** Limite conjunto. Quando houver limites individuais, é SEMPRE a soma deles. */
  limite: number;
  /** Limites individuais por pessoa (chave = mesmo identificador usado em `responsavel`). */
  limitesPorPessoa?: Record<string, number>;
}

export interface SaldoFinalBancoMes {
  id: string;
  conta_id: string;
  mes: string;
  banco: string;
  dataUltimoDia: string; // YYYY-MM-DD
  saldoFinal: number;
  responsavel: string;
  /** Origem do saldo (`manual` ao digitar, `importacao` ao importar extrato). */
  origem?: 'manual' | 'importacao';
}

export const COMODOS_PADRAO = [
  'Cozinha',
  'Quarto',
  'Sala',
  'Banheiro',
  'Lavanderia / Área de Serviço',
  'Outros',
];

export const CATEGORIAS_DESPESA = [
  'Comida',
  'Lazer',
  'Transporte',
  'Contas Fixas',
  'Casa/Casamento',
  'Compras',
  'Saúde',
  'Cartão (não detalhado)',
  'Outros',
];

export const CATEGORIAS_RECEITA = [
  'Salário',
  'Freelance',
  'Rendimentos',
  'Reembolso/Pix',
  'Outros',
];

export const CATEGORIAS_POUPANCA = [
  'Reserva de Emergência',
  'Casamento / Casa',
  'Investimentos',
  'Meta Pessoal',
];

export const CATEGORIAS_RESGATE = [
  'Emergência / Imprevisto',
  'Compra para Casa / Enxoval',
  'Pagamento de Conta',
  'Uso Pessoal',
  'Outros',
];

export const CATEGORIAS_TRANSFERENCIA = [
  'Transferência entre Contas',
  'Movimentação Interna',
  'Pagamento de Fatura Própria',
];

export const TODAS_CATEGORIAS = Array.from(
  new Set([
    ...CATEGORIAS_DESPESA,
    ...CATEGORIAS_RECEITA,
    ...CATEGORIAS_POUPANCA,
    ...CATEGORIAS_RESGATE,
    ...CATEGORIAS_TRANSFERENCIA,
  ])
);

export const ORCAMENTOS_INICIAIS: CategoryBudget[] = [
  { categoria: 'Comida', limite: 800 },
  { categoria: 'Lazer', limite: 450 },
  { categoria: 'Casa/Casamento', limite: 600 },
  { categoria: 'Transporte', limite: 300 },
  { categoria: 'Contas Fixas', limite: 700 },
  { categoria: 'Compras', limite: 400 },
  { categoria: 'Saúde', limite: 250 },
  { categoria: 'Outros', limite: 200 },
];

export const CORES_CATEGORIA: Record<string, string> = {
  Comida: '#FF4D0D',
  Lazer: '#8B5CF6',
  Transporte: '#0EA5E9',
  'Contas Fixas': '#F59E0B',
  'Casa/Casamento': '#EC4899',
  Compras: '#6366F1',
  Saúde: '#16A34A',
  'Cartão (não detalhado)': '#D97706',
  Outros: '#64748B',
};

export const CORES_GRAFICO = [
  '#FF4D0D',
  '#16A34A',
  '#0EA5E9',
  '#8B5CF6',
  '#F59E0B',
  '#EC4899',
  '#6366F1',
  '#14B8A6',
];

export const MESES_CURTOS = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

// --- HELPERS DE CARTÃO E GRUPO DE COMPRA VIA TAGS (COMPATÍVEL COM SCHEMA SUPABASE EXISTENTE) ---
const CARD_TAG_PREFIX = '#cartao:';
const PURCHASE_GROUP_TAG_PREFIX = '#compra:';

export const extrairCartaoDaTransacao = (tags: string[]): string | null => {
  const tag = tags.find((t) => t.toLowerCase().startsWith(CARD_TAG_PREFIX));
  if (!tag) return null;
  return tag.slice(CARD_TAG_PREFIX.length).trim() || null;
};

export const extrairGrupoCompraDaTransacao = (tags: string[]): string | null => {
  const tag = tags.find((t) => t.toLowerCase().startsWith(PURCHASE_GROUP_TAG_PREFIX));
  if (!tag) return null;
  return tag.slice(PURCHASE_GROUP_TAG_PREFIX.length).trim() || null;
};

export const obterTagsVisiveis = (tags: string[]): string[] =>
  tags.filter((t) => {
    const lower = t.toLowerCase();
    return !lower.startsWith(CARD_TAG_PREFIX) && !lower.startsWith(PURCHASE_GROUP_TAG_PREFIX);
  });

export const aplicarCartaoNasTags = (tags: string[], nomeCartao?: string | null): string[] => {
  const semCartao = tags.filter((t) => !t.toLowerCase().startsWith(CARD_TAG_PREFIX));
  if (nomeCartao && nomeCartao.trim()) {
    return [`${CARD_TAG_PREFIX}${nomeCartao.trim()}`, ...semCartao];
  }
  return semCartao;
};

export const aplicarGrupoCompraNasTags = (tags: string[], grupoId?: string | null): string[] => {
  const semGrupo = tags.filter((t) => !t.toLowerCase().startsWith(PURCHASE_GROUP_TAG_PREFIX));
  if (grupoId && grupoId.trim()) {
    return [...semGrupo, `${PURCHASE_GROUP_TAG_PREFIX}${grupoId.trim()}`];
  }
  return semGrupo;
};

/**
 * Obtém o identificador de grupo de compra parcelada preferindo a coluna `grupoCompraId`
 * e fazendo fallback para a tag legada `#compra:<id>`.
 */
export const obterGrupoCompraId = (
  t: Pick<Transaction, 'grupoCompraId' | 'tags'>
): string | null => {
  if (t.grupoCompraId && t.grupoCompraId.trim()) return t.grupoCompraId.trim();
  return extrairGrupoCompraDaTransacao(t.tags);
};

// --- CICLO DE CARTÃO DE CRÉDITO ---
export interface CardCycleInfo {
  inicioISO: string;
  fimISO: string;
  diasRestantes: number;
  gastoCiclo: number;
}

export const calcularCicloCartao = (
  card: CreditCard,
  transacoes: Transaction[],
  refDate: Date = new Date()
): CardCycleInfo => {
  const closing = Math.min(28, Math.max(1, card.diaFechamento || 10));
  const y = refDate.getFullYear();
  const m = refDate.getMonth(); // 0..11
  const d = refDate.getDate();

  let inicio: Date;
  let fim: Date;

  if (d <= closing) {
    inicio = new Date(y, m - 1, closing + 1);
    fim = new Date(y, m, closing);
  } else {
    inicio = new Date(y, m, closing + 1);
    fim = new Date(y, m + 1, closing);
  }

  const toISO = (dt: Date) =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
      dt.getDate()
    ).padStart(2, '0')}`;

  const inicioISO = toISO(inicio);
  const fimISO = toISO(fim);

  const hojeMidnight = new Date(y, m, d).getTime();
  const fimMidnight = new Date(fim.getFullYear(), fim.getMonth(), fim.getDate()).getTime();
  const diasRestantes = Math.max(0, Math.round((fimMidnight - hojeMidnight) / (1000 * 60 * 60 * 24)));

  const nomeNorm = normalizarTextoBusca(card.nome);
  const gastoCiclo = toReais(
    sumCents(
      transacoes
        .filter((t) => {
          if (t.tipo !== 'despesa' || t.metodoPagamento !== 'Cartão de Crédito') return false;
          if (t.data < inicioISO || t.data > fimISO) return false;
          if (t.cartaoId) return t.cartaoId === card.id;
          const cartaoTag = extrairCartaoDaTransacao(t.tags);
          if (cartaoTag) return normalizarTextoBusca(cartaoTag) === nomeNorm;
          return false;
        })
        .map((t) => toCents(t.valor))
    )
  );

  return { inicioISO, fimISO, diasRestantes, gastoCiclo };
};

// --- FORMATADORES ---
export const obterDataHojeLocal = () => {
  const hoje = new Date();
  const ano = hoje.getFullYear();
  const mes = String(hoje.getMonth() + 1).padStart(2, '0');
  const dia = String(hoje.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
};

export const obterMesAtualLocal = () => obterDataHojeLocal().slice(0, 7);

export const formatarMoeda = (valor: number) =>
  valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const separarMoeda = (valor: number): { inteiro: string; centavos: string } => {
  const formatado = formatarMoeda(valor);
  const idx = formatado.lastIndexOf(',');
  if (idx === -1) return { inteiro: formatado, centavos: '' };
  return {
    inteiro: formatado.slice(0, idx),
    centavos: formatado.slice(idx),
  };
};

export const formatarDataBR = (dataISO: string) => {
  const partes = dataISO.split('-');
  if (partes.length !== 3) return dataISO;
  return `${partes[2]}/${partes[1]}/${partes[0]}`;
};

export const formatarDataCurta = (dataISO: string) => {
  const partes = dataISO.split('-');
  if (partes.length !== 3) return dataISO;
  const hoje = obterDataHojeLocal();
  if (dataISO === hoje) return 'Hoje';
  const [ano, mes, dia] = partes.map(Number);
  const ontem = new Date();
  ontem.setDate(ontem.getDate() - 1);
  const ontemISO = `${ontem.getFullYear()}-${String(ontem.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(ontem.getDate()).padStart(2, '0')}`;
  if (dataISO === ontemISO) return 'Ontem';
  const mesCurto = MESES_CURTOS[(mes || 1) - 1] || '';
  return `${String(dia).padStart(2, '0')} ${mesCurto.toLowerCase()}${
    ano !== new Date().getFullYear() ? ` ${ano}` : ''
  }`;
};

export const nomeMesAno = (anoMes: string) => {
  const [ano, mes] = anoMes.split('-').map(Number);
  const data = new Date(ano, mes - 1, 1);
  const nome = data.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return nome.charAt(0).toUpperCase() + nome.slice(1);
};

export const normalizarTextoBusca = (str: string) =>
  str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

export const obterCategoriasPorTipo = (tipo: TransactionType): string[] => {
  switch (tipo) {
    case 'despesa':
      return CATEGORIAS_DESPESA;
    case 'receita':
      return CATEGORIAS_RECEITA;
    case 'poupanca':
      return CATEGORIAS_POUPANCA;
    case 'resgate_poupanca':
      return CATEGORIAS_RESGATE;
    case 'transferencia_interna':
      return CATEGORIAS_TRANSFERENCIA;
  }
};

export const sugerirCategoriaPorDescricao = (
  desc: string,
  tipo: TransactionType
): string | null => {
  const t = normalizarTextoBusca(desc);
  if (!t || t.length < 2) return null;

  if (tipo === 'receita') {
    if (
      t.includes('salario') ||
      t.includes('pagamento') ||
      t.includes('remuneracao') ||
      t.includes('adiantamento')
    ) {
      return 'Salário';
    }
    if (
      t.includes('rendimento') ||
      t.includes('dividendo') ||
      t.includes('cdb') ||
      t.includes('juros')
    ) {
      return 'Rendimentos';
    }
    if (t.includes('freela') || t.includes('projeto') || t.includes('servico')) {
      return 'Freelance';
    }
    if (t.includes('pix') || t.includes('reembolso') || t.includes('estorno')) {
      return 'Reembolso/Pix';
    }
    return null;
  }

  if (tipo === 'poupanca') {
    if (
      t.includes('casamento') ||
      t.includes('casa') ||
      t.includes('apto') ||
      t.includes('enxoval')
    ) {
      return 'Casamento / Casa';
    }
    if (
      t.includes('cdb') ||
      t.includes('acao') ||
      t.includes('tesouro') ||
      t.includes('invest')
    ) {
      return 'Investimentos';
    }
    return null;
  }

  if (tipo === 'resgate_poupanca') {
    if (
      t.includes('casa') ||
      t.includes('enxoval') ||
      t.includes('geladeira') ||
      t.includes('fogao') ||
      t.includes('moveis')
    ) {
      return 'Compra para Casa / Enxoval';
    }
    if (t.includes('fatura') || t.includes('conta') || t.includes('boleto')) {
      return 'Pagamento de Conta';
    }
    if (t.includes('emergencia') || t.includes('medico') || t.includes('imprevisto')) {
      return 'Emergência / Imprevisto';
    }
    return null;
  }

  if (tipo !== 'despesa') return null;

  if (
    t.includes('uber') ||
    /\b99\b|99app|99pop|99taxi/.test(t) ||
    t.includes('onibus') ||
    /\bvan\b/.test(t) ||
    t.includes('motta') ||
    t.includes('fretamento') ||
    t.includes('buson') ||
    t.includes('pedagio') ||
    t.includes('combustivel') ||
    t.includes('gasolina') ||
    t.includes('etanol') ||
    /\bposto\b/.test(t) ||
    t.includes('estacionamento') ||
    t.includes('zona azul') ||
    t.includes('metro')
  ) {
    return 'Transporte';
  }

  if (
    t.includes('ifood') ||
    t.includes('ifd*') ||
    t.includes('mercado') ||
    t.includes('merca') ||
    t.includes('supermercado') ||
    t.includes('padaria') ||
    t.includes('lanche') ||
    t.includes('restaurante') ||
    t.includes('onosso') ||
    t.includes('burger') ||
    t.includes('mc donalds') ||
    t.includes('mcdonalds') ||
    t.includes('bk') ||
    t.includes('sushi') ||
    t.includes('esfiha') ||
    t.includes('ponto da esfiha') ||
    t.includes('pizza') ||
    t.includes('acai') ||
    t.includes('sorvete') ||
    t.includes('gelo mel') ||
    t.includes('doceria') ||
    t.includes('cantina') ||
    t.includes('atacadao') ||
    t.includes('assai') ||
    t.includes('hortifruti') ||
    t.includes('acougue') ||
    t.includes('cafe') ||
    t.includes('cafeteria') ||
    t.includes('almoco') ||
    t.includes('jantar')
  ) {
    return 'Comida';
  }

  if (
    t.includes('enxoval') ||
    t.includes('casamento') ||
    t.includes('geladeira') ||
    t.includes('fogao') ||
    t.includes('microondas') ||
    t.includes('sofa') ||
    t.includes('colchao') ||
    t.includes('panela') ||
    t.includes('reforma') ||
    t.includes('obra') ||
    t.includes('leroy') ||
    t.includes('tokstok') ||
    t.includes('madeiramadeira') ||
    t.includes('camicado')
  ) {
    return 'Casa/Casamento';
  }

  if (
    t.includes('faculdade') ||
    t.includes('claro') ||
    t.includes('vivo') ||
    t.includes('tim') ||
    t.includes('telecom') ||
    t.includes('impacto') ||
    t.includes('internet') ||
    t.includes('energia') ||
    t.includes('elektro') ||
    t.includes('cpfl') ||
    t.includes('enel') ||
    t.includes('sabesp') ||
    t.includes('agua') ||
    t.includes('aluguel') ||
    t.includes('condominio') ||
    t.includes('fatura') ||
    t.includes('cartao') ||
    t.includes('boleto') ||
    /\bseguro\b/.test(t) ||
    t.includes('iof') ||
    t.includes('juros limite')
  ) {
    return 'Contas Fixas';
  }

  if (
    t.includes('farmacia') ||
    t.includes('drogaria') ||
    t.includes('droga') ||
    t.includes('medico') ||
    t.includes('consulta') ||
    t.includes('exame') ||
    t.includes('dentista') ||
    t.includes('psicolog') ||
    t.includes('terapia') ||
    t.includes('otica') ||
    t.includes('remedio') ||
    t.includes('academia')
  ) {
    return 'Saúde';
  }

  if (
    t.includes('cinema') ||
    t.includes('spotify') ||
    t.includes('netflix') ||
    t.includes('steam') ||
    t.includes('nuuvem') ||
    t.includes('playstation') ||
    t.includes('jogo') ||
    t.includes('ingresso') ||
    t.includes('bar') ||
    t.includes('festa') ||
    t.includes('futebol') ||
    t.includes('viagem') ||
    t.includes('passeio') ||
    t.includes('hotel')
  ) {
    return 'Lazer';
  }

  if (
    t.includes('shopee') ||
    t.includes('amazon') ||
    t.includes('mercado livre') ||
    t.includes('mercadolivre') ||
    t.includes('shein') ||
    t.includes('magalu') ||
    t.includes('1a99') ||
    t.includes('cea') ||
    t.includes('renner') ||
    t.includes('riachuelo') ||
    t.includes('roupa') ||
    t.includes('presente') ||
    t.includes('barbeiro') ||
    t.includes('cabeleireiro') ||
    t.includes('salao') ||
    t.includes('perfume') ||
    t.includes('cosmetico')
  ) {
    return 'Compras';
  }

  return null;
};
