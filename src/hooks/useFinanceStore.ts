import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  type Transaction,
  type TransactionType,
  type PaymentMethod,
  type EnxovalItem,
  type ObservacaoMes,
  type CategoryBudget,
  type CreditCard,
  type FaturaCartaoTotal,
  type SavingsGoal,
  type SaldoFinalBancoMes,
  ORCAMENTOS_INICIAIS,
  obterMesAtualLocal,
  obterDataHojeLocal,
  normalizarTextoBusca,
  aplicarCartaoNasTags,
} from '../types';
import {
  DB_CONTA_ID,
  carregarTudoNuvem,
  salvarTransacoesNuvem,
  excluirTransacoesNuvem,
  salvarItemEnxovalNuvem,
  excluirItemEnxovalNuvem,
  salvarObservacaoNuvem,
  excluirObservacaoNuvem,
  salvarConfigNuvem,
  salvarCartoesNuvem,
  excluirCartaoNuvem,
  salvarMetasPoupancaNuvem,
  excluirMetaPoupancaNuvem,
  salvarOrcamentosNuvem,
  salvarFaturaTotalNuvem,
  excluirFaturaTotalNuvem,
  salvarSaldosFimMesNuvem,
  excluirSaldoFimMesNuvem,
  inscreverRealtime,
} from '../lib/supabaseService';
import {
  type PlanoSalvamentoSaldo,
  aplicarPlanoSaldo,
  removerSaldo,
} from '../lib/saldosFechamento';
import {
  type EdicaoParcelaPatch,
  type EscopoParcela,
  adicionarMesesPreservandoDia,
  montarTransacoesEditadasPorEscopo,
  normalizarCartao,
  removerFaturaTotal,
  selecionarIdsPorEscopo,
  upsertFaturaTotal,
} from '../lib/creditPurchases';
import { splitCents, toCents, toReais } from '../lib/money';
import { normalizeBudgets } from '../lib/budgets';
import { CATEGORIA_PAGAMENTO_FATURA_INTERNA } from '../lib/statements/cardReconciliation';

const STORAGE_PREFIX = '@financas:casal';
const STORAGE_SALDOS_KEY = 'financas_saldos_fim_mes_v2_casal';

