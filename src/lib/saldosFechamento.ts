/**
 * Regras puras (sem React, sem Supabase) para os saldos de fechamento do mês.
 *
 * Unicidade: no máximo um saldo por (mês, banco, pessoa). A comparação de banco e
 * pessoa ignora maiúsculas, acentos e espaços nas pontas.
 */
import { type SaldoFinalBancoMes, normalizarTextoBusca } from '../types';

export type ResultadoValidacao<T> = { ok: true; valor: T } | { ok: false; erro: string };

const REGEX_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const REGEX_DATA = /^(\d{4})-(\d{2})-(\d{2})$/;

export function ehMesValido(mes: string): boolean {
  return REGEX_MES.test(mes);
}

export function ultimoDiaDoMes(mes: string): string {
  const [ano, m] = mes.split('-').map(Number);
  const ultimo = new Date(ano, m, 0).getDate();
  return `${mes}-${String(ultimo).padStart(2, '0')}`;
}

/** Data ISO real (rejeita 31/02 etc.). */
export function ehDataValida(data: string): boolean {
  const m = data.match(REGEX_DATA);
  if (!m) return false;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mes < 1 || mes > 12 || dia < 1) return false;
  return dia <= new Date(ano, mes, 0).getDate();
}

/**
 * Converte o texto digitado em reais com 2 casas.
 * Aceita "1.234,56", "1234,56", "-12,61", "1234.56", "R$ 10". Rejeita vazio,
 * texto que não é número e mais de 2 casas decimais. Valor negativo é permitido.
 */
