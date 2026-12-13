import React, { useState, useMemo } from 'react';
import {
  Upload,
  ArrowLeftRight,
  Trash2,
  X,
  User,
  Calendar,
  Sparkles,
  AlertCircle,
  AlertTriangle,
  Check,
  FileText,
  Landmark,
  CreditCard as CreditCardIcon,
  CopyCheck,
  Info,
} from 'lucide-react';
import {
  type CreditCard,
  type FaturaCartaoTotal,
  type SaldoFinalBancoMes,
  type Transaction,
  type TransactionType,
  formatarDataBR,
  formatarMoeda,
  nomeMesAno,
  obterCategoriasPorTipo,
} from '../types';
import {
  type DecisaoConflitoSaldo,
  encontrarSaldoExistente,
  resolverSaldosImportados,
} from '../lib/saldosFechamento';
import { toCents, toReais } from '../lib/money';
import { DB_CONTA_ID } from '../lib/supabaseService';
import {
  defaultRulesRepository,
  learnFromConfirmedImport,
} from '../lib/categorization';
import {
  type InvoicePaymentActionId,
  formatCents,
  parseStatementFile,
  parseStatementText,
  reconcileInvoicePayments,
} from '../lib/statements';
import {
  type ReviewInvoicePayment,
  type ReviewItem,
  type ReviewStatementSummary,
  applyCategoryToSameKey,
  applyCrossAccountTransfers,
  buildReviewFromParsedStatement,
  finalizeReviewForImport,
  sortReviewItems,
} from '../lib/statements/importReview';
import { SegmentedPill, Pill } from './ui/Primitives';

interface ImportadorExtratoBancarioProps {
  mesSelecionado: string;
  pessoa1: string;
  pessoa2: string;
  transacoesExistentes: Transaction[];
  saldosMesAtual: SaldoFinalBancoMes[];
  todosSaldos: SaldoFinalBancoMes[];
  cartoes?: CreditCard[];
  faturasTotais?: FaturaCartaoTotal[];
  onImportar: (
    novosLancamentos: Transaction[],
    novosSaldosFimMes: SaldoFinalBancoMes[]
  ) => Promise<void>;
  onRemoverSaldoFimMes: (id: string) => Promise<void>;
  onConverterPagamentoFatura?: (transacaoId: string) => Promise<void>;
  triggerCompacto?: boolean;
}

