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
  Check,
  FileText,
  Landmark,
} from 'lucide-react';
import {
  type Transaction,
  type TransactionType,
  type PaymentMethod,
  type SaldoFinalBancoMes,
  obterCategoriasPorTipo,
  formatarMoeda,
  nomeMesAno,
} from '../types';
import {
  type ItemPreview,
  parseStructuredPdfRows,
  parsePlainTextStatement,
  parseOfxContent,
  parseSpreadsheetBuffer,
  cruzarTransferenciasEMarcarDuplicatas,
} from '../lib/statementParser';
import { extrairLinhasEstruturadasPDF } from '../lib/pdfBrowserExtractor';
import {
  type DecisaoConflitoSaldo,
  encontrarSaldoExistente,
  resolverSaldosImportados,
} from '../lib/saldosFechamento';
import { SegmentedPill, Pill } from './ui/Primitives';

interface ImportadorExtratoBancarioProps {
  mesSelecionado: string;
  pessoa1: string;
  pessoa2: string;
  transacoesExistentes: Transaction[];
  saldosMesAtual: SaldoFinalBancoMes[];
  todosSaldos: SaldoFinalBancoMes[];
  onImportar: (
    novosLancamentos: Transaction[],
    novosSaldosFimMes: SaldoFinalBancoMes[]
  ) => Promise<void>;
  onRemoverSaldoFimMes: (id: string) => Promise<void>;
  triggerCompacto?: boolean;
}

