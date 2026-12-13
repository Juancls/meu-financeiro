/**
 * Normalização de descrições de extratos e compras no crédito (Fase 7.1).
 * Gera uma chave estável (`key`) do estabelecimento e um nome legível (`display`).
 */
import {
  BRAZILIAN_UFS,
  BUSINESS_INDICATOR_WORDS,
  LOWERCASE_DISPLAY_WORDS,
  MAX_KEY_WORDS,
  OPERATION_PREFIXES,
  PERSONAL_PIX_PREFIX_REGEX,
} from './constants';

export interface NormalizedDescription {
  /** Chave estável (1–3 palavras significativas; inclui prefixo `pix ` p/ pessoa física). */
  key: string;
  /** Versão legível em Title Case. */
  display: string;
  /** Verdadeiro quando parece Pix para pessoa física (`autoApply` deve ser sempre `false`). */
  isPersonalPix: boolean;
}

function stripAccentsLower(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/["'“”]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toTitleCase(text: string): string {
  const words = text.split(/\s+/).filter(Boolean);
  return words
    .map((w, idx) => {
      if (idx > 0 && LOWERCASE_DISPLAY_WORDS.has(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

function removerPrefixosOperacao(texto: string): string {
  let atual = texto;
  let mudou = true;

  // Normaliza prefixo de iFood `ifd*` preservando `ifood` como estabelecimento
  atual = atual.replace(/\bifd\s*\*\s*/gi, 'ifood ');

  while (mudou) {
    mudou = false;
    for (const re of OPERATION_PREFIXES) {
      const proximo = atual.replace(re, '').trim();
      if (proximo !== atual && proximo.length > 0) {
        atual = proximo;
        mudou = true;
      }
    }
  }

  return atual;
}

function removerRuidoDatasCodigos(texto: string): string {
  let s = texto;

  // CPF e CNPJ formatados (ou sem pontos com barra/traço)
  s = s.replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, ' ');
  s = s.replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, ' ');
  // CNPJ parcial tipo "40.347.624" (comum em IFD*40.347.624)
  s = s.replace(/\b\d{2}\.\d{3}\.\d{3}\b/g, ' ');

  // Agência / conta com números ("ag 1234", "cc 12345-6", "agencia 0001")
  s = s.replace(/\b(?:agencia|ag|conta|c\/c|cc)\b\.?\s*[:.]?\s*\d[\d.-]*/gi, ' ');

  // Datas completas ou curtas, inclusive coladas no final de palavras ("LTDA18/09", "Ce20/10")
  s = s.replace(/\d{2}\/\d{2}\/\d{2,4}/g, ' ');
  s = s.replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ');
  s = s.replace(/\d{2}\/\d{2}\b/g, ' ');

  // Horas ("14:30", "14:30:59", "8h27")
  s = s.replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ');
  s = s.replace(/\b\d{1,2}h\d{2}\b/g, ' ');

  // Parcelas ("02/10", "3/12", "parc 02/10")
  s = s.replace(/\bparc(?:ela)?\.?\s*\d{1,2}\s*\/\s*\d{1,2}\b/gi, ' ');
  s = s.replace(/\b\d{1,2}\s*\/\s*\d{1,2}\b/g, ' ');

  // Códigos de conta/documento internos (ex.: "hp06", "hp01") e números longos >= 5 dígitos
  s = s.replace(/\b\d{5,}\b/g, ' ');
  s = s.replace(/\b[a-z]{1,2}\d{2,}\b/g, ' ');

  // Limpa pontuação solta preservando letras, dígitos e espaços
  s = s.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  return s;
}

/**
 * Remove sufixo padrão de cidade/UF no final (ex.: `campinas sp`, `sao paulo sp`, `- sp`),
 * apenas se sobrar pelo menos uma palavra significativa antes.
 */
function removerCidadeUfFinal(palavras: string[]): string[] {
  if (palavras.length < 2) return palavras;
  const ultima = palavras[palavras.length - 1];
  if (!BRAZILIAN_UFS.has(ultima)) return palavras;

  // Caso 1: "... <cidade 1-2 palavras> <UF>" (quando sobram >= 2 palavras de estabelecimento antes)
  // Ex.: "mercado central campinas sp" -> remove "campinas sp"
  // Ex.: "padaria real sao paulo sp" -> remove "sao paulo sp"
  if (palavras.length >= 4 && (palavras[palavras.length - 3] === 'sao' || palavras[palavras.length - 3] === 'rio' || palavras[palavras.length - 3] === 'belo' || palavras[palavras.length - 3] === 'porto' || palavras[palavras.length - 3] === 'santa' || palavras[palavras.length - 3] === 'santo')) {
    return palavras.slice(0, -3);
  }
  if (palavras.length >= 3) {
    return palavras.slice(0, -2);
  }
  // Caso 2: só "<estabelecimento> <UF>" -> remove apenas a UF
  return palavras.slice(0, -1);
}

function parecePixPessoaFisica(rawNorm: string, palavras: string[]): boolean {
  if (!PERSONAL_PIX_PREFIX_REGEX.test(rawNorm)) return false;
  // QR Code normalmente é estabelecimento, salvo quando há 2+ palavras puras de nome sem indicador comercial
  if (palavras.length < 2) return false;
  if (palavras.some((p) => /\d/.test(p))) return false;
  if (palavras.some((p) => BUSINESS_INDICATOR_WORDS.has(p))) return false;
  // Se contém "qr" no prefixo e só 2 palavras muito curtas ou siglas, ainda checamos tamanho mínimo
  const temPalavraReal = palavras.filter((p) => p.length >= 3).length >= 2;
  return temPalavraReal;
}

/**
 * Normaliza descrição crua para gerar `{ key, display, isPersonalPix }`.
 */
export function normalizeDescription(raw: string): NormalizedDescription {
  const normBase = stripAccentsLower(raw || '');
  if (!normBase) {
    return { key: '', display: '', isPersonalPix: false };
  }

  const semPrefixos = removerPrefixosOperacao(normBase);
  const semRuido = removerRuidoDatasCodigos(semPrefixos);
  const basePalavras = semRuido ? semRuido.split(' ').filter(Boolean) : [];

  // Fallback se a limpeza removeu tudo (ex.: linha que era só "IOF 32001209" ou "SAQUE")
  const palavrasCandidatas =
    basePalavras.length > 0
      ? removerCidadeUfFinal(basePalavras)
      : removerRuidoDatasCodigos(normBase).split(' ').filter(Boolean);

  // Remove tokens unitários de 1 letra soltos no final (ex.: truncamento "comercio d", "turismo l", "click m")
  // mantendo se for a única palavra ou "o" no início ("o nosso restaurante")
  const palavrasLimpas = palavrasCandidatas.filter((p, idx, arr) => {
    if (p.length > 1) return true;
    if (arr.length === 1) return true;
    if (idx === 0 && (p === 'o' || p === 'a' || p === 'q')) return true;
    return false;
  });

  const finais = palavrasLimpas.length > 0 ? palavrasLimpas : palavrasCandidatas;
  const isPersonalPix = parecePixPessoaFisica(normBase, finais);

  if (isPersonalPix) {
    // Mantém 1–2 palavras principais do nome (ignorando conectivos curtos "de"/"da"/"do" se houver sobrenome)
    const nomePartes = finais.filter((p) => !LOWERCASE_DISPLAY_WORDS.has(p)).slice(0, 2);
    const nomeChave = (nomePartes.length > 0 ? nomePartes : finais.slice(0, 2)).join(' ');
    const key = `pix ${nomeChave}`.trim();
    const display = `Pix ${toTitleCase(finais.slice(0, 3).join(' '))}`.trim();
    return { key, display, isPersonalPix: true };
  }

  const keyWords = finais.slice(0, MAX_KEY_WORDS);
  const key = keyWords.join(' ').trim();
  const display = toTitleCase(finais.slice(0, 4).join(' ') || key);

  return { key, display, isPersonalPix: false };
}
