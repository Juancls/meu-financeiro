import { useState, useEffect } from 'react';
import { X, KeyRound, CreditCard as CreditCardIcon, Sun, Moon, LogOut, Landmark } from 'lucide-react';

interface ModalConfigProps {
  aberto: boolean;
  onFechar: () => void;
  pessoa1: string;
  pessoa2: string;
  tema: 'escuro' | 'claro';
  onAlternarTema: () => void;
  onAbrirCartoes: () => void;
  onAbrirSaldos: () => void;
  onSair: () => void;
  onSalvar: (novoP1: string, novoP2: string, novaSenha?: string) => Promise<void>;
}

export function ModalConfig({
  aberto,
  onFechar,
  pessoa1,
  pessoa2,
  tema,
  onAlternarTema,
  onAbrirCartoes,
  onAbrirSaldos,
  onSair,
  onSalvar,
}: ModalConfigProps) {
  const [nome1, setNome1] = useState(pessoa1);
  const [nome2, setNome2] = useState(pessoa2);
  const [novaSenha, setNovaSenha] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    setNome1(pessoa1);
    setNome2(pessoa2);
    setNovaSenha('');
  }, [pessoa1, pessoa2, aberto]);

  if (!aberto) return null;

  const handleSalvar = async () => {
    setSalvando(true);
    await onSalvar(nome1, nome2, novaSenha.trim() || undefined);
    setSalvando(false);
    onFechar();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onFechar}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-card border border-subtle w-full max-w-sm rounded-t-[28px] sm:rounded-[24px] p-5 md:p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-base text-ink">Ajustes</h3>
          <button
            type="button"
            onClick={onFechar}
            className="w-8 h-8 rounded-full bg-surface text-muted hover:text-ink flex items-center justify-center cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="text-xs text-muted font-semibold block mb-1">Pessoa 1</label>
            <input
              type="text"
              value={nome1}
              onChange={(e) => setNome1(e.target.value)}
              className="field-input w-full px-3.5 py-2.5 text-sm font-semibold"
            />
          </div>
          <div>
            <label className="text-xs text-muted font-semibold block mb-1">Pessoa 2</label>
            <input
              type="text"
              value={nome2}
              onChange={(e) => setNome2(e.target.value)}
              className="field-input w-full px-3.5 py-2.5 text-sm font-semibold"
            />
          </div>

          <div className="pt-2 border-t border-subtle">
            <label className="text-xs text-muted font-semibold flex items-center gap-1.5 mb-1">
              <KeyRound size={13} />
              Redefinir senha de acesso (opcional)
            </label>
            <input
              type="password"
              placeholder="Deixe vazio para manter a atual"
              value={novaSenha}
              onChange={(e) => setNovaSenha(e.target.value)}
              className="field-input w-full px-3.5 py-2.5 text-sm font-semibold"
            />
          </div>

          <button
            type="button"
            disabled={salvando}
            onClick={handleSalvar}
            className="pressable w-full bg-ink hover:opacity-90 disabled:opacity-50 font-semibold py-3 rounded-full text-sm transition cursor-pointer"
          >
            {salvando ? 'Salvando...' : 'Salvar ajustes'}
          </button>
        </div>

        <div className="pt-3 border-t border-subtle space-y-2">
          <button
            type="button"
            onClick={() => {
              onFechar();
              onAbrirCartoes();
            }}
            className="pressable w-full bg-surface hover:opacity-85 text-ink font-semibold py-2.5 px-3.5 rounded-xl text-xs flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <CreditCardIcon size={15} /> Gerenciar cartões de crédito
            </span>
            <span className="text-muted">›</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onFechar();
              onAbrirSaldos();
            }}
            className="pressable w-full bg-surface hover:opacity-85 text-ink font-semibold py-2.5 px-3.5 rounded-xl text-xs flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Landmark size={15} /> Saldos de fechamento do mês
            </span>
            <span className="text-muted">›</span>
          </button>

          <button
            type="button"
            onClick={onAlternarTema}
            className="pressable w-full bg-surface hover:opacity-85 text-ink font-semibold py-2.5 px-3.5 rounded-xl text-xs flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              {tema === 'claro' ? <Moon size={15} /> : <Sun size={15} />}
              Aparência ({tema === 'claro' ? 'Tema Claro' : 'Tema Escuro'})
            </span>
            <span className="text-muted">Alternar</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onFechar();
              onSair();
            }}
            className="pressable w-full bg-accent-soft font-semibold py-2.5 px-3.5 rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut size={14} /> Bloquear / Sair
          </button>
        </div>
      </div>
    </div>
  );
}
