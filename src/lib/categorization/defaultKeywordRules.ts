/**
 * Regras padrão de categorização por palavra-chave migradas de
 * `sugerirCategoriaPorDescricao` (`src/types.ts`) para formato declarativo de dados.
 */
import type { TransactionType } from '../../types';

export interface KeywordRule {
  type: TransactionType;
  category: string;
  keywords: readonly string[];
  regexes?: readonly RegExp[];
}

export const DEFAULT_KEYWORD_RULES: readonly KeywordRule[] = [
  // --- RECEITAS ---
  {
    type: 'receita',
    category: 'Salário',
    keywords: ['salario', 'pagamento', 'remuneracao', 'adiantamento'],
  },
  {
    type: 'receita',
    category: 'Rendimentos',
    keywords: ['rendimento', 'dividendo', 'cdb', 'juros'],
  },
  {
    type: 'receita',
    category: 'Freelance',
    keywords: ['freela', 'projeto', 'servico'],
  },
  {
    type: 'receita',
    category: 'Reembolso/Pix',
    keywords: ['pix', 'reembolso', 'estorno'],
  },

  // --- POUPANÇA ---
  {
    type: 'poupanca',
    category: 'Casamento / Casa',
    keywords: ['casamento', 'casa', 'apto', 'enxoval'],
  },
  {
    type: 'poupanca',
    category: 'Investimentos',
    keywords: ['cdb', 'acao', 'tesouro', 'invest'],
  },

  // --- RESGATE DE POUPANÇA ---
  {
    type: 'resgate_poupanca',
    category: 'Compra para Casa / Enxoval',
    keywords: ['casa', 'enxoval', 'geladeira', 'fogao', 'moveis'],
  },
  {
    type: 'resgate_poupanca',
    category: 'Pagamento de Conta',
    keywords: ['fatura', 'conta', 'boleto'],
  },
  {
    type: 'resgate_poupanca',
    category: 'Emergência / Imprevisto',
    keywords: ['emergencia', 'medico', 'imprevisto'],
  },

  // --- DESPESAS ---
  {
    type: 'despesa',
    category: 'Transporte',
    keywords: [
      'uber',
      'onibus',
      'motta',
      'fretamento',
      'buson',
      'pedagio',
      'combustivel',
      'gasolina',
      'etanol',
      'estacionamento',
      'zona azul',
      'metro',
    ],
    regexes: [/\b99\b|99app|99pop|99taxi/, /\bvan\b/, /\bposto\b/],
  },
  {
    type: 'despesa',
    category: 'Comida',
    keywords: [
      'ifood',
      'ifd*',
      'mercado',
      'merca',
      'supermercado',
      'padaria',
      'lanche',
      'restaurante',
      'onosso',
      'burger',
      'mc donalds',
      'mcdonalds',
      'bk',
      'sushi',
      'esfiha',
      'ponto da esfiha',
      'pizza',
      'acai',
      'sorvete',
      'gelo mel',
      'doceria',
      'cantina',
      'atacadao',
      'assai',
      'hortifruti',
      'acougue',
      'cafe',
      'cafeteria',
      'almoco',
      'jantar',
    ],
  },
  {
    type: 'despesa',
    category: 'Casa/Casamento',
    keywords: [
      'enxoval',
      'casamento',
      'geladeira',
      'fogao',
      'microondas',
      'sofa',
      'colchao',
      'panela',
      'reforma',
      'obra',
      'leroy',
      'tokstok',
      'madeiramadeira',
      'camicado',
    ],
  },
  {
    type: 'despesa',
    category: 'Contas Fixas',
    keywords: [
      'faculdade',
      'claro',
      'vivo',
      'tim',
      'telecom',
      'impacto',
      'internet',
      'energia',
      'elektro',
      'cpfl',
      'enel',
      'sabesp',
      'agua',
      'aluguel',
      'condominio',
      'fatura',
      'cartao',
      'boleto',
      'iof',
      'juros limite',
    ],
    regexes: [/\bseguro\b/],
  },
  {
    type: 'despesa',
    category: 'Saúde',
    keywords: [
      'farmacia',
      'drogaria',
      'droga',
      'medico',
      'consulta',
      'exame',
      'dentista',
      'psicolog',
      'terapia',
      'otica',
      'remedio',
      'academia',
    ],
  },
  {
    type: 'despesa',
    category: 'Lazer',
    keywords: [
      'cinema',
      'spotify',
      'netflix',
      'steam',
      'nuuvem',
      'playstation',
      'jogo',
      'ingresso',
      'bar',
      'festa',
      'futebol',
      'viagem',
      'passeio',
      'hotel',
    ],
  },
  {
    type: 'despesa',
    category: 'Compras',
    keywords: [
      'shopee',
      'amazon',
      'mercado livre',
      'mercadolivre',
      'shein',
      'magalu',
      '1a99',
      'cea',
      'renner',
      'riachuelo',
      'roupa',
      'presente',
      'barbeiro',
      'cabeleireiro',
      'salao',
      'perfume',
      'cosmetico',
    ],
  },
];

/** Busca a primeira regra padrão de palavra-chave que casa com o texto normalizado e tipo. */
export function matchDefaultKeywordRule(
  normalizedText: string,
  type: TransactionType
): { category: string; matchedKeyword: string } | null {
  if (!normalizedText || normalizedText.length < 2) return null;

  for (const rule of DEFAULT_KEYWORD_RULES) {
    if (rule.type !== type) continue;

    for (const kw of rule.keywords) {
      if (normalizedText.includes(kw)) {
        return { category: rule.category, matchedKeyword: kw };
      }
    }
    if (rule.regexes) {
      for (const re of rule.regexes) {
        if (re.test(normalizedText)) {
          return { category: rule.category, matchedKeyword: re.source };
        }
      }
    }
  }

  return null;
}