export function ImportadorExtratoBancario({
  mesSelecionado,
  pessoa1,
  pessoa2,
  transacoesExistentes,
  saldosMesAtual,
  todosSaldos,
  onImportar,
  onRemoverSaldoFimMes,
  triggerCompacto = false,
}: ImportadorExtratoBancarioProps) {
  const [modalAberto, setModalAberto] = useState(false);

  const [responsavelPadrao, setResponsavelPadrao] = useState<string>(pessoa1);
  const [mesAlvo, setMesAlvo] = useState<string>(mesSelecionado);
  const [metodoPadrao, setMetodoPadrao] = useState<PaymentMethod>('Pix/Débito');

  const [abaEntrada, setAbaEntrada] = useState<'arquivos' | 'texto'>('arquivos');
  const [textoColado, setTextoColado] = useState('');
  const [itensPreview, setItensPreview] = useState<ItemPreview[]>([]);
  const [saldosDetectadosPreview, setSaldosDetectadosPreview] = useState<SaldoFinalBancoMes[]>([]);
  const [decisoesSaldo, setDecisoesSaldo] = useState<Record<string, DecisaoConflitoSaldo>>({});
  const [ignoradosOutroMes, setIgnoradosOutroMes] = useState(0);
  const [saldosDiariosIgnorados, setSaldosDiariosIgnorados] = useState(0);
  const [avisoMesAuto, setAvisoMesAuto] = useState<string | null>(null);
  const [lendoArquivos, setLendoArquivos] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const abrirModal = () => {
    setMesAlvo(mesSelecionado);
    setResponsavelPadrao(pessoa1);
    setAvisoMesAuto(null);
    setDecisoesSaldo({});
    setModalAberto(true);
  };

  const adicionarResultados = (
    novosItens: ItemPreview[],
    novosSaldos: SaldoFinalBancoMes[],
    qtdOutroMes: number,
    qtdSaldosDiarios: number
  ) => {
    setIgnoradosOutroMes((prev) => prev + qtdOutroMes);
    setSaldosDiariosIgnorados((prev) => prev + qtdSaldosDiarios);

    if (novosSaldos.length > 0) {
      setSaldosDetectadosPreview((prev) => {
        const mapa = new Map<string, SaldoFinalBancoMes>();
        [...prev, ...novosSaldos].forEach((s) => mapa.set(s.id, s));
        return Array.from(mapa.values());
      });
    }

    setItensPreview((prev) =>
      cruzarTransferenciasEMarcarDuplicatas([...prev, ...novosItens], transacoesExistentes)
    );
  };

  const handleUploadArquivos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setLendoArquivos(true);
    setAvisoMesAuto(null);
    const novosExtraidos: ItemPreview[] = [];
    const novosSaldos: SaldoFinalBancoMes[] = [];
    let totalOutroMes = 0;
    let totalSaldosDiarios = 0;
    let mesUsado = mesAlvo;

    try {
      for (const file of Array.from(files)) {
        const nomeLower = file.name.toLowerCase();
        const baseCtx = {
          mesAlvo: mesUsado,
          pessoa1,
          pessoa2,
          responsavelPadrao,
          metodoPadrao,
          origemLabel: file.name,
        };

        if (nomeLower.endsWith('.pdf')) {
          const rows = await extrairLinhasEstruturadasPDF(file);
          let res = parseStructuredPdfRows(rows, baseCtx);

          // Se o PDF for de outro mês (ex: subiu Novembro estando em Dezembro), ajusta automaticamente!
          if (res.validos.length === 0 && res.mesDetectado && res.mesDetectado !== mesUsado) {
            mesUsado = res.mesDetectado;
            setMesAlvo(res.mesDetectado);
            setAvisoMesAuto(
              `Detectamos lançamentos de ${nomeMesAno(res.mesDetectado)} e ajustamos o filtro do mês automaticamente.`
            );
            res = parseStructuredPdfRows(rows, { ...baseCtx, mesAlvo: mesUsado });
          }

          novosExtraidos.push(...res.validos);
          totalOutroMes += res.ignoradosOutroMes;
          totalSaldosDiarios += res.saldosDiariosIgnorados;
          if (res.ultimoSaldoMes) novosSaldos.push(res.ultimoSaldoMes);
        } else if (nomeLower.endsWith('.ofx') || nomeLower.endsWith('.ofc')) {
          const texto = await file.text();
          let res = parseOfxContent(texto, baseCtx);
          if (res.validos.length === 0 && res.mesDetectado && res.mesDetectado !== mesUsado) {
            mesUsado = res.mesDetectado;
            setMesAlvo(res.mesDetectado);
            setAvisoMesAuto(
              `Ajustamos o filtro automaticamente para ${nomeMesAno(res.mesDetectado)}.`
            );
            res = parseOfxContent(texto, { ...baseCtx, mesAlvo: mesUsado });
          }
          novosExtraidos.push(...res.validos);
          totalOutroMes += res.ignoradosOutroMes;
        } else if (nomeLower.endsWith('.txt')) {
          const texto = await file.text();
          let res = parsePlainTextStatement(texto, baseCtx);
          if (res.validos.length === 0 && res.mesDetectado && res.mesDetectado !== mesUsado) {
            mesUsado = res.mesDetectado;
            setMesAlvo(res.mesDetectado);
            setAvisoMesAuto(
              `Ajustamos o filtro automaticamente para ${nomeMesAno(res.mesDetectado)}.`
            );
            res = parsePlainTextStatement(texto, { ...baseCtx, mesAlvo: mesUsado });
          }
          novosExtraidos.push(...res.validos);
          totalOutroMes += res.ignoradosOutroMes;
          totalSaldosDiarios += res.saldosDiariosIgnorados;
          if (res.ultimoSaldoMes) novosSaldos.push(res.ultimoSaldoMes);
        } else {
          const buffer = await file.arrayBuffer();
          let res = parseSpreadsheetBuffer(buffer, baseCtx);
          if (res.validos.length === 0 && res.mesDetectado && res.mesDetectado !== mesUsado) {
            mesUsado = res.mesDetectado;
            setMesAlvo(res.mesDetectado);
            setAvisoMesAuto(
              `Ajustamos o filtro automaticamente para ${nomeMesAno(res.mesDetectado)}.`
            );
            res = parseSpreadsheetBuffer(buffer, { ...baseCtx, mesAlvo: mesUsado });
          }
          novosExtraidos.push(...res.validos);
          totalOutroMes += res.ignoradosOutroMes;
          totalSaldosDiarios += res.saldosDiariosIgnorados;
        }
      }

      adicionarResultados(novosExtraidos, novosSaldos, totalOutroMes, totalSaldosDiarios);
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

  const handleProcessarTextoColado = () => {
    if (!textoColado.trim()) return;
    let mesUsado = mesAlvo;
    const baseCtx = {
      mesAlvo: mesUsado,
      pessoa1,
      pessoa2,
      responsavelPadrao,
      metodoPadrao,
      origemLabel: 'Texto Colado',
    };

    let res = parsePlainTextStatement(textoColado, baseCtx);
    if (res.validos.length === 0 && res.mesDetectado && res.mesDetectado !== mesUsado) {
      mesUsado = res.mesDetectado;
      setMesAlvo(res.mesDetectado);
      setAvisoMesAuto(
        `Detectamos lançamentos de ${nomeMesAno(res.mesDetectado)} e ajustamos o mês automaticamente.`
      );
      res = parsePlainTextStatement(textoColado, { ...baseCtx, mesAlvo: mesUsado });
    }

    adicionarResultados(
      res.validos,
      res.ultimoSaldoMes ? [res.ultimoSaldoMes] : [],
      res.ignoradosOutroMes,
      res.saldosDiariosIgnorados
    );
    setTextoColado('');
  };

  const atualizarItemPreview = (idTemp: string, campos: Partial<ItemPreview>) => {
    setItensPreview((prev) =>
      prev.map((item) => (item.idTemp === idTemp ? { ...item, ...campos } : item))
    );
  };

  const removerItemPreview = (idTemp: string) => {
    setItensPreview((prev) => prev.filter((item) => item.idTemp !== idTemp));
  };

  const atualizarSaldoPreview = (idSaldo: string, novoValor: number) => {
    setSaldosDetectadosPreview((prev) =>
      prev.map((s) => (s.id === idSaldo ? { ...s, saldoFinal: novoValor } : s))
    );
  };

  const resumoPreview = useMemo(() => {
    const sel = itensPreview.filter((i) => i.selecionado);
    return {
      total: sel.length,
      despesas: sel.filter((i) => i.tipo === 'despesa').length,
      receitas: sel.filter((i) => i.tipo === 'receita').length,
      transferencias: sel.filter((i) => i.tipo === 'transferencia_interna').length,
      poupanca: sel.filter((i) => i.tipo === 'poupanca' || i.tipo === 'resgate_poupanca').length,
    };
  }, [itensPreview]);

  const handleConfirmarImportacao = async () => {
    const selecionados = itensPreview.filter((i) => i.selecionado);
    if (selecionados.length === 0 && saldosDetectadosPreview.length === 0) return;

    setSalvando(true);
    const transacoesFinais: Transaction[] = selecionados.map((item, idx) => ({
      id:
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `extrato-${item.data}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      tipo: item.tipo,
      valor: item.valor,
      data: item.data,
      local: item.local.trim() || 'Lançamento Bancário',
      categoria: item.categoria,
      tags: item.motivoAuto ? ['#MovimentaçãoInterna'] : [`#${item.origemArquivo}`],
      metodoPagamento: item.metodoPagamento,
      responsavel: item.responsavel,
      pendenteSync: false,
    }));

    const saldosFinais = resolverSaldosImportados(
      saldosDetectadosPreview,
      todosSaldos,
      decisoesSaldo
    );

    await onImportar(transacoesFinais, saldosFinais);

    setSalvando(false);
    setItensPreview([]);
    setSaldosDetectadosPreview([]);
    setDecisoesSaldo({});
    setIgnoradosOutroMes(0);
    setSaldosDiariosIgnorados(0);
    setAvisoMesAuto(null);
    setModalAberto(false);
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
                <h3 className="font-bold text-base md:text-lg text-ink flex items-center gap-2">
                  <Sparkles size={18} className="text-positive" />
                  Importar Extratos (Inter, Itaú PDF / OFX / CSV)
                </h3>
                <p className="text-xs text-muted">
                  Saldos diários são ignorados automaticamente — apenas o fechamento do último dia do
                  mês é guardado fora de ganhos/gastos.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalAberto(false)}
                className="w-8 h-8 rounded-full bg-surface text-muted hover:text-ink flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* CORPO */}
            <div className="space-y-4 overflow-y-auto pr-1 flex-1">
              {/* CONFIGURAÇÃO */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-surface p-3.5 rounded-[18px]">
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

                <div>
                  <label className="text-[11px] text-muted font-semibold block mb-1.5">
                    3. Tipo de extrato
                  </label>
                  <select
                    value={metodoPadrao}
                    onChange={(e) => setMetodoPadrao(e.target.value as PaymentMethod)}
                    className="field-input bg-card w-full px-3 py-2 text-xs font-semibold"
                  >
                    <option value="Pix/Débito">Conta Corrente (Pix / Débito)</option>
                    <option value="Cartão de Crédito">Fatura de Cartão de Crédito</option>
                  </select>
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
                  <label className="border-2 border-dashed border-strong hover:border-[var(--ink)] bg-surface/60 rounded-[20px] p-6 flex flex-col items-center justify-center text-center cursor-pointer transition">
                    <FileText size={28} className="text-ink mb-2" />
                    <p className="text-xs md:text-sm font-bold text-ink">
                      {lendoArquivos
                        ? 'Lendo PDFs e separando lançamentos...'
                        : 'Clique para selecionar os PDFs do Inter e Itaú (pode subir juntos)'}
                    </p>
                    <p className="text-[11px] text-muted mt-1">
                      Aceita .PDF, .OFX, .CSV, .XLSX e .TXT — ajusta o mês automaticamente se precisar.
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
                      onClick={handleProcessarTextoColado}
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

              {/* SALDO DE FIM DE MÊS (SOMENTE ÚLTIMO DIA, FORA DE GANHO/GASTO) */}
              {saldosDetectadosPreview.length > 0 && (
                <div className="bg-positive-soft rounded-[18px] p-3.5 space-y-2">
                  <span className="text-xs font-bold flex items-center gap-1.5">
                    <Landmark size={15} />
                    Saldo final do último dia do mês (salvo separado — NÃO soma em receitas nem despesas)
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
                                Fechamento em {s.dataUltimoDia.split('-').reverse().join('/')}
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

              {(ignoradosOutroMes > 0 || saldosDiariosIgnorados > 0) && (
                <div className="bg-surface rounded-xl px-3.5 py-2 text-[11.5px] text-muted flex flex-wrap items-center gap-3">
                  <AlertCircle size={14} className="shrink-0 text-ink" />
                  {saldosDiariosIgnorados > 0 && (
                    <span>
                      <strong>{saldosDiariosIgnorados}</strong> linha(s) de saldo diário descartadas.
                    </span>
                  )}
                  {ignoradosOutroMes > 0 && (
                    <span>
                      <strong>{ignoradosOutroMes}</strong> lançamento(s) de outro mês ignorados.
                    </span>
                  )}
                </div>
              )}

              {/* REVISÃO DOS LANÇAMENTOS */}
              {itensPreview.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-xs md:text-sm font-bold text-ink">
                        Lançamentos ({resumoPreview.total} de {itensPreview.length} selecionados)
                      </h4>
                      {resumoPreview.transferencias > 0 && (
                        <Pill tone="amber">
                          <ArrowLeftRight size={11} />
                          {resumoPreview.transferencias} entre contas (neutras)
                        </Pill>
                      )}
                      {itensPreview.some((i) => i.jaImportado) && (
                        <Pill tone="neutral">
                          {itensPreview.filter((i) => i.jaImportado).length} duplicata(s) desmarcada(s)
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
                        onClick={() => {
                          setItensPreview([]);
                          setSaldosDetectadosPreview([]);
                          setDecisoesSaldo({});
                          setIgnoradosOutroMes(0);
                          setSaldosDiariosIgnorados(0);
                        }}
                        className="text-xs font-semibold text-accent hover:underline cursor-pointer"
                      >
                        Limpar
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                    {itensPreview.map((item) => (
                      <div
                        key={item.idTemp}
                        className={`border rounded-2xl p-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2 transition ${
                          !item.selecionado
                            ? 'bg-surface/40 border-subtle opacity-50'
                            : item.tipo === 'transferencia_interna'
                            ? 'bg-surface border-[var(--amber)]/40'
                            : 'bg-surface border-subtle'
                        }`}
                      >
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <input
                            type="checkbox"
                            checked={item.selecionado}
                            onChange={(e) =>
                              atualizarItemPreview(item.idTemp, { selecionado: e.target.checked })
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
                            <input
                              type="text"
                              value={item.local}
                              onChange={(e) =>
                                atualizarItemPreview(item.idTemp, { local: e.target.value })
                              }
                              className="field-input bg-card w-full px-2.5 py-1 text-xs font-semibold"
                            />
                            {item.motivoAuto && (
                              <span className="text-[10px] text-amber-accent flex items-center gap-1 mt-0.5 font-medium">
                                <ArrowLeftRight size={10} /> {item.motivoAuto} ({item.origemArquivo})
                              </span>
                            )}
                            {item.jaImportado && (
                              <span className="text-[10px] text-sky-accent font-semibold block mt-0.5">
                                Possível duplicata já cadastrada neste mês
                              </span>
                            )}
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
                            className="field-input bg-card px-2 py-1 text-[11px] max-w-[125px]"
                          >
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
                              value={item.valor}
                              onChange={(e) =>
                                atualizarItemPreview(item.idTemp, {
                                  valor: Math.max(0, parseFloat(e.target.value) || 0),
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
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* RODAPÉ */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-subtle shrink-0">
              <span className="text-xs text-muted">
                {resumoPreview.total > 0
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
                    (resumoPreview.total === 0 && saldosDetectadosPreview.length === 0) || salvando
                  }
                  onClick={handleConfirmarImportacao}
                  className="pressable px-5 py-2.5 rounded-full bg-ink disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Check size={15} />
                  {salvando ? 'Salvando...' : `Confirmar e salvar (${resumoPreview.total})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
