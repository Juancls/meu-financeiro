import React, { useEffect, useMemo, useState } from 'react';
import { X, Landmark, Pencil, Trash2, AlertTriangle, Check } from 'lucide-react';
import {
  type SaldoFinalBancoMes,
  formatarMoeda,
  formatarDataBR,
  nomeMesAno,
} from '../types';
import {
  type PlanoSalvamentoSaldo,
  ehMesValido,
  listarBancosUsados,
  planejarSalvamentoSaldo,
  somarSaldos,
  ultimoDiaDoMes,
} from '../lib/saldosFechamento';

const OPCAO_OUTRO = '__outro__';

interface ModalSaldosFechamentoProps {
  aberto: boolean;
  onFechar: () => void;
  contaId: string;
  mesInicial: string;
  pessoa1: string;
  pessoa2: string;
  responsavelPadrao: string;
  /** Todos os saldos (todos os meses e pessoas). */
  saldos: SaldoFinalBancoMes[];
  onSalvar: (plano: PlanoSalvamentoSaldo) => Promise<void>;
  onExcluir: (id: string) => Promise<void>;
}

export function ModalSaldosFechamento({
  aberto,
  onFechar,
  contaId,
  mesInicial,
  pessoa1,
  pessoa2,
  responsavelPadrao,
  saldos,
  onSalvar,
  onExcluir,
}: ModalSaldosFechamentoProps) {
  const [mes, setMes] = useState(mesInicial);
  const [bancoSel, setBancoSel] = useState('');
  const [bancoOutro, setBancoOutro] = useState('');
  const [responsavel, setResponsavel] = useState(pessoa1);
  const [valorTexto, setValorTexto] = useState('');
  const [data, setData] = useState(() => ultimoDiaDoMes(mesInicial));
  const [dataManual, setDataManual] = useState(false);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [planoPendente, setPlanoPendente] = useState<PlanoSalvamentoSaldo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [excluindoId, setExcluindoId] = useState<string | null>(null);

  const bancosUsados = useMemo(() => listarBancosUsados(saldos), [saldos]);

  const limparFormulario = (bancoPadrao?: string) => {
    setEditandoId(null);
    setValorTexto('');
    setBancoSel(bancoPadrao ?? (bancosUsados[0] || OPCAO_OUTRO));
    setBancoOutro('');
    setPlanoPendente(null);
    setErro(null);
  };

  useEffect(() => {
    if (!aberto) return;
    setMes(mesInicial);
    setData(ultimoDiaDoMes(mesInicial));
    setDataManual(false);
    setResponsavel(responsavelPadrao === pessoa2 ? pessoa2 : pessoa1);
    setAviso(null);
    setExcluindoId(null);
    limparFormulario();
    // limparFormulario depende de bancosUsados; ao abrir basta o estado atual
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto, mesInicial, pessoa1, pessoa2, responsavelPadrao]);

  useEffect(() => {
    if (!excluindoId) return;
    const t = setTimeout(() => setExcluindoId(null), 3000);
    return () => clearTimeout(t);
  }, [excluindoId]);

  if (!aberto) return null;

  const saldosDoMes = saldos
    .filter((s) => s.mes === mes)
    .sort((a, b) => a.banco.localeCompare(b.banco, 'pt-BR') || a.responsavel.localeCompare(b.responsavel));

  const bancoFinal = bancoSel === OPCAO_OUTRO ? bancoOutro : bancoSel;

  const trocarMes = (novoMes: string) => {
    setMes(novoMes);
    setPlanoPendente(null);
    setErro(null);
    if (!dataManual && ehMesValido(novoMes)) setData(ultimoDiaDoMes(novoMes));
  };

  const iniciarEdicao = (s: SaldoFinalBancoMes) => {
    setEditandoId(s.id);
    setResponsavel(s.responsavel);
    const usado = bancosUsados.find((b) => b.toLowerCase() === s.banco.toLowerCase());
    if (usado) {
      setBancoSel(usado);
      setBancoOutro('');
    } else {
      setBancoSel(OPCAO_OUTRO);
      setBancoOutro(s.banco);
    }
    setValorTexto(s.saldoFinal.toFixed(2).replace('.', ','));
    setData(s.dataUltimoDia);
    setDataManual(true);
    setPlanoPendente(null);
    setErro(null);
    setAviso(null);
  };

  const gravar = async (plano: PlanoSalvamentoSaldo) => {
    setSalvando(true);
    try {
      await onSalvar(plano);
      setAviso(
        plano.conflito
          ? `Saldo de ${plano.salvar.banco} (${plano.salvar.responsavel}) substituído.`
          : editandoId
          ? 'Saldo atualizado.'
          : 'Saldo salvo.'
      );
      limparFormulario(plano.salvar.banco);
    } finally {
      setSalvando(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (salvando) return;
    setAviso(null);
    const res = planejarSalvamentoSaldo(
      saldos,
      { mes, banco: bancoFinal, responsavel, valorTexto, dataUltimoDia: data },
      { contaId, idEditando: editandoId }
    );
    if (!res.ok) {
      setErro(res.erro);
      setPlanoPendente(null);
      return;
    }
    setErro(null);
    if (res.valor.conflito) {
      setPlanoPendente(res.valor);
      return;
    }
    await gravar(res.valor);
  };

  const handleExcluir = async (id: string) => {
    if (excluindoId !== id) {
      setExcluindoId(id);
      return;
    }
    setExcluindoId(null);
    await onExcluir(id);
    if (editandoId === id) limparFormulario();
    setAviso('Saldo excluído.');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onFechar}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-card border border-subtle w-full max-w-md rounded-t-[28px] sm:rounded-[24px] p-5 md:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-bold text-base text-ink flex items-center gap-2">
              <Landmark size={17} className="text-positive" /> Saldos de fechamento
            </h3>
            <p className="text-xs text-muted">
              Quanto havia em cada conta no fim do mês (não entra em receitas nem despesas)
            </p>
          </div>
          <button
            type="button"
            onClick={onFechar}
            className="w-8 h-8 rounded-full bg-surface text-muted hover:text-ink flex items-center justify-center cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        <div>
          <label className="text-[11px] text-muted font-semibold block mb-1">Mês</label>
          <input
            type="month"
            value={mes}
            onChange={(e) => trocarMes(e.target.value)}
            className="field-input w-full px-3 py-2 text-sm font-semibold"
          />
        </div>

        {/* LISTA DO MÊS */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-ink">
              {ehMesValido(mes) ? nomeMesAno(mes) : 'Mês'}
            </span>
            {saldosDoMes.length > 0 && (
              <span className="text-muted tabular-nums">
                Total:{' '}
                <strong className="text-ink">{formatarMoeda(somarSaldos(saldosDoMes))}</strong>
              </span>
            )}
          </div>
          {saldosDoMes.length === 0 ? (
            <p className="text-xs text-muted bg-surface rounded-xl px-3 py-3 text-center">
              Nenhum saldo informado para este mês.
            </p>
          ) : (
            saldosDoMes.map((s) => (
              <div
                key={s.id}
                className={`bg-surface rounded-xl px-3 py-2 flex items-center justify-between gap-2 border ${
                  editandoId === s.id ? 'border-strong' : 'border-transparent'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ink truncate">
                    {s.banco} <span className="text-muted font-normal">· {s.responsavel}</span>
                  </p>
                  <p className="text-[10.5px] text-muted">
                    Fechamento em {formatarDataBR(s.dataUltimoDia)}
                    {s.origem === 'importacao' ? ' · importado' : s.origem === 'manual' ? ' · manual' : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <strong
                    className={`text-xs tabular-nums mr-1 ${
                      s.saldoFinal >= 0 ? 'text-positive' : 'text-accent'
                    }`}
                  >
                    {formatarMoeda(s.saldoFinal)}
                  </strong>
                  <button
                    type="button"
                    onClick={() => iniciarEdicao(s)}
                    className="p-1 text-faint hover:text-ink rounded-lg cursor-pointer"
                    title="Editar"
                  >
                    <Pencil size={13} />
                  </button>
                  {excluindoId === s.id ? (
                    <button
                      type="button"
                      onClick={() => handleExcluir(s.id)}
                      className="text-[10px] font-bold bg-accent-soft px-2 py-0.5 rounded-lg cursor-pointer"
                    >
                      Apagar?
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleExcluir(s.id)}
                      className="p-1 text-faint hover:text-accent rounded-lg cursor-pointer"
                      title="Excluir"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* FORMULÁRIO */}
        <form onSubmit={handleSubmit} className="bg-surface rounded-[18px] p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-ink">
              {editandoId ? 'Editar saldo' : 'Novo saldo'}
            </h4>
            {editandoId && (
              <button
                type="button"
                onClick={() => limparFormulario()}
                className="text-[11px] text-muted hover:text-ink font-semibold cursor-pointer"
              >
                Cancelar edição
              </button>
            )}
          </div>

          <div>
            <label className="text-[11px] text-muted font-semibold block mb-1">Banco / conta</label>
            <select
              value={bancoSel}
              onChange={(e) => {
                setBancoSel(e.target.value);
                setPlanoPendente(null);
              }}
              className="field-input bg-card w-full px-3 py-2 text-sm font-semibold"
            >
              {bancosUsados.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
              <option value={OPCAO_OUTRO}>Outro…</option>
            </select>
            {bancoSel === OPCAO_OUTRO && (
              <input
                type="text"
                placeholder="Nome do banco ou conta"
                value={bancoOutro}
                onChange={(e) => {
                  setBancoOutro(e.target.value);
                  setPlanoPendente(null);
                }}
                className="field-input bg-card w-full px-3 py-2 text-sm font-semibold mt-1.5"
              />
            )}
          </div>

          <div>
            <label className="text-[11px] text-muted font-semibold block mb-1">Pessoa</label>
            <div className="grid grid-cols-2 gap-2">
              {[pessoa1, pessoa2].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setResponsavel(p);
                    setPlanoPendente(null);
                  }}
                  className={`pressable py-2 rounded-xl text-xs font-semibold cursor-pointer truncate ${
                    responsavel === p ? 'bg-ink' : 'bg-card text-muted'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-[11px] text-muted font-semibold block mb-1">Valor (R$)</label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="Ex: 1.087,21 ou -12,61"
                value={valorTexto}
                onChange={(e) => {
                  setValorTexto(e.target.value);
                  setPlanoPendente(null);
                }}
                className="field-input bg-card w-full px-3 py-2 text-sm font-semibold tabular-nums"
              />
            </div>
            <div>
              <label className="text-[11px] text-muted font-semibold block mb-1">
                Data do fechamento
              </label>
              <input
                type="date"
                value={data}
                onChange={(e) => {
                  setData(e.target.value);
                  setDataManual(true);
                  setPlanoPendente(null);
                }}
                className="field-input bg-card w-full px-3 py-2 text-sm font-semibold"
              />
            </div>
          </div>

          {erro && <p className="text-[11.5px] text-accent font-semibold">{erro}</p>}

          {planoPendente?.conflito ? (
            <div className="bg-amber-soft rounded-xl p-3 space-y-2">
              <p className="text-[11.5px] font-semibold flex items-start gap-1.5">
                <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                <span>
                  Já existe saldo de {formatarMoeda(planoPendente.conflito.saldoFinal)} para{' '}
                  {planoPendente.conflito.banco} ({planoPendente.conflito.responsavel}) em{' '}
                  {nomeMesAno(planoPendente.conflito.mes)}. Substituir por{' '}
                  {formatarMoeda(planoPendente.salvar.saldoFinal)}?
                </span>
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPlanoPendente(null)}
                  className="flex-1 py-2 rounded-full bg-card text-xs font-semibold text-muted cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={salvando}
                  onClick={() => gravar(planoPendente)}
                  className="flex-1 py-2 rounded-full bg-ink text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Substituir
                </button>
              </div>
            </div>
          ) : (
            <button
              type="submit"
              disabled={salvando}
              className="pressable w-full py-2.5 rounded-full bg-ink text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {salvando ? 'Salvando...' : editandoId ? 'Salvar alterações' : 'Salvar saldo'}
            </button>
          )}

          {aviso && (
            <p className="text-[11.5px] text-positive font-semibold flex items-center gap-1">
              <Check size={13} /> {aviso}
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
