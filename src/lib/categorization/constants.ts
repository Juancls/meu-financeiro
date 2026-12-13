/**
 * Constantes configuráveis da normalização de descrições (Fase 7.1).
 * Mantenha os prefixos ordenados do mais específico (mais longo) para o mais genérico.
 */

/** Prefixos de operação bancária removidos na normalização (mantendo `ifood` e `uber`). */
export const OPERATION_PREFIXES: readonly RegExp[] = [
  /^pagamento\s+de\s+pix\s+qr\s+code\b[\s:-]*/i,
  /^recebimento\s+de\s+pix\s+qr\s+code\b[\s:-]*/i,
  /^pagamento\s+de\s+pix\s+qr\b[\s:-]*/i,
  /^recebimento\s+de\s+pix\s+qr\b[\s:-]*/i,
  /^pix\s+qr\s+code\b[\s:-]*/i,
  /^pix\s+qrs\b[\s:-]*/i,
  /^pix\s+enviado\b[\s:-]*/i,
  /^pix\s+recebido\b[\s:-]*/i,
  /^pix\s+transf\b[\s:-]*/i,
  /^compra\s+no\s+debito\b[\s:-]*/i,
  /^compra\s+debito\b[\s:-]*/i,
  /^compra\s+no\s+credito\b[\s:-]*/i,
  /^compra\s+cartao\b[\s:-]*/i,
  /^compra\b[\s:-]+/i,
  /^saque\s+banco\s*24h\s*:\s*/i,
  /^estorno\s+de\s+saque\b[\s:-]*/i,
  /^saque\b[\s:-]+/i,
  /^pagamento\s+de\s+boleto\b[\s:-]*/i,
  /^pagamento\s+de\s+fatura\b[\s:-]*/i,
  /^pagamento\s+de\s+imposto\b[\s:-]*/i,
  /^pagamento\s+efetuado\b[\s:-]*/i,
  /^pag\s+boleto\b[\s:-]*/i,
  /^debito\s+automatico\b[\s:-]*/i,
  /^transferencia\b[\s:-]*/i,
  /^transf\b[\s:-]+/i,
  /^ted\b[\s:-]+/i,
  /^doc\b[\s:-]+/i,
  /^pagamento\b[\s:-]+/i,
  /^salario\b[\s:-]+/i,
  /^remuneracao\s*\/\s*salario\b[\s:-]*/i,
  /^aplicacao\b[\s:-]+/i,
  /^resgate\b[\s:-]+/i,
  /^saida\b[\s:-]+/i,
  /^entrada\b[\s:-]+/i,
  /^no\s+estabelecimento\b[\s:-]*/i,
  /^cp\s*:\s*\d+\s*[-:]?\s*/i,
  /^pay\s+(?=[a-z])/i,
  /^pag\s*\*\s*/i,
  /^mp\s*\*\s*/i,
  /^pg\s*\*\s*/i,
  /^sumup\s*\*\s*/i,
  /^frogway\s*\*\s*/i,
  /^ec\s*\*\s*/i,
  /^mercpago\s*\*\s*/i,
  /^parc\s+/i,
];

/** Padrões que indicam contexto de Pix para potencial pessoa física. */
export const PERSONAL_PIX_PREFIX_REGEX =
  /^(?:pix\s+(?:enviado|recebido|transf)|recebimento\s+de\s+pix(?:\s+qr(?:\s+code)?)?|pagamento\s+de\s+pix(?:\s+qr(?:\s+code)?)?)\b/i;

/** Palavras que indicam pessoa jurídica / estabelecimento (não é Pix para pessoa física). */
export const BUSINESS_INDICATOR_WORDS = new Set([
  'ltda',
  'sa',
  'me',
  'epp',
  'eireli',
  'comercio',
  'comercial',
  'alimentos',
  'restaurante',
  'resta',
  'res',
  'mercado',
  'supermercado',
  'padaria',
  'farmacia',
  'drogaria',
  'telecomunicacoes',
  'telecom',
  'tel',
  'telefonica',
  'viagens',
  'turismo',
  'fretamento',
  'solucoes',
  'financeiras',
  'pagamentos',
  'pagseguro',
  'marketplace',
  'international',
  'nuuvem',
  'uber',
  'ifood',
  'banco',
  'inter',
  'itau',
  'distribuidora',
  'importad',
  'loja',
  'card',
  'pay2all',
  'impacto',
  'buson',
  'motta',
  'cantina',
  'esfiha',
  'cafeteria',
  'bar',
  'hotel',
  'posto',
  'clinica',
  'hospital',
  'academia',
  'faculdade',
  'escola',
  'servicos',
  'tecnologia',
  'sistemas',
  'instituicao',
  'ins',
]);

/** Siglas de UF brasileiras para remoção de cidade/UF ao final da descrição. */
export const BRAZILIAN_UFS = new Set([
  'ac', 'al', 'ap', 'am', 'ba', 'ce', 'df', 'es', 'go',
  'ma', 'mt', 'ms', 'mg', 'pa', 'pb', 'pr', 'pe', 'pi',
  'rj', 'rn', 'rs', 'ro', 'rr', 'sc', 'sp', 'se', 'to',
]);

/** Preposições/artigos mantidos em minúsculas no Title Case (exceto na 1ª palavra). */
export const LOWERCASE_DISPLAY_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'para']);

/** Quantidade máxima de palavras significativas usadas na chave `key`. */
export const MAX_KEY_WORDS = 3;

/** Limiar de correções a partir do qual o estabelecimento vira ambíguo (`autoApply = false`). */
export const OVERRIDE_THRESHOLD_DISABLE_AUTO = 2;