function lerJsonLocal<T>(chave: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(chave);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export interface SalvarTransacaoInput {
  id?: string;
  tipo: TransactionType;
  responsavel: string;
  valor: number;
  data: string;
  local: string;
  categoria: string;
  tags: string[];
  metodoPagamento: PaymentMethod;
  cartaoNome?: string | null;
  modoParcela: 'avista' | 'parcelado' | 'recorrente';
  parcelas: number;
  valorEhTotal: boolean;
}

export function useFinanceStore() {
  // --- TEMA ('escuro' | 'claro') ---
  const [tema, setTema] = useState<'escuro' | 'claro'>(() => {
    const salvo = localStorage.getItem('@financas:tema');
    if (salvo === 'claro' || salvo === 'escuro') return salvo;
    return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'claro' : 'escuro';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('tema-claro', tema === 'claro');
    localStorage.setItem('@financas:tema', tema);
  }, [tema]);

  const alternarTema = useCallback(
    () => setTema((prev) => (prev === 'claro' ? 'escuro' : 'claro')),
    []
  );

  // --- AUTENTICAÇÃO (CONTA ÚNICA COMPARTILHADA) ---
  const [autenticado, setAutenticado] = useState<boolean>(() => {
    return (
      localStorage.getItem('@financas:autenticado') === '1' ||
      localStorage.getItem('@financas:conta_ativa') === 'casal'
    );
  });

  const entrar = useCallback(() => {
    localStorage.setItem('@financas:autenticado', '1');
    localStorage.setItem('@financas:conta_ativa', 'casal');
    setAutenticado(true);
  }, []);

  const sair = useCallback(() => {
    localStorage.removeItem('@financas:autenticado');
    localStorage.removeItem('@financas:conta_ativa');
    setAutenticado(false);
  }, []);

  // --- PERFIL E CONFIGURAÇÕES ---
  const [pessoa1, setPessoa1] = useState<string>(
    () => localStorage.getItem(`${STORAGE_PREFIX}:pessoa1`) || 'Juan'
  );
  const [pessoa2, setPessoa2] = useState<string>(
    () => localStorage.getItem(`${STORAGE_PREFIX}:pessoa2`) || 'Noiva'
  );
  const [metaPoupanca, setMetaPoupanca] = useState<number>(() =>
    lerJsonLocal<number>(`${STORAGE_PREFIX}:meta_poupanca`, 10000)
  );
  const [orcamentos, setOrcamentos] = useState<CategoryBudget[]>(() =>
    normalizeBudgets(lerJsonLocal<CategoryBudget[]>(`${STORAGE_PREFIX}:orcamentos`, ORCAMENTOS_INICIAIS))
  );
  const [cartoes, setCartoes] = useState<CreditCard[]>(() =>
    lerJsonLocal<CreditCard[]>(`${STORAGE_PREFIX}:cartoes`, []).map(normalizarCartao)
  );
  const [metas, setMetas] = useState<SavingsGoal[]>(() =>
    lerJsonLocal<SavingsGoal[]>(`${STORAGE_PREFIX}:metas`, [])
  );
  const [faturasTotais, setFaturasTotais] = useState<FaturaCartaoTotal[]>(() =>
    lerJsonLocal<FaturaCartaoTotal[]>(`${STORAGE_PREFIX}:faturas_totais`, [])
  );

  // --- DADOS PRINCIPAIS ---
  const [transacoes, setTransacoes] = useState<Transaction[]>(() =>
    lerJsonLocal<Transaction[]>(`${STORAGE_PREFIX}:transacoes`, [])
  );
  const [itensEnxoval, setItensEnxoval] = useState<EnxovalItem[]>(() =>
    lerJsonLocal<EnxovalItem[]>(`${STORAGE_PREFIX}:enxoval`, [])
  );
  const [observacoesMes, setObservacoesMes] = useState<ObservacaoMes[]>(() =>
    lerJsonLocal<ObservacaoMes[]>(`${STORAGE_PREFIX}:observacoes`, [])
  );
  const [saldosFimMes, setSaldosFimMes] = useState<SaldoFinalBancoMes[]>(() =>
    lerJsonLocal<SaldoFinalBancoMes[]>(STORAGE_SALDOS_KEY, [])
  );

  // --- ESTADO GLOBAL DE FILTROS E SYNC ---
  const [mesSelecionado, setMesSelecionado] = useState<string>(() => obterMesAtualLocal());
  const [filtroPessoaGlobal, setFiltroPessoaGlobal] = useState<string>('Todos');
  const [sincronizando, setSincronizando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erroNuvem, setErroNuvem] = useState<string | null>(null);

  const debounceRef = useRef<number | null>(null);

  // --- SINCRONIZAÇÃO COM SUPABASE ---
  const carregarDadosNuvem = useCallback(async () => {
    if (!autenticado) return;
    setSincronizando(true);
    const { snapshot, error } = await carregarTudoNuvem();

    if (error) {
      setErroNuvem(error);
      setSincronizando(false);
      return;
    }

    setErroNuvem(null);
    if (snapshot) {
      setTransacoes(snapshot.transacoes);
      setItensEnxoval(snapshot.enxoval);
      setObservacoesMes(snapshot.observacoes);
      setSaldosFimMes(snapshot.saldosFimMes);

      if (snapshot.config.metaPoupanca !== undefined) {
        setMetaPoupanca(snapshot.config.metaPoupanca);
      }
      if (snapshot.config.pessoa1) setPessoa1(snapshot.config.pessoa1);
      if (snapshot.config.pessoa2) setPessoa2(snapshot.config.pessoa2);
      if (snapshot.config.orcamentos) setOrcamentos(normalizeBudgets(snapshot.config.orcamentos));
      if (snapshot.config.cartoes) setCartoes(snapshot.config.cartoes.map(normalizarCartao));
      if (snapshot.config.metas) setMetas(snapshot.config.metas);
      if (snapshot.config.faturasTotais) setFaturasTotais(snapshot.config.faturasTotais);
    }

    setSincronizando(false);
  }, [autenticado]);

  useEffect(() => {
    if (!autenticado) return;
    carregarDadosNuvem();

    const desinscrever = inscreverRealtime(() => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
      debounceRef.current = window.setTimeout(() => {
        carregarDadosNuvem();
      }, 350);
    });

    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
      desinscrever();
    };
  }, [autenticado, carregarDadosNuvem]);

  // --- CACHE LOCAL AUTOMÁTICO ---
  useEffect(() => {
    if (!autenticado) return;
    try {
      localStorage.setItem(`${STORAGE_PREFIX}:transacoes`, JSON.stringify(transacoes));
      localStorage.setItem(`${STORAGE_PREFIX}:enxoval`, JSON.stringify(itensEnxoval));
      localStorage.setItem(`${STORAGE_PREFIX}:observacoes`, JSON.stringify(observacoesMes));
      localStorage.setItem(`${STORAGE_PREFIX}:orcamentos`, JSON.stringify(orcamentos));
      localStorage.setItem(`${STORAGE_PREFIX}:cartoes`, JSON.stringify(cartoes));
      localStorage.setItem(`${STORAGE_PREFIX}:metas`, JSON.stringify(metas));
      localStorage.setItem(`${STORAGE_PREFIX}:faturas_totais`, JSON.stringify(faturasTotais));
      localStorage.setItem(`${STORAGE_PREFIX}:meta_poupanca`, JSON.stringify(metaPoupanca));
      localStorage.setItem(`${STORAGE_PREFIX}:pessoa1`, pessoa1);
      localStorage.setItem(`${STORAGE_PREFIX}:pessoa2`, pessoa2);
      localStorage.setItem(STORAGE_SALDOS_KEY, JSON.stringify(saldosFimMes));
    } catch {
      // ignora erro de quota do localStorage
    }
  }, [
    autenticado,
    transacoes,
    itensEnxoval,
    observacoesMes,
    orcamentos,
    cartoes,
    metas,
    faturasTotais,
    metaPoupanca,
    pessoa1,
    pessoa2,
    saldosFimMes,
  ]);

  // --- HELPER DE PERSISTÊNCIA DE CONFIG (apenas campos escalares em config_casal) ---
  const persistirConfig = useCallback(
    async (overrides?: {
      metaPoupanca?: number;
      pessoa1?: string;
      pessoa2?: string;
      senha?: string;
    }) => {
      await salvarConfigNuvem({
        metaPoupanca: overrides?.metaPoupanca ?? metaPoupanca,
        pessoa1: overrides?.pessoa1 ?? pessoa1,
        pessoa2: overrides?.pessoa2 ?? pessoa2,
        senha: overrides?.senha,
      });
    },
    [metaPoupanca, pessoa1, pessoa2]
  );

  // --- NAVEGAÇÃO DE MÊS ---
  const mudarMes = useCallback((direcao: number) => {
    setMesSelecionado((prev) => {
      const [ano, mes] = prev.split('-').map(Number);
      const novaData = new Date(ano, mes - 1 + direcao, 1);
      return `${novaData.getFullYear()}-${String(novaData.getMonth() + 1).padStart(2, '0')}`;
    });
  }, []);

  // --- DADOS DERIVADOS (MEMOIZADOS) ---
  const transacoesDoMes = useMemo(() => {
    return transacoes
      .filter((t) => t.data.startsWith(mesSelecionado))
      .filter((t) => filtroPessoaGlobal === 'Todos' || t.responsavel === filtroPessoaGlobal)
      .sort((a, b) => b.data.localeCompare(a.data));
  }, [transacoes, mesSelecionado, filtroPessoaGlobal]);

  const saldosFimMesAtual = useMemo(() => {
    return saldosFimMes
      .filter((s) => s.mes === mesSelecionado)
      .filter((s) => filtroPessoaGlobal === 'Todos' || s.responsavel === filtroPessoaGlobal);
  }, [saldosFimMes, mesSelecionado, filtroPessoaGlobal]);

  const resumoMes = useMemo(() => {
    let receitasCents = 0;
    let despesasCents = 0;
    let poupadoMesCents = 0;
    let resgatadoMesCents = 0;

    transacoesDoMes.forEach((t) => {
      const c = toCents(t.valor);
      if (t.tipo === 'receita') receitasCents += c;
      if (t.tipo === 'despesa') despesasCents += c;
      if (t.tipo === 'poupanca') poupadoMesCents += c;
      if (t.tipo === 'resgate_poupanca') resgatadoMesCents += c;
      // Nota: 'transferencia_interna' e 'saldosFimMes' nunca entram em ganhos/gastos!
    });

    return {
      receitas: toReais(receitasCents),
      despesas: toReais(despesasCents),
      poupadoMes: toReais(poupadoMesCents),
      resgatadoMes: toReais(resgatadoMesCents),
      saldoLivre: toReais(receitasCents + resgatadoMesCents - despesasCents - poupadoMesCents),
    };
  }, [transacoesDoMes]);

  const resumoPorPessoa = useMemo(() => {
    const todasMes = transacoes.filter((t) => t.data.startsWith(mesSelecionado));
    const calcCents = (nome: string, tipo: TransactionType) =>
      todasMes
        .filter((t) => t.responsavel === nome && t.tipo === tipo)
        .reduce((acc, t) => acc + toCents(t.valor), 0);

    return {
      p1Gastos: toReais(calcCents(pessoa1, 'despesa')),
      p2Gastos: toReais(calcCents(pessoa2, 'despesa')),
      p1Receitas: toReais(calcCents(pessoa1, 'receita')),
      p2Receitas: toReais(calcCents(pessoa2, 'receita')),
      p1Poupanca: toReais(calcCents(pessoa1, 'poupanca') - calcCents(pessoa1, 'resgate_poupanca')),
      p2Poupanca: toReais(calcCents(pessoa2, 'poupanca') - calcCents(pessoa2, 'resgate_poupanca')),
    };
  }, [transacoes, mesSelecionado, pessoa1, pessoa2]);

  const dadosPoupancaGlobal = useMemo(() => {
    const filtradas = transacoes.filter(
      (t) => filtroPessoaGlobal === 'Todos' || t.responsavel === filtroPessoaGlobal
    );
    const totalGuardadoCents = filtradas
      .filter((t) => t.tipo === 'poupanca')
      .reduce((acc, t) => acc + toCents(t.valor), 0);
    const totalRetiradoCents = filtradas
      .filter((t) => t.tipo === 'resgate_poupanca')
      .reduce((acc, t) => acc + toCents(t.valor), 0);
    const historicoMovimentacoes = filtradas
      .filter((t) => t.tipo === 'poupanca' || t.tipo === 'resgate_poupanca')
      .sort((a, b) => b.data.localeCompare(a.data));

    return {
      saldoAtual: toReais(totalGuardadoCents - totalRetiradoCents),
      totalGuardado: toReais(totalGuardadoCents),
      totalRetirado: toReais(totalRetiradoCents),
      historicoMovimentacoes,
    };
  }, [transacoes, filtroPessoaGlobal]);

  const contasFixasMesAnteriorPendentes = useMemo(() => {
    const [ano, mes] = mesSelecionado.split('-').map(Number);
    const dAnt = new Date(ano, mes - 2, 1);
    const mesAntStr = `${dAnt.getFullYear()}-${String(dAnt.getMonth() + 1).padStart(2, '0')}`;

    const fixasAnterior = transacoes.filter(
      (t) =>
        t.data.startsWith(mesAntStr) &&
        t.tipo === 'despesa' &&
        t.categoria === 'Contas Fixas' &&
        !t.parcelaInfo
    );

    const nomesJaNoMesAtual = new Set(
      transacoes
        .filter((t) => t.data.startsWith(mesSelecionado) && t.tipo === 'despesa')
        .map((t) => normalizarTextoBusca(t.local))
    );

    return fixasAnterior.filter((t) => !nomesJaNoMesAtual.has(normalizarTextoBusca(t.local)));
  }, [transacoes, mesSelecionado]);

  // --- AÇÕES DE TRANSAÇÃO ---
  const salvarTransacao = useCallback(
    async (dados: SalvarTransacaoInput, transacaoEditando?: Transaction | null) => {
      setSalvando(true);
      const tagsComCartao = aplicarCartaoNasTags(
        dados.tags,
        dados.metodoPagamento === 'Cartão de Crédito' ? dados.cartaoNome : null
      );

      const cartaoEncontrado =
        dados.metodoPagamento === 'Cartão de Crédito' && dados.cartaoNome
          ? cartoes.find(
              (c) => normalizarTextoBusca(c.nome) === normalizarTextoBusca(dados.cartaoNome ?? '')
            )
          : undefined;

      if (dados.id) {
        const atualizada: Transaction = {
          ...transacaoEditando,
          id: dados.id,
          tipo: dados.tipo,
          valor: dados.valor,
          data: dados.data,
          local: dados.local,
          categoria: dados.categoria,
          tags: tagsComCartao,
          metodoPagamento: dados.metodoPagamento,
          responsavel: dados.responsavel,
          parcelaInfo: transacaoEditando?.parcelaInfo,
          cartaoId:
            dados.metodoPagamento === 'Cartão de Crédito'
              ? cartaoEncontrado?.id ?? transacaoEditando?.cartaoId
              : undefined,
          pendenteSync: false,
        };
        setTransacoes((prev) => prev.map((t) => (t.id === dados.id ? atualizada : t)));
        const erro = await salvarTransacoesNuvem([atualizada]);
        if (erro) setErroNuvem(`Salvo localmente, mas falhou na nuvem (${erro}).`);
        setSalvando(false);
        return;
      }

      const qtd =
        dados.modoParcela === 'avista'
          ? 1
          : Math.max(2, Math.min(48, Math.round(dados.parcelas || 2)));

      const parcelasCents =
        dados.modoParcela === 'parcelado' && dados.valorEhTotal
          ? splitCents(toCents(dados.valor), qtd)
          : Array.from({ length: qtd }, () => toCents(dados.valor));

      const ts = Date.now();
      const sufixo = Math.random().toString(36).substring(2, 7);
      const grupoId =
        qtd > 1 && dados.modoParcela === 'parcelado' ? `${ts.toString(36)}-${sufixo}` : null;
      const novas: Transaction[] = [];

      for (let i = 0; i < qtd; i++) {
        const dataStr = adicionarMesesPreservandoDia(dados.data, i);

        const parcelaInfo =
          qtd > 1
            ? dados.modoParcela === 'recorrente'
              ? `Rec ${i + 1}/${qtd}`
              : `${i + 1}/${qtd}`
            : undefined;

        novas.push({
          id: `${DB_CONTA_ID}-${ts}-${sufixo}-${i}`,
          tipo: dados.tipo,
          valor: toReais(parcelasCents[i]),
          data: dataStr,
          local: dados.local,
          categoria: dados.categoria,
          tags: [...tagsComCartao],
          metodoPagamento: dados.metodoPagamento,
          parcelaInfo,
          ...(qtd > 1 && dados.modoParcela === 'parcelado'
            ? { parcelaNumero: i + 1, parcelaTotal: qtd }
            : {}),
          ...(grupoId ? { grupoCompraId: grupoId } : {}),
          ...(cartaoEncontrado ? { cartaoId: cartaoEncontrado.id } : {}),
          origem: 'manual',
          responsavel: dados.responsavel,
          pendenteSync: false,
        });
      }

      setTransacoes((prev) => [...novas, ...prev]);

      const mesLanc = dados.data.slice(0, 7);
      if (mesLanc !== mesSelecionado) setMesSelecionado(mesLanc);

      const erro = await salvarTransacoesNuvem(novas);
      if (erro) setErroNuvem(`Salvo localmente, mas falhou na nuvem (${erro}).`);
      setSalvando(false);
    },
    [mesSelecionado, cartoes]
  );

  const excluirTransacao = useCallback(async (id: string) => {
    setTransacoes((prev) => prev.filter((t) => t.id !== id));
    await excluirTransacoesNuvem([id]);
  }, []);

  const salvarCompraCredito = useCallback(async (lancamentos: Transaction[]) => {
    if (lancamentos.length === 0) return;
    setSalvando(true);
    setTransacoes((prev) => [...lancamentos, ...prev]);
    const erro = await salvarTransacoesNuvem(lancamentos);
    if (erro) setErroNuvem(`Salvo localmente, mas falhou na nuvem (${erro}).`);
    setSalvando(false);
  }, []);

  const editarParcelasPorEscopo = useCallback(
    async (alvo: Transaction, escopo: EscopoParcela, patch: EdicaoParcelaPatch) => {
      setSalvando(true);
      const modificadas = montarTransacoesEditadasPorEscopo(transacoes, alvo, escopo, patch);
      if (modificadas.length > 0) {
        const mapa = new Map(modificadas.map((m) => [m.id, m]));
        setTransacoes((prev) => prev.map((t) => mapa.get(t.id) ?? t));
        const erro = await salvarTransacoesNuvem(modificadas);
        if (erro) setErroNuvem(`Salvo localmente, mas falhou na nuvem (${erro}).`);
      }
      setSalvando(false);
    },
    [transacoes]
  );

  const excluirParcelasPorEscopo = useCallback(
    async (alvo: Transaction, escopo: EscopoParcela) => {
      const ids = selecionarIdsPorEscopo(transacoes, alvo, escopo);
      if (ids.length === 0) return;
      const conjunto = new Set(ids);
      setTransacoes((prev) => prev.filter((t) => !conjunto.has(t.id)));
      await excluirTransacoesNuvem(ids);
    },
    [transacoes]
  );

  const converterPagamentoFaturaParaTransferencia = useCallback(
    async (id: string, meta?: { cartaoId?: string; cicloFatura?: string }) => {
      const alvo = transacoes.find((t) => t.id === id);
      if (!alvo) return;
      const atualizada: Transaction = {
        ...alvo,
        tipo: 'transferencia_interna',
        categoria: CATEGORIA_PAGAMENTO_FATURA_INTERNA,
        ...(meta?.cartaoId ? { cartaoId: meta.cartaoId } : {}),
        ...(meta?.cicloFatura ? { cicloFatura: meta.cicloFatura } : {}),
        pendenteSync: false,
      };
      setTransacoes((prev) => prev.map((t) => (t.id === id ? atualizada : t)));
      const erro = await salvarTransacoesNuvem([atualizada]);
      if (erro) setErroNuvem(`Salvo localmente, mas falhou na nuvem (${erro}).`);
    },
    [transacoes]
  );

  const excluirTransacoesLote = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    const conjunto = new Set(ids);
    setTransacoes((prev) => prev.filter((t) => !conjunto.has(t.id)));
    await excluirTransacoesNuvem(ids);
  }, []);

  const alterarTransacoesLote = useCallback(
    async (ids: string[], campos: Partial<Pick<Transaction, 'categoria' | 'responsavel'>>) => {
      if (ids.length === 0) return;
      const conjunto = new Set(ids);
      const modificadas: Transaction[] = [];

      setTransacoes((prev) =>
        prev.map((t) => {
          if (!conjunto.has(t.id)) return t;
          const mod = { ...t, ...campos };
          modificadas.push(mod);
          return mod;
        })
      );
      if (modificadas.length > 0) {
        await salvarTransacoesNuvem(modificadas);
      }
    },
    []
  );

  const repetirContasFixas = useCallback(async () => {
    if (contasFixasMesAnteriorPendentes.length === 0) return;
    const [ano, mes] = mesSelecionado.split('-').map(Number);
    const ultimoDiaMes = new Date(ano, mes, 0).getDate();

    const novas: Transaction[] = contasFixasMesAnteriorPendentes.map((t, idx) => {
      const diaOrig = Math.min(ultimoDiaMes, parseInt(t.data.slice(8, 10), 10) || 5);
      const novaData = `${mesSelecionado}-${String(diaOrig).padStart(2, '0')}`;
      return {
        ...t,
        id: `${DB_CONTA_ID}-fixa-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        data: novaData,
        pendenteSync: false,
      };
    });

    setTransacoes((prev) => [...novas, ...prev]);
    await salvarTransacoesNuvem(novas);
  }, [contasFixasMesAnteriorPendentes, mesSelecionado]);

  // --- IMPORTAÇÃO DE EXTRATOS + SALDO FIM DE MÊS ---
  const importarExtrato = useCallback(
    async (novosLancamentos: Transaction[], novosSaldosFimMes: SaldoFinalBancoMes[]) => {
      if (novosSaldosFimMes.length > 0) {
        setSaldosFimMes((prev) => {
          const mapa = new Map<string, SaldoFinalBancoMes>();
          prev.forEach((s) => mapa.set(s.id, s));
          novosSaldosFimMes.forEach((s) => mapa.set(s.id, s));
          return Array.from(mapa.values());
        });
        await salvarSaldosFimMesNuvem(novosSaldosFimMes);
      }

      if (novosLancamentos.length > 0) {
        const comPrefixo = novosLancamentos.map((t) => ({
          ...t,
          id: t.id.startsWith(`${DB_CONTA_ID}-`) ? t.id : `${DB_CONTA_ID}-${t.id}`,
        }));
        setTransacoes((prev) => [...comPrefixo, ...prev]);
        setMesSelecionado(comPrefixo[0].data.slice(0, 7));
        await salvarTransacoesNuvem(comPrefixo);
      } else if (novosSaldosFimMes.length > 0) {
        setMesSelecionado(novosSaldosFimMes[0].mes);
      }
    },
    []
  );

  const removerSaldoFimMes = useCallback(async (id: string) => {
    setSaldosFimMes((prev) => removerSaldo(prev, id));
    await excluirSaldoFimMesNuvem(id);
  }, []);

  // Saldo de fechamento lançado manualmente (plano já validado em saldosFechamento.ts)
  const salvarSaldoFimMesManual = useCallback(async (plano: PlanoSalvamentoSaldo) => {
    setSaldosFimMes((prev) => aplicarPlanoSaldo(prev, plano));
    for (const id of plano.removerIds) {
      await excluirSaldoFimMesNuvem(id);
    }
    // `origem` ('manual' | 'importacao') agora é persistido na coluna `saldos_fim_mes.origem`
    await salvarSaldosFimMesNuvem([plano.salvar]);
  }, []);

  // --- ENXOVAL ---
  const salvarItemEnxoval = useCallback(
    async (item: EnxovalItem) => {
      const jaExiste = itensEnxoval.some((i) => i.id === item.id);
      const idSeguro =
        !jaExiste && !item.id.startsWith(`${DB_CONTA_ID}-`)
          ? `${DB_CONTA_ID}-${item.id}`
          : item.id;
      const final = { ...item, id: idSeguro };

      setItensEnxoval((prev) => {
        const existe = prev.some((i) => i.id === final.id);
        return existe ? prev.map((i) => (i.id === final.id ? final : i)) : [final, ...prev];
      });
      await salvarItemEnxovalNuvem(final, item.id);
    },
    [itensEnxoval]
  );

  const alternarCompradoEnxoval = useCallback(
    async (item: EnxovalItem) => {
      await salvarItemEnxoval({ ...item, comprado: !item.comprado });
    },
    [salvarItemEnxoval]
  );

  const excluirItemEnxoval = useCallback(async (id: string) => {
    setItensEnxoval((prev) => prev.filter((i) => i.id !== id));
    await excluirItemEnxovalNuvem(id);
  }, []);

  // --- OBSERVAÇÕES / NOTAS DO MÊS ---
  const salvarObservacao = useCallback(
    async (obs: ObservacaoMes) => {
      const jaExiste = observacoesMes.some((o) => o.id === obs.id);
      const idSeguro =
        !jaExiste && !obs.id.startsWith(`${DB_CONTA_ID}-`) ? `${DB_CONTA_ID}-${obs.id}` : obs.id;
      const final = { ...obs, id: idSeguro };

      setObservacoesMes((prev) => {
        const existe = prev.some((o) => o.id === final.id);
        return existe ? prev.map((o) => (o.id === final.id ? final : o)) : [final, ...prev];
      });
      await salvarObservacaoNuvem(final);
    },
    [observacoesMes]
  );

  const alternarResolvidoObs = useCallback(
    async (obs: ObservacaoMes) => {
      await salvarObservacao({ ...obs, resolvido: !obs.resolvido });
    },
    [salvarObservacao]
  );

  const excluirObservacao = useCallback(async (id: string) => {
    setObservacoesMes((prev) => prev.filter((o) => o.id !== id));
    await excluirObservacaoNuvem(id);
  }, []);

  // --- ORÇAMENTOS, METAS, CARTÕES E PERFIL (tabelas normalizadas do novo schema) ---
  const salvarOrcamentos = useCallback(async (novos: CategoryBudget[]) => {
    const normalizados = normalizeBudgets(novos);
    setOrcamentos(normalizados);
    await salvarOrcamentosNuvem(normalizados);
  }, []);

  const salvarMetaPoupancaGlobal = useCallback(
    async (novaMeta: number) => {
      if (novaMeta <= 0) return;
      setMetaPoupanca(novaMeta);
      await persistirConfig({ metaPoupanca: novaMeta });
    },
    [persistirConfig]
  );

  const salvarCartao = useCallback(
    async (cartao: CreditCard) => {
      const normalizado = normalizarCartao(cartao);
      const existe = cartoes.some((c) => c.id === normalizado.id);
      const ehPrimeiro = cartoes.length === 0;
      const item = ehPrimeiro ? { ...normalizado, favorito: true } : normalizado;
      const listaAtualizada = existe
        ? cartoes.map((c) => (c.id === item.id ? item : c))
        : [...cartoes, item];
      setCartoes(listaAtualizada);
      await salvarCartoesNuvem([item]);
    },
    [cartoes]
  );

  const salvarTotalFatura = useCallback(
    async (total: FaturaCartaoTotal) => {
      const listaAtualizada = upsertFaturaTotal(faturasTotais, total);
      setFaturasTotais(listaAtualizada);
      await salvarFaturaTotalNuvem(total);
    },
    [faturasTotais]
  );

  const excluirTotalFatura = useCallback(
    async (cartaoId: string, cicloFim: string) => {
      const listaAtualizada = removerFaturaTotal(faturasTotais, cartaoId, cicloFim);
      setFaturasTotais(listaAtualizada);
      await excluirFaturaTotalNuvem(cartaoId, cicloFim);
    },
    [faturasTotais]
  );

  const definirCartaoFavorito = useCallback(
    async (id: string) => {
      const listaAtualizada = cartoes.map((c) => ({ ...c, favorito: c.id === id }));
      setCartoes(listaAtualizada);
      await salvarCartoesNuvem(listaAtualizada);
    },
    [cartoes]
  );

  const excluirCartao = useCallback(
    async (id: string) => {
      let listaAtualizada = cartoes.filter((c) => c.id !== id);
      let promoveuFavorito = false;
      if (listaAtualizada.length > 0 && !listaAtualizada.some((c) => c.favorito)) {
        listaAtualizada = listaAtualizada.map((c, idx) =>
          idx === 0 ? { ...c, favorito: true } : c
        );
        promoveuFavorito = true;
      }
      setCartoes(listaAtualizada);
      await excluirCartaoNuvem(id);
      if (promoveuFavorito) {
        await salvarCartoesNuvem(listaAtualizada);
      }
    },
    [cartoes]
  );

  const salvarMetaIndividual = useCallback(
    async (meta: SavingsGoal) => {
      const existe = metas.some((m) => m.id === meta.id);
      const listaAtualizada = existe
        ? metas.map((m) => (m.id === meta.id ? meta : m))
        : [meta, ...metas];
      setMetas(listaAtualizada);
      await salvarMetasPoupancaNuvem([meta]);
    },
    [metas]
  );

  const aportarMetaIndividual = useCallback(
    async (metaId: string, valorAporte: number, responsavel: string, registrarNaPoupanca = true) => {
      const alvo = metas.find((m) => m.id === metaId);
      if (!alvo || valorAporte === 0) return;

      const novoGuardado = toReais(
        Math.max(0, toCents(alvo.guardado) + toCents(valorAporte))
      );
      const metaAtualizada: SavingsGoal = { ...alvo, guardado: novoGuardado };
      const listaAtualizada = metas.map((m) => (m.id === metaId ? metaAtualizada : m));
      setMetas(listaAtualizada);
      await salvarMetasPoupancaNuvem([metaAtualizada]);

      if (registrarNaPoupanca) {
        const transacaoAporte: Transaction = {
          id: `${DB_CONTA_ID}-meta-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          tipo: valorAporte > 0 ? 'poupanca' : 'resgate_poupanca',
          valor: Math.abs(valorAporte),
          data: obterDataHojeLocal(),
          local: valorAporte > 0 ? `Aporte: ${alvo.nome}` : `Resgate: ${alvo.nome}`,
          categoria: valorAporte > 0 ? 'Meta Pessoal' : 'Uso Pessoal',
          tags: ['#Meta'],
          metodoPagamento: 'Pix/Débito',
          responsavel,
          origem: 'sistema',
          pendenteSync: false,
        };
        setTransacoes((prev) => [transacaoAporte, ...prev]);
        await salvarTransacoesNuvem([transacaoAporte]);
      }
    },
    [metas]
  );

  const excluirMetaIndividual = useCallback(
    async (metaId: string) => {
      const listaAtualizada = metas.filter((m) => m.id !== metaId);
      setMetas(listaAtualizada);
      await excluirMetaPoupancaNuvem(metaId);
    },
    [metas]
  );

  const salvarConfigPerfil = useCallback(
    async (novoP1: string, novoP2: string, novaSenha?: string) => {
      const p1Final = novoP1.trim() || 'Juan';
      const p2Final = novoP2.trim() || 'Noiva';
      setPessoa1(p1Final);
      setPessoa2(p2Final);
      setFiltroPessoaGlobal('Todos');
      if (novaSenha) {
        localStorage.setItem('@financas:senha_casal', novaSenha);
      }
      await persistirConfig({ pessoa1: p1Final, pessoa2: p2Final, senha: novaSenha });
    },
    [persistirConfig]
  );

  return {
    tema,
    alternarTema,
    autenticado,
    entrar,
    sair,
    pessoa1,
    pessoa2,
    mesSelecionado,
    setMesSelecionado,
    mudarMes,
    filtroPessoaGlobal,
    setFiltroPessoaGlobal,
    sincronizando,
    salvando,
    erroNuvem,
    carregarDadosNuvem,

    // Dados
    transacoes,
    transacoesDoMes,
    itensEnxoval,
    observacoesMes,
    saldosFimMes,
    saldosFimMesAtual,
    metaPoupanca,
    orcamentos,
    cartoes,
    metas,
    faturasTotais,

    // Resumos
    resumoMes,
    resumoPorPessoa,
    dadosPoupancaGlobal,
    contasFixasMesAnteriorPendentes,

    // Ações
    salvarTransacao,
    salvarCompraCredito,
    editarParcelasPorEscopo,
    excluirParcelasPorEscopo,
    converterPagamentoFaturaParaTransferencia,
    excluirTransacao,
    excluirTransacoesLote,
    alterarTransacoesLote,
    repetirContasFixas,
    importarExtrato,
    removerSaldoFimMes,
    salvarSaldoFimMesManual,
    salvarItemEnxoval,
    alternarCompradoEnxoval,
    excluirItemEnxoval,
    salvarObservacao,
    alternarResolvidoObs,
    excluirObservacao,
    salvarOrcamentos,
    salvarMetaPoupancaGlobal,
    salvarCartao,
    definirCartaoFavorito,
    excluirCartao,
    salvarTotalFatura,
    excluirTotalFatura,
    salvarMetaIndividual,
    aportarMetaIndividual,
    excluirMetaIndividual,
    salvarConfigPerfil,
  };
}