export function ImportadorExtratoBancario({
  mesSelecionado,
  pessoa1,
  pessoa2,
  transacoesExistentes,
  saldosMesAtual,
  todosSaldos,
  cartoes = [],
  faturasTotais = [],
  onImportar,
  onRemoverSaldoFimMes,
  onConverterPagamentoFatura,
  triggerCompacto = false,
}: ImportadorExtratoBancarioProps) {
  const [modalAberto, setModalAberto] = useState(false);

  const [responsavelPadrao, setResponsavelPadrao] = useState<string>(pessoa1);
  const [mesAlvo, setMesAlvo] = useState<string>(mesSelecionado);

  const [abaEntrada, setAbaEntrada] = useState<'arquivos' | 'texto'>('arquivos');
  const [textoColado, setTextoColado] = useState('');
  const [summaries, setSummaries] = useState<ReviewStatementSummary[]>([]);
  const [itensPreview, setItensPreview] = useState<ReviewItem[]>([]);
  const [pagamentosFatura, setPagamentosFatura] = useState<ReviewInvoicePayment[]>([]);
  const [saldosDetectadosPreview, setSaldosDetectadosPreview] = useState<SaldoFinalBancoMes[]>([]);
  const [decisoesSaldo, setDecisoesSaldo] = useState<Record<string, DecisaoConflitoSaldo>>({});
  const [ignoradosOutroMes, setIgnoradosOutroMes] = useState(0);
  const [avisoMesAuto, setAvisoMesAuto] = useState<string | null>(null);
  const [rawExpandidoId, setRawExpandidoId] = useState<string | null>(null);
  const [confirmandoComErro, setConfirmandoComErro] = useState(false);
  const [convertidasAntigasIds, setConvertidasAntigasIds] = useState<Record<string, boolean>>({});
  const [lendoArquivos, setLendoArquivos] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const limparRevisao = () => {
    setSummaries([]);
    setItensPreview([]);
    setPagamentosFatura([]);
    setSaldosDetectadosPreview([]);
    setDecisoesSaldo({});
    setIgnoradosOutroMes(0);
    setAvisoMesAuto(null);
    setRawExpandidoId(null);
    setConfirmandoComErro(false);
    setConvertidasAntigasIds({});
  };

  const abrirModal = () => {
    setMesAlvo(mesSelecionado);
    setResponsavelPadrao(pessoa1);
    setAvisoMesAuto(null);
    setConfirmandoComErro(false);
    setModalAberto(true);
  };

  const adicionarLoteRevisao = (
    novosSummaries: ReviewStatementSummary[],
    novosItens: ReviewItem[],
    novosPagamentos: ReviewInvoicePayment[],
    novosSaldos: SaldoFinalBancoMes[],
    qtdOutroMes: number
  ) => {
    setSummaries((prev) => [...prev, ...novosSummaries]);
    setIgnoradosOutroMes((prev) => prev + qtdOutroMes);
    setConfirmandoComErro(false);

    if (novosPagamentos.length > 0) {
      setPagamentosFatura((prev) => [...prev, ...novosPagamentos]);
    }

    if (novosSaldos.length > 0) {
      setSaldosDetectadosPreview((prev) => {
        const mapa = new Map<string, SaldoFinalBancoMes>();
        [...prev, ...novosSaldos].forEach((s) => mapa.set(s.id, s));
        return Array.from(mapa.values());
      });
    }

    setItensPreview((prev) => sortReviewItems(applyCrossAccountTransfers([...prev, ...novosItens])));
  };

  const handleUploadArquivos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setLendoArquivos(true);
    setAvisoMesAuto(null);

    try {
      const learnedRules = await defaultRulesRepository.list();
      const novosSummaries: ReviewStatementSummary[] = [];
      const novosItens: ReviewItem[] = [];
      const novosPagamentos: ReviewInvoicePayment[] = [];
      const novosSaldos: SaldoFinalBancoMes[] = [];
      let totalOutroMes = 0;
      let mesUsado = mesAlvo;

      for (const file of Array.from(files)) {
        const parsed = await parseStatementFile(file);
        const statementId = `stmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

        let review = buildReviewFromParsedStatement(parsed, {
          statementId,
          fileName: file.name,
          mesAlvo: mesUsado,
          contaId: DB_CONTA_ID,
          pessoa1,
          pessoa2,
          responsavelPadrao,
          cartoes,
          faturasTotais,
          transacoesExistentes,
          learnedRules,
        });

        // Se o extrato for de outro mês, ajusta o filtro automaticamente (mantém fluxo atual)
        if (
          review.items.length === 0 &&
          review.invoicePayments.length === 0 &&
          review.mesDetectado &&
          review.mesDetectado !== mesUsado
        ) {
          mesUsado = review.mesDetectado;
          setMesAlvo(review.mesDetectado);
          setAvisoMesAuto(
            `Detectamos lançamentos de ${nomeMesAno(review.mesDetectado)} e ajustamos o filtro do mês automaticamente.`
          );
          review = buildReviewFromParsedStatement(parsed, {
            statementId,
            fileName: file.name,
            mesAlvo: mesUsado,
            contaId: DB_CONTA_ID,
            pessoa1,
            pessoa2,
            responsavelPadrao,
            cartoes,
            faturasTotais,
            transacoesExistentes,
            learnedRules,
          });
        }

        novosSummaries.push(review.summary);
        novosItens.push(...review.items);
        novosPagamentos.push(...review.invoicePayments);
        totalOutroMes += review.ignoradosOutroMes;
        if (review.saldoFimMes) novosSaldos.push(review.saldoFimMes);
      }

      adicionarLoteRevisao(
        novosSummaries,
        novosItens,
        novosPagamentos,
        novosSaldos,
        totalOutroMes
      );
    } catch (err) {
      console.error(err);
      alert(
        'Não foi possível ler um dos arquivos. Verifique se o PDF não está corrompido ou protegido por senha.'
      );
    } finally {
      setLendoArquivos(false);
      e.target.value = '';
    }
  };

  const handleProcessarTextoColado = async () => {
    if (!textoColado.trim()) return;
    const learnedRules = await defaultRulesRepository.list();
    const parsed = parseStatementText(textoColado, { fileName: 'Texto Colado' });
    const statementId = `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let mesUsado = mesAlvo;

    let review = buildReviewFromParsedStatement(parsed, {
      statementId,
      fileName: 'Texto Colado',
      mesAlvo: mesUsado,
      contaId: DB_CONTA_ID,
      pessoa1,
      pessoa2,
      responsavelPadrao,
      cartoes,
      faturasTotais,
      transacoesExistentes,
      learnedRules,
    });

    if (
      review.items.length === 0 &&
      review.invoicePayments.length === 0 &&
      review.mesDetectado &&
      review.mesDetectado !== mesUsado
    ) {
      mesUsado = review.mesDetectado;
      setMesAlvo(review.mesDetectado);
      setAvisoMesAuto(
        `Detectamos lançamentos de ${nomeMesAno(review.mesDetectado)} e ajustamos o mês automaticamente.`
      );
      review = buildReviewFromParsedStatement(parsed, {
        statementId,
        fileName: 'Texto Colado',
        mesAlvo: mesUsado,
        contaId: DB_CONTA_ID,
        pessoa1,
        pessoa2,
        responsavelPadrao,
        cartoes,
        faturasTotais,
        transacoesExistentes,
        learnedRules,
      });
    }

    adicionarLoteRevisao(
      [review.summary],
      review.items,
      review.invoicePayments,
      review.saldoFimMes ? [review.saldoFimMes] : [],
      review.ignoradosOutroMes
    );
    setTextoColado('');
  };

  const atualizarItemPreview = (idTemp: string, campos: Partial<ReviewItem>) => {
    setItensPreview((prev) =>
      prev.map((item) => (item.idTemp === idTemp ? { ...item, ...campos, revisado: true } : item))
    );
  };

  const removerItemPreview = (idTemp: string) => {
    setItensPreview((prev) => prev.filter((item) => item.idTemp !== idTemp));
  };

  const aplicarCategoriaEmTodosIguais = (item: ReviewItem) => {
    if (!item.normalizedKey || !item.categoria) return;
    setItensPreview((prev) =>
      applyCategoryToSameKey(prev, item.normalizedKey, item.tipo, item.categoria)
    );
  };

  const atualizarSaldoPreview = (idSaldo: string, novoValor: number) => {
    setSaldosDetectadosPreview((prev) =>
      prev.map((s) => (s.id === idSaldo ? { ...s, saldoFinal: novoValor } : s))
    );
  };

  const selecionarCartaoPagamentoFatura = (idTemp: string, cardId: string) => {
    setPagamentosFatura((prev) =>
      prev.map((p) => {
        if (p.idTemp !== idTemp) return p;
        const [recalc] = reconcileInvoicePayments({
          entries: [p.reconciliation.entry],
          cartoes,
          transacoesExistentes,
          faturasTotais,
          manualCardSelection: { 0: cardId },
        });
        if (!recalc) return p;
        return {
          ...p,
          selectedCardId: cardId,
          reconciliation: { ...recalc, entryIndex: p.reconciliation.entryIndex },
          selectedAction: recalc.acaoPreSelecionada,
        };
      })
    );
  };

  const selecionarAcaoPagamentoFatura = (idTemp: string, action: InvoicePaymentActionId) => {
    setPagamentosFatura((prev) =>
      prev.map((p) => (p.idTemp === idTemp ? { ...p, selectedAction: action, ignored: false } : p))
    );
  };

  const alternarIgnorarPagamentoFatura = (idTemp: string) => {
    setPagamentosFatura((prev) =>
      prev.map((p) => (p.idTemp === idTemp ? { ...p, ignored: !p.ignored } : p))
    );
  };

  const contagemPorKey = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const i of itensPreview) {
      if (!i.normalizedKey) continue;
      mapa.set(i.normalizedKey, (mapa.get(i.normalizedKey) ?? 0) + 1);
    }
    return mapa;
  }, [itensPreview]);

  const todasIssues = useMemo(
    () => summaries.flatMap((s) => s.issues.map((issue) => ({ summary: s, issue }))),
    [summaries]
  );

  const qtdErros = useMemo(
    () => todasIssues.filter((x) => x.issue.severity === 'error').length,
    [todasIssues]
  );

  const pagamentosPendentesDecisao = useMemo(
    () => pagamentosFatura.filter((p) => !p.ignored && !p.selectedAction).length,
    [pagamentosFatura]
  );

  const resumoPreview = useMemo(() => {
    const sel = itensPreview.filter((i) => i.selecionado);
    const pagsAtivos = pagamentosFatura.filter((p) => !p.ignored && Boolean(p.selectedAction));
    return {
      total: sel.length + pagsAtivos.length,
      despesas: sel.filter((i) => i.tipo === 'despesa').length,
      receitas: sel.filter((i) => i.tipo === 'receita').length,
      transferencias: sel.filter((i) => i.tipo === 'transferencia_interna').length,
      poupanca: sel.filter((i) => i.tipo === 'poupanca' || i.tipo === 'resgate_poupanca').length,
      semCategoria: sel.filter((i) => !i.categoria && i.tipo !== 'transferencia_interna').length,
    };
  }, [itensPreview, pagamentosFatura]);

  const handleConfirmarImportacao = async () => {
    if (pagamentosPendentesDecisao > 0) return;
    if (resumoPreview.total === 0 && saldosDetectadosPreview.length === 0) return;

    // Regra 2 da Fase 8: com `error`, o botão de confirmar pede segundo clique
    if (qtdErros > 0 && !confirmandoComErro) {
      setConfirmandoComErro(true);
      return;
    }

    setSalvando(true);
    try {
      const { transactions, learningEntries } = finalizeReviewForImport(
        itensPreview,
        pagamentosFatura
      );
      const saldosFinais = resolverSaldosImportados(
        saldosDetectadosPreview,
        todosSaldos,
        decisoesSaldo
      );

      await onImportar(transactions, saldosFinais);
      if (learningEntries.length > 0) {
        await learnFromConfirmedImport(learningEntries, defaultRulesRepository);
      }

      limparRevisao();
      setModalAberto(false);
    } finally {
      setSalvando(false);
    }
  };

  const somaSaldosMes = saldosMesAtual.reduce((acc, s) => acc + s.saldoFinal, 0);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={abrirModal}
        className={
          triggerCompacto
            ? 'pressable text-xs font-semibold text-ink hover:opacity-75 inline-flex items-center gap-1 cursor-pointer'
            : 'pressable inline-flex items-center gap-2 bg-ink hover:opacity-90 px-3.5 py-2 rounded-full text-xs font-semibold cursor-pointer'
        }
      >
        <Upload size={14} />
        <span>{triggerCompacto ? 'Importar extrato' : 'Importar PDF (Inter / Itaú)'}</span>
      </button>

      {!triggerCompacto && saldosMesAtual.length > 0 && (
        <div className="inline-flex flex-wrap items-center gap-2 bg-card border border-subtle px-3 py-1.5 rounded-full text-[11px] text-muted">
          <Landmark size={13} className="text-positive shrink-0" />
          <span>Saldo fim do mês:</span>
          {saldosMesAtual.map((s) => (
            <span
              key={s.id}
              className="inline-flex items-center gap-1 bg-surface px-2 py-0.5 rounded-full font-semibold text-ink"
              title={`Fechamento ${s.banco} (${s.responsavel}) em ${s.dataUltimoDia
                .split('-')
                .reverse()
                .join('/')}`}
            >
              <span>{s.banco}:</span>
              <strong className={s.saldoFinal >= 0 ? 'text-positive' : 'text-accent'}>
                {formatarMoeda(s.saldoFinal)}
              </strong>
              <button
                type="button"
                onClick={() => onRemoverSaldoFimMes(s.id)}
                className="text-faint hover:text-accent cursor-pointer ml-0.5"
                title="Remover saldo"
              >
                <X size={11} />
              </button>
            </span>
          ))}
          {saldosMesAtual.length > 1 && (
            <span className="font-bold text-ink pl-1 border-l border-subtle">
              Total: {formatarMoeda(somaSaldosMes)}
            </span>
          )}
        </div>
      )}

      {modalAberto && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setModalAberto(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-subtle w-full max-w-4xl rounded-t-[28px] sm:rounded-[26px] p-5 md:p-6 space-y-4 shadow-2xl max-h-[94vh] flex flex-col"
          >
            {/* CABEÇALHO */}
            <div className="flex items-center justify-between border-b border-subtle pb-3 shrink-0">
              <div>
                <h3 className="font-bold text-base md:text-lg text-ink flex items-center gap-2 flex-wrap">
                  <Sparkles size={18} className="text-positive" />
                  Importar Extratos (Inter, Itaú PDF / OFX / CSV / XLSX)
                </h3>
                <p className="text-xs text-muted">
                  Saldos são conferidos automaticamente e suas correções de categoria são
                  aprendidas para as próximas importações.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalAberto(false)}
                className="w-8 h-8 rounded-full bg-surface text-muted hover:text-ink flex items-center justify-center cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {/* CORPO */}
            <div className="space-y-4 overflow-y-auto pr-1 flex-1">
              {/* CONFIGURAÇÃO */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-surface p-3.5 rounded-[18px]">
                <div>
                  <label className="text-[11px] text-muted font-semibold block mb-1.5">
                    1. Titular padrão
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[pessoa1, pessoa2].map((resp) => (
                      <button
                        key={resp}
                        type="button"
                        onClick={() => setResponsavelPadrao(resp)}
                        className={`pressable py-2 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                          responsavelPadrao === resp ? 'bg-ink' : 'bg-card text-muted'
                        }`}
                      >
                        <User size={13} />
                        <span className="truncate">{resp}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[11px] text-muted font-semibold flex items-center gap-1 mb-1.5">
                    <Calendar size={12} /> 2. Mês de referência
                  </label>
                  <input
                    type="month"
                    value={mesAlvo}
                    onChange={(e) => setMesAlvo(e.target.value)}
                    className="field-input bg-card w-full px-3 py-2 text-xs font-bold"
                  />
                </div>
              </div>

              {/* ENTRADA */}
              <div className="space-y-3">
                <SegmentedPill
                  compact
                  className="max-w-xs"
                  options={[
                    { value: 'arquivos', label: 'Subir Arquivos' },
                    { value: 'texto', label: 'Colar Texto' },
                  ]}
                  value={abaEntrada}
                  onChange={(v) => setAbaEntrada(v as 'arquivos' | 'texto')}
                />

                {abaEntrada === 'arquivos' ? (
                  <label className="border-2 border-dashed border-strong hover:border-[var(--ink)] bg-surface/60 rounded-[20px] p-5 flex flex-col items-center justify-center text-center cursor-pointer transition">
                    <FileText size={26} className="text-ink mb-1.5" />
                    <p className="text-xs md:text-sm font-bold text-ink">
                      {lendoArquivos
                        ? 'Lendo extratos e validando saldos...'
                        : 'Clique para selecionar PDFs do Inter/Itaú, OFX, CSV ou XLSX'}
                    </p>
                    <p className="text-[11px] text-muted mt-1">
                      Você pode subir mais de um arquivo juntos — o mês é ajustado automaticamente
                      se precisar.
                    </p>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.csv,.ofx,.ofc,.txt,.xlsx,.xls"
                      onChange={handleUploadArquivos}
                      disabled={lendoArquivos}
                      className="hidden"
                    />
                  </label>
                ) : (
                  <div className="space-y-2">
                    <textarea
                      rows={4}
                      placeholder="Cole aqui o texto copiado do extrato..."
                      value={textoColado}
                      onChange={(e) => setTextoColado(e.target.value)}
                      className="field-input w-full p-3 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void handleProcessarTextoColado()}
                      className="pressable bg-ink px-4 py-2 rounded-full text-xs font-semibold cursor-pointer"
                    >
                      Processar texto
                    </button>
                  </div>
                )}
              </div>

              {avisoMesAuto && (
                <div className="bg-sky-soft rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2">
                  <Sparkles size={15} className="shrink-0" />
                  <span>{avisoMesAuto}</span>
                </div>
              )}

              {/* 1 & 2. SELO DO DOCUMENTO + RESUMO DE QUALIDADE + ISSUES */}
              {summaries.length > 0 && (
                <div className="space-y-2">
                  {summaries.map((s) => {
                    const errors = s.issues.filter((i) => i.severity === 'error');
                    const warnings = s.issues.filter((i) => i.severity === 'warning');
                    return (
                      <div
                        key={s.id}
                        className="bg-surface border border-subtle rounded-[16px] p-3 space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Pill tone="ink">
                              {s.kind === 'card_statement' ? 'Fatura de cartão' : 'Extrato de conta'}
                            </Pill>
                            <strong className="text-ink">{s.bankLabel}</strong>
                            <span className="text-muted">({s.fileName})</span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <Pill tone="neutral">{s.totalEntries} lançamento(s)</Pill>
                            {s.period && (
                              <Pill tone="neutral">
                                {formatarDataBR(s.period.start)} a {formatarDataBR(s.period.end)}
                              </Pill>
                            )}
                            {s.balanceCheck === 'ok' && (
                              <Pill tone="positive">✔ Saldo conferido</Pill>
                            )}
                            {s.balanceCheck === 'error' && (
                              <Pill tone="accent">✖ Divergência de saldo</Pill>
                            )}
                          </div>
                        </div>

                        {errors.length > 0 && (
                          <div className="bg-accent-soft rounded-xl px-3 py-2 space-y-1 text-[11px]">
                            {errors.map((err, idx) => (
                              <div key={idx} className="space-y-0.5">
                                <p className="font-bold flex items-center gap-1.5">
                                  <AlertCircle size={13} className="shrink-0" />
                                  <span>
                                    [{err.code}] {err.message}
                                  </span>
                                </p>
                                {err.rawLine && (
                                  <p className="font-mono text-[10px] opacity-85 pl-5 break-all">
                                    Linha original: {err.rawLine}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {warnings.length > 0 && (
                          <div className="bg-amber-soft rounded-xl px-3 py-2 space-y-1 text-[11px]">
                            {warnings.map((warn, idx) => (
                              <div key={idx} className="space-y-0.5">
                                <p className="font-semibold flex items-center gap-1.5">
                                  <AlertTriangle size={13} className="shrink-0" />
                                  <span>
                                    [{warn.code}] {warn.message}
                                  </span>
                                </p>
                                {warn.rawLine && (
                                  <p className="font-mono text-[10px] opacity-85 pl-5 break-all">
                                    Texto original: {warn.rawLine}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 3. PAGAMENTOS DE FATURA DETECTADOS (FASE 6) */}
              {pagamentosFatura.length > 0 && (
                <div className="bg-surface border border-[var(--amber)]/50 rounded-[18px] p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                      <CreditCardIcon size={15} className="text-accent" />
                      Pagamentos de fatura detectados ({pagamentosFatura.length})
                    </span>
                    {pagamentosPendentesDecisao > 0 && (
                      <Pill tone="amber">
                        {pagamentosPendentesDecisao} aguardando sua escolha
                      </Pill>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    {pagamentosFatura.map((p) => {
                      const rec = p.reconciliation;
                      const pct = Math.round(rec.cobertura * 100);
                      const precisaEscolha = !p.ignored && !p.selectedAction;

                      return (
                        <div
                          key={p.idTemp}
                          className={`bg-card border rounded-2xl p-3 space-y-2.5 text-xs ${
                            p.ignored
                              ? 'opacity-50 border-subtle'
                              : precisaEscolha
                              ? 'border-[var(--amber)]'
                              : 'border-subtle'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-bold text-ink">
                                {rec.entry.rawDescription}{' '}
                                <span className="text-muted font-normal">
                                  · {formatarDataBR(rec.entry.date)}
                                </span>
                              </p>
                              <p className="text-[11px] text-muted mt-0.5 tabular-nums">
                                Pago: <strong className="text-ink">{formatCents(rec.valorPagoCents)}</strong>
                                {rec.matched && (
                                  <>
                                    {' '}
                                    · Lançado ({rec.matched.card.nome}, {rec.matched.ciclo.rotulo}):{' '}
                                    <strong className="text-ink">
                                      {formatCents(rec.lancadoCents)}
                                    </strong>{' '}
                                    ({pct}%)
                                  </>
                                )}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => alternarIgnorarPagamentoFatura(p.idTemp)}
                              className="text-[11px] font-semibold text-muted hover:text-accent cursor-pointer shrink-0"
                            >
                              {p.ignored ? 'Incluir novamente' : 'Ignorar'}
                            </button>
                          </div>

                          <p className="text-[11.5px] text-ink">{rec.mensagem}</p>

                          {rec.avisoDivergenciaTotal &&
                            rec.decision !== 'partial_payment_warning' && (
                              <p className="text-[11px] bg-amber-soft rounded-lg px-2.5 py-1.5 font-semibold">
                                {rec.avisoDivergenciaTotal}
                              </p>
                            )}

                          {/* Desambiguação de cartão/ciclo */}
                          {rec.decision === 'ambiguous_card_ask' && rec.candidates.length > 0 && (
                            <div className="space-y-1.5">
                              <span className="text-[11px] font-semibold text-muted block">
                                A qual cartão pertence este pagamento?
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {rec.candidates.map((cand) => (
                                  <button
                                    key={cand.card.id}
                                    type="button"
                                    onClick={() =>
                                      selecionarCartaoPagamentoFatura(p.idTemp, cand.card.id)
                                    }
                                    className={`pressable px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                                      p.selectedCardId === cand.card.id
                                        ? 'bg-ink'
                                        : 'bg-surface text-ink'
                                    }`}
                                  >
                                    {cand.card.nome} ({cand.ciclo.rotulo} · lançado{' '}
                                    {formatCents(cand.ciclo.lancadoCents)})
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Aviso de contagem dupla com lançamento antigo (cenário F) */}
                          {rec.despesaAntigaExistente &&
                            rec.sugerirConverterDespesaAntiga &&
                            !convertidasAntigasIds[rec.despesaAntigaExistente.id] && (
                              <div className="bg-amber-soft rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <span className="font-semibold">
                                  Já existe uma despesa antiga de{' '}
                                  {formatarMoeda(rec.despesaAntigaExistente.valor)} (
                                  {rec.despesaAntigaExistente.local} em{' '}
                                  {formatarDataBR(rec.despesaAntigaExistente.data)}). Converter em
                                  transferência interna para evitar contagem dupla?
                                </span>
                                {onConverterPagamentoFatura && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const idAnt = rec.despesaAntigaExistente!.id;
                                      await onConverterPagamentoFatura(idAnt);
                                      setConvertidasAntigasIds((prev) => ({
                                        ...prev,
                                        [idAnt]: true,
                                      }));
                                    }}
                                    className="pressable px-2.5 py-1 rounded-full bg-ink text-[10.5px] font-semibold cursor-pointer shrink-0"
                                  >
                                    Converter lançamento antigo (⇄)
                                  </button>
                                )}
                              </div>
                            )}

                          {/* Ações oferecidas (sem pré-seleção quando cobertura entre 0 e 100%) */}
                          {!p.ignored && rec.decision !== 'ambiguous_card_ask' && (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-1.5">
                              {rec.acoesDisponiveis.map((acao) => {
                                const selecionada = p.selectedAction === acao.id;
                                const desabilitada =
                                  acao.id === 'expense_difference_only' &&
                                  rec.valorPagoCents - rec.lancadoCents <= 0;
                                if (desabilitada) return null;
                                return (
                                  <button
                                    key={acao.id}
                                    type="button"
                                    onClick={() => selecionarAcaoPagamentoFatura(p.idTemp, acao.id)}
                                    className={`pressable text-left rounded-xl px-2.5 py-2 border transition cursor-pointer ${
                                      selecionada
                                        ? 'bg-ink border-transparent'
                                        : 'bg-surface border-subtle text-ink hover:border-strong'
                                    }`}
                                  >
                                    <span className="text-[11px] font-bold block leading-snug">
                                      {acao.label}
                                    </span>
                                    <span
                                      className={`text-[10px] block mt-0.5 leading-snug ${
                                        selecionada ? 'opacity-85' : 'text-muted'
                                      }`}
                                    >
                                      {acao.description}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 8. SALDO DE FIM DE MÊS (REGRA DA FASE 1: MANTER OU SUBSTITUIR) */}
              {saldosDetectadosPreview.length > 0 && (
                <div className="bg-positive-soft rounded-[18px] p-3.5 space-y-2">
                  <span className="text-xs font-bold flex items-center gap-1.5">
                    <Landmark size={15} />
                    Saldo final do último dia do mês (salvo separado — NÃO soma em receitas nem
                    despesas)
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {saldosDetectadosPreview.map((s) => {
                      const existente = encontrarSaldoExistente(
                        todosSaldos,
                        s.mes,
                        s.banco,
                        s.responsavel
                      );
                      const decisao = decisoesSaldo[s.id] ?? 'manter';
                      const vaiManterExistente = Boolean(existente && decisao === 'manter');

                      return (
                        <div
                          key={s.id}
                          className="bg-card border border-subtle rounded-xl px-3 py-2 space-y-2 text-ink"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <p className="text-xs font-bold">
                                {s.banco}{' '}
                                <span className="text-muted font-normal">({s.responsavel})</span>
                              </p>
                              <p className="text-[10.5px] text-muted">
                                Fechamento em {formatarDataBR(s.dataUltimoDia)}
                              </p>
                            </div>
                            <div className="flex items-center gap-1">
                              <span className="text-xs text-muted">R$</span>
                              <input
                                type="number"
                                step="0.01"
                                disabled={vaiManterExistente}
                                value={s.saldoFinal}
                                onChange={(e) =>
                                  atualizarSaldoPreview(s.id, parseFloat(e.target.value) || 0)
                                }
                                className="field-input w-24 px-2 py-1 text-xs font-bold text-right tabular-nums disabled:opacity-50"
                              />
                            </div>
                          </div>

                          {existente && (
                            <div className="bg-amber-soft rounded-lg px-2.5 py-2 space-y-1.5">
                              <p className="text-[11px] font-semibold">
                                Já existe saldo{' '}
                                {existente.origem === 'importacao' ? 'importado' : 'manual'} de{' '}
                                {formatarMoeda(existente.saldoFinal)}
                              </p>
                              <div className="flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDecisoesSaldo((prev) => ({ ...prev, [s.id]: 'manter' }))
                                  }
                                  className={`flex-1 py-1 px-2 rounded-lg text-[10.5px] font-semibold cursor-pointer ${
                                    decisao === 'manter' ? 'bg-ink' : 'bg-card text-muted'
                                  }`}
                                >
                                  Manter existente
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDecisoesSaldo((prev) => ({ ...prev, [s.id]: 'substituir' }))
                                  }
                                  className={`flex-1 py-1 px-2 rounded-lg text-[10.5px] font-semibold cursor-pointer ${
                                    decisao === 'substituir' ? 'bg-ink' : 'bg-card text-muted'
                                  }`}
                                >
                                  Substituir
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {ignoradosOutroMes > 0 && (
                <div className="bg-surface rounded-xl px-3.5 py-2 text-[11.5px] text-muted flex flex-wrap items-center gap-2">
                  <AlertCircle size={14} className="shrink-0 text-ink" />
                  <span>
                    <strong>{ignoradosOutroMes}</strong> lançamento(s) de outro mês filtrados pelo
                    mês de referência ({nomeMesAno(mesAlvo)}).
                  </span>
                </div>
              )}

              {/* 4, 5, 6, 7. REVISÃO DOS LANÇAMENTOS (ORDENADOS: SEM CATEGORIA -> BAIXA -> MÉDIA -> AUTOMÁTICOS) */}
              {itensPreview.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-xs md:text-sm font-bold text-ink">
                        Lançamentos ({itensPreview.filter((i) => i.selecionado).length} de{' '}
                        {itensPreview.length} selecionados)
                      </h4>
                      {resumoPreview.semCategoria > 0 && (
                        <Pill tone="accent">{resumoPreview.semCategoria} sem categoria</Pill>
                      )}
                      {resumoPreview.transferencias > 0 && (
                        <Pill tone="amber">
                          <ArrowLeftRight size={11} />
                          {resumoPreview.transferencias} entre contas (neutras)
                        </Pill>
                      )}
                      {itensPreview.some((i) => i.jaImportado) && (
                        <Pill tone="neutral">
                          {itensPreview.filter((i) => i.jaImportado).length} duplicata(s)
                          desmarcada(s)
                        </Pill>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          const todos = itensPreview.every((i) => i.selecionado);
                          setItensPreview((prev) =>
                            prev.map((i) => ({ ...i, selecionado: !todos }))
                          );
                        }}
                        className="text-xs font-semibold text-ink hover:underline cursor-pointer"
                      >
                        {itensPreview.every((i) => i.selecionado)
                          ? 'Desmarcar todos'
                          : 'Marcar todos'}
                      </button>
                      <button
                        type="button"
                        onClick={limparRevisao}
                        className="text-xs font-semibold text-accent hover:underline cursor-pointer"
                      >
                        Limpar
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                    {itensPreview.map((item) => {
                      const qtdMesmaChave = item.normalizedKey
                        ? (contagemPorKey.get(item.normalizedKey) ?? 0)
                        : 0;
                      const temBalanceMismatch = item.rowIssues.some(
                        (i) => i.code === 'BALANCE_MISMATCH'
                      );
                      const semCategoria =
                        !item.categoria && item.tipo !== 'transferencia_interna';
                      const expandido = rawExpandidoId === item.idTemp;

                      return (
                        <div
                          key={item.idTemp}
                          className={`border rounded-2xl p-2.5 space-y-1.5 transition ${
                            !item.selecionado
                              ? 'bg-surface/40 border-subtle opacity-50'
                              : temBalanceMismatch
                              ? 'bg-accent-soft/40 border-[var(--accent)]'
                              : semCategoria
                              ? 'bg-surface border-[var(--amber)]/70'
                              : item.tipo === 'transferencia_interna'
                              ? 'bg-surface border-[var(--amber)]/40'
                              : 'bg-surface border-subtle'
                          }`}
                        >
                          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-1 min-w-0">
                              <input
                                type="checkbox"
                                checked={item.selecionado}
                                onChange={(e) =>
                                  atualizarItemPreview(item.idTemp, {
                                    selecionado: e.target.checked,
                                  })
                                }
                                className="w-4 h-4 accent-[var(--ink)] shrink-0 cursor-pointer"
                              />
                              <input
                                type="date"
                                value={item.data}
                                onChange={(e) =>
                                  atualizarItemPreview(item.idTemp, { data: e.target.value })
                                }
                                className="field-input bg-card px-2 py-1 text-[11px] font-semibold w-[112px] shrink-0"
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    title={`Texto original: ${item.rawDescription}`}
                                    value={item.local}
                                    onChange={(e) =>
                                      atualizarItemPreview(item.idTemp, { local: e.target.value })
                                    }
                                    className="field-input bg-card w-full px-2.5 py-1 text-xs font-semibold"
                                  />
                                  {item.parcelaInfo && (
                                    <Pill tone="neutral" className="shrink-0">
                                      {item.parcelaInfo}
                                    </Pill>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRawExpandidoId(expandido ? null : item.idTemp)
                                    }
                                    title="Ver descrição crua do extrato"
                                    className="p-1 text-faint hover:text-ink cursor-pointer shrink-0"
                                  >
                                    <Info size={13} />
                                  </button>
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <select
                                value={item.tipo}
                                onChange={(e) => {
                                  const novoTipo = e.target.value as TransactionType;
                                  atualizarItemPreview(item.idTemp, {
                                    tipo: novoTipo,
                                    categoria: obterCategoriasPorTipo(novoTipo)[0],
                                  });
                                }}
                                className="field-input bg-card px-2 py-1 text-[11px] font-bold"
                              >
                                <option value="despesa">Gasto (−)</option>
                                <option value="receita">Entrada (+)</option>
                                <option value="transferencia_interna">Neutro (⇄)</option>
                                <option value="poupanca">Poupança</option>
                                <option value="resgate_poupanca">Resgate</option>
                              </select>

                              <select
                                value={item.categoria}
                                onChange={(e) =>
                                  atualizarItemPreview(item.idTemp, { categoria: e.target.value })
                                }
                                className={`field-input bg-card px-2 py-1 text-[11px] max-w-[140px] ${
                                  semCategoria ? 'border-[var(--accent)] font-bold' : ''
                                }`}
                              >
                                <option value="">Sem categoria…</option>
                                {obterCategoriasPorTipo(item.tipo).map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </select>

                              <select
                                value={item.responsavel}
                                onChange={(e) =>
                                  atualizarItemPreview(item.idTemp, { responsavel: e.target.value })
                                }
                                className="field-input bg-card px-2 py-1 text-[11px] font-semibold"
                              >
                                {[pessoa1, pessoa2].map((r) => (
                                  <option key={r} value={r}>
                                    {r}
                                  </option>
                                ))}
                              </select>

                              <div className="flex items-center gap-1 bg-card border border-subtle rounded-xl px-2 py-1">
                                <span className="text-[10px] text-muted font-semibold">R$</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={toReais(item.amountCents)}
                                  onChange={(e) =>
                                    atualizarItemPreview(item.idTemp, {
                                      amountCents: Math.max(
                                        0,
                                        toCents(parseFloat(e.target.value) || 0)
                                      ),
                                    })
                                  }
                                  className="w-[68px] bg-transparent text-xs font-bold text-ink text-right tabular-nums focus:outline-none"
                                />
                              </div>

                              <button
                                type="button"
                                onClick={() => removerItemPreview(item.idTemp)}
                                className="p-1 text-faint hover:text-accent cursor-pointer"
                                title="Remover linha"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>

                          {/* Linha secundária: reason + sugestão opcional + aplicar a todos com mesma key + duplicata */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pl-6 text-[10.5px]">
                            <div className="flex flex-wrap items-center gap-2 text-muted">
                              <span>
                                {item.reason} ({item.origemArquivo})
                              </span>
                              {semCategoria && item.suggestedCategory && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    atualizarItemPreview(item.idTemp, {
                                      categoria: item.suggestedCategory!,
                                    })
                                  }
                                  className="text-ink font-semibold bg-amber-soft px-2 py-0.5 rounded-full cursor-pointer"
                                >
                                  Usar sugestão: {item.suggestedCategory}
                                </button>
                              )}
                              {item.jaImportado && (
                                <span className="text-sky-accent font-semibold">
                                  Possível duplicata já cadastrada neste mês
                                </span>
                              )}
                            </div>

                            {qtdMesmaChave > 1 && item.categoria && (
                              <button
                                type="button"
                                onClick={() => aplicarCategoriaEmTodosIguais(item)}
                                className="inline-flex items-center gap-1 text-ink font-semibold hover:underline cursor-pointer shrink-0"
                                title={`Aplicar "${item.categoria}" a todos os ${qtdMesmaChave} itens com chave "${item.normalizedKey}"`}
                              >
                                <CopyCheck size={11} />
                                Aplicar a todos ({qtdMesmaChave})
                              </button>
                            )}
                          </div>

                          {/* Expansão da descrição crua ou alerta BALANCE_MISMATCH */}
                          {(expandido || temBalanceMismatch) && (
                            <div className="pl-6 space-y-1 text-[10.5px]">
                              <p className="font-mono text-muted break-all">
                                Original: {item.rawDescription}
                              </p>
                              {item.rowIssues.map((iss, idx) => (
                                <p key={idx} className="text-accent font-semibold">
                                  [{iss.code}] {iss.message}
                                  {iss.rawLine ? ` — ${iss.rawLine}` : ''}
                                </p>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* RODAPÉ */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-subtle shrink-0">
              <span className="text-xs text-muted">
                {pagamentosPendentesDecisao > 0
                  ? `Escolha uma ação para ${pagamentosPendentesDecisao} pagamento(s) de fatura antes de confirmar`
                  : resumoPreview.total > 0
                  ? `${resumoPreview.despesas} gasto(s), ${resumoPreview.receitas} entrada(s), ${resumoPreview.poupanca} poupança e ${resumoPreview.transferencias} neutra(s)`
                  : 'Selecione os extratos acima para visualizar antes de salvar'}
              </span>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setModalAberto(false)}
                  className="pressable px-4 py-2.5 rounded-full bg-surface text-xs font-semibold text-muted hover:text-ink cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={
                    (resumoPreview.total === 0 && saldosDetectadosPreview.length === 0) ||
                    pagamentosPendentesDecisao > 0 ||
                    salvando
                  }
                  onClick={() => void handleConfirmarImportacao()}
                  className={`pressable px-5 py-2.5 rounded-full disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                    confirmandoComErro
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-ink'
                  }`}
                >
                  <Check size={15} />
                  {salvando
                    ? 'Salvando...'
                    : confirmandoComErro
                    ? `Confirmar mesmo com ${qtdErros} erro(s)`
                    : `Confirmar e salvar (${resumoPreview.total})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