export function validarValorSaldo(texto: string): ResultadoValidacao<number> {
  let s = texto
    .replace(/\u00a0/g, ' ')
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '');

  if (!s) return { ok: false, erro: 'Informe o valor do saldo.' };

  let negativo = false;
  if (s.startsWith('-')) {
    negativo = true;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }

  let inteiro: string;
  let decimal = '';

  if (s.includes(',')) {
    // Formato BR: ponto é milhar, vírgula é decimal.
    const partes = s.split(',');
    if (partes.length !== 2) return { ok: false, erro: 'Valor inválido.' };
    const [parteInteira, parteDecimal] = partes;
    if (parteInteira.includes('.') && !/^\d{1,3}(\.\d{3})+$/.test(parteInteira)) {
      return { ok: false, erro: 'Valor inválido.' };
    }
    inteiro = parteInteira.replace(/\./g, '');
    decimal = parteDecimal;
  } else {
    const pontos = s.split('.');
    if (pontos.length > 2) {
      // "1.234.567" = só milhar
      if (!/^\d{1,3}(\.\d{3})+$/.test(s)) return { ok: false, erro: 'Valor inválido.' };
      inteiro = s.replace(/\./g, '');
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

  const centavos = Number(inteiro) * 100 + Number(decimal.padEnd(2, '0') || '0');
  if (!Number.isFinite(centavos)) return { ok: false, erro: 'Valor inválido.' };

  const reais = centavos / 100;
  return { ok: true, valor: negativo && centavos !== 0 ? -reais : reais };
}

export function chaveSaldo(mes: string, banco: string, responsavel: string): string {
  return `${mes}|${normalizarTextoBusca(banco)}|${normalizarTextoBusca(responsavel)}`;
}

/** Mesmo formato de id que o importador já usa (`statementParser.resolverSaldoUltimoDiaMes`). */
export function gerarIdSaldo(
  contaId: string,
  mes: string,
  banco: string,
  responsavel: string
): string {
  return `${contaId}-${mes}-${normalizarTextoBusca(banco)}-${normalizarTextoBusca(responsavel)}`;
}

export function encontrarSaldoExistente(
  saldos: SaldoFinalBancoMes[],
  mes: string,
  banco: string,
  responsavel: string,
  ignorarId?: string
): SaldoFinalBancoMes | null {
  const chave = chaveSaldo(mes, banco, responsavel);
  return (
    saldos.find(
      (s) => s.id !== ignorarId && chaveSaldo(s.mes, s.banco, s.responsavel) === chave
    ) ?? null
  );
}

/** Bancos já usados em qualquer saldo, sem repetição (preserva a grafia mais recente). */
export function listarBancosUsados(saldos: SaldoFinalBancoMes[]): string[] {
  const mapa = new Map<string, string>();
  for (const s of saldos) {
    const nome = s.banco.trim();
    if (!nome) continue;
    mapa.set(normalizarTextoBusca(nome), nome);
  }
  return Array.from(mapa.values()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

export interface EntradaSaldoManual {
  mes: string;
  banco: string;
  responsavel: string;
  valorTexto: string;
  dataUltimoDia: string;
}

export interface PlanoSalvamentoSaldo {
  /** Registro final a gravar (upsert por id). */
  salvar: SaldoFinalBancoMes;
  /** Ids a apagar (ex.: o registro editado quando ele passa a ocupar a chave de outro). */
  removerIds: string[];
  /** Saldo que será substituído; quando existir, a tela deve pedir confirmação. */
  conflito: SaldoFinalBancoMes | null;
}

/**
 * Valida a entrada e decide como gravar sem duplicar (mês, banco, pessoa):
 * - criação sem conflito: id determinístico;
 * - edição sem conflito: mantém o id editado;
 * - qualquer conflito: reaproveita o id do registro existente e remove o editado.
 */
export function planejarSalvamentoSaldo(
  saldos: SaldoFinalBancoMes[],
  entrada: EntradaSaldoManual,
  opts: { contaId: string; idEditando?: string | null }
): ResultadoValidacao<PlanoSalvamentoSaldo> {
  const mes = entrada.mes.trim();
  const banco = entrada.banco.trim();
  const responsavel = entrada.responsavel.trim();
  const data = entrada.dataUltimoDia.trim();

  if (!ehMesValido(mes)) return { ok: false, erro: 'Mês inválido (use AAAA-MM).' };
  if (!banco) return { ok: false, erro: 'Informe o banco/conta.' };
  if (!responsavel) return { ok: false, erro: 'Escolha a pessoa.' };
  if (!ehDataValida(data)) return { ok: false, erro: 'Data do fechamento inválida.' };
  if (!data.startsWith(mes)) {
    return { ok: false, erro: 'A data do fechamento precisa estar dentro do mês escolhido.' };
  }

  const valor = validarValorSaldo(entrada.valorTexto);
  if (!valor.ok) return valor;

  const idEditando = opts.idEditando ?? undefined;
  const conflito = encontrarSaldoExistente(saldos, mes, banco, responsavel, idEditando);

  const id = conflito
    ? conflito.id
    : idEditando ?? gerarIdSaldo(opts.contaId, mes, banco, responsavel);

  const removerIds = conflito && idEditando && idEditando !== conflito.id ? [idEditando] : [];

  return {
    ok: true,
    valor: {
      salvar: {
        id,
        conta_id: opts.contaId,
        mes,
        banco,
        responsavel,
        dataUltimoDia: data,
        saldoFinal: valor.valor,
        origem: 'manual',
      },
      removerIds,
      conflito,
    },
  };
}

/** Aplica um plano a uma lista em memória (usado pelo store e pelos testes). */
export function aplicarPlanoSaldo(
  saldos: SaldoFinalBancoMes[],
  plano: Pick<PlanoSalvamentoSaldo, 'salvar' | 'removerIds'>
): SaldoFinalBancoMes[] {
  const remover = new Set(plano.removerIds);
  const semRemovidos = saldos.filter((s) => !remover.has(s.id));
  const existe = semRemovidos.some((s) => s.id === plano.salvar.id);
  return existe
    ? semRemovidos.map((s) => (s.id === plano.salvar.id ? plano.salvar : s))
    : [...semRemovidos, plano.salvar];
}

export function removerSaldo(saldos: SaldoFinalBancoMes[], id: string): SaldoFinalBancoMes[] {
  return saldos.filter((s) => s.id !== id);
}

// --- Importação: nunca sobrescrever em silêncio um saldo já existente ---

export type DecisaoConflitoSaldo = 'manter' | 'substituir';

export interface ConflitoImportacaoSaldo {
  detectado: SaldoFinalBancoMes;
  existente: SaldoFinalBancoMes;
}

export function detectarConflitosImportacao(
  detectados: SaldoFinalBancoMes[],
  existentes: SaldoFinalBancoMes[]
): ConflitoImportacaoSaldo[] {
  const conflitos: ConflitoImportacaoSaldo[] = [];
  for (const d of detectados) {
    const existente = encontrarSaldoExistente(existentes, d.mes, d.banco, d.responsavel);
    if (existente) conflitos.push({ detectado: d, existente });
  }
  return conflitos;
}

/**
 * Decide o que a importação grava. Sem decisão explícita, o padrão é MANTER o
 * existente (nunca substituir sem escolha do usuário). Ao substituir, usa o id do
 * existente para não duplicar.
 */
export function resolverSaldosImportados(
  detectados: SaldoFinalBancoMes[],
  existentes: SaldoFinalBancoMes[],
  decisoes: Record<string, DecisaoConflitoSaldo>
): SaldoFinalBancoMes[] {
  const resultado: SaldoFinalBancoMes[] = [];
  for (const d of detectados) {
    const existente = encontrarSaldoExistente(existentes, d.mes, d.banco, d.responsavel);
    const comOrigem: SaldoFinalBancoMes = { ...d, origem: 'importacao' };
    if (!existente) {
      resultado.push(comOrigem);
      continue;
    }
    if ((decisoes[d.id] ?? 'manter') === 'substituir') {
      resultado.push({ ...comOrigem, id: existente.id });
    }
  }
  return resultado;
}

export function somarSaldos(saldos: SaldoFinalBancoMes[]): number {
  const centavos = saldos.reduce((acc, s) => acc + Math.round(s.saldoFinal * 100), 0);
  return centavos / 100;
}
