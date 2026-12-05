import React, { useState, useEffect } from 'react';
import {
  Wallet,
  Lock,
  LogIn,
  KeyRound,
  CheckCircle2,
  ArrowLeft,
  Sun,
  Moon,
} from 'lucide-react';
import { buscarSenhaNuvem, atualizarSenhaNuvem } from '../lib/supabaseService';

interface TelaLoginProps {
  onEntrar: () => void;
  tema: 'escuro' | 'claro';
  onAlternarTema: () => void;
}

const CODIGO_MESTRE_RECUPERACAO = 'admin2026';

export function TelaLogin({ onEntrar, tema, onAlternarTema }: TelaLoginProps) {
  const [modoRedefinir, setModoRedefinir] = useState(false);
  const [senhaInput, setSenhaInput] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [msgSucesso, setMsgSucesso] = useState('');

  const [senhaAtualInput, setSenhaAtualInput] = useState('');
  const [novaSenhaInput, setNovaSenhaInput] = useState('');
  const [confirmarSenhaInput, setConfirmarSenhaInput] = useState('');

  const [senhaLocal, setSenhaLocal] = useState<string>(
    () => localStorage.getItem('@financas:senha_casal') || '123'
  );

  useEffect(() => {
    buscarSenhaNuvem().then((s) => {
      if (s) {
        setSenhaLocal(s);
        localStorage.setItem('@financas:senha_casal', s);
      }
    });
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro('');
    setMsgSucesso('');
    setCarregando(true);

    const daNuvem = await buscarSenhaNuvem();
    const senhaCorreta = daNuvem || senhaLocal;
    if (daNuvem) {
      setSenhaLocal(daNuvem);
      localStorage.setItem('@financas:senha_casal', daNuvem);
    }

    setCarregando(false);

    if (senhaInput.trim() === senhaCorreta) {
      onEntrar();
    } else {
      setErro('Senha incorreta. Tente novamente.');
    }
  };

  const handleRedefinirSenha = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro('');
    setMsgSucesso('');

    const novaLimpa = novaSenhaInput.trim();
    if (novaLimpa.length < 3) {
      setErro('A nova senha deve ter pelo menos 3 caracteres.');
      return;
    }
    if (novaLimpa !== confirmarSenhaInput.trim()) {
      setErro('A confirmação da nova senha não confere.');
      return;
    }

    setCarregando(true);
    const daNuvem = await buscarSenhaNuvem();
    const senhaAtualReal = daNuvem || senhaLocal;
    const digitada = senhaAtualInput.trim();

    if (digitada !== senhaAtualReal && digitada !== CODIGO_MESTRE_RECUPERACAO) {
      setCarregando(false);
      setErro('A senha atual digitada está incorreta.');
      return;
    }

    const erroNuvem = await atualizarSenhaNuvem(novaLimpa);
    if (erroNuvem) {
      setCarregando(false);
      setErro(`Erro ao salvar na nuvem: ${erroNuvem}`);
      return;
    }

    localStorage.setItem('@financas:senha_casal', novaLimpa);
    setSenhaLocal(novaLimpa);
    setCarregando(false);
    setSenhaAtualInput('');
    setNovaSenhaInput('');
    setConfirmarSenhaInput('');
    setModoRedefinir(false);
    setSenhaInput(novaLimpa);
    setMsgSucesso('Senha atualizada com sucesso! Clique em Entrar.');
  };

  return (
    <div className="min-h-screen bg-app text-ink flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-card border border-subtle rounded-[28px] p-6 md:p-8 space-y-6 relative">
        <button
          type="button"
          onClick={onAlternarTema}
          className="pressable absolute top-5 right-5 px-2.5 py-1.5 rounded-xl bg-surface border border-subtle text-muted hover:text-ink transition cursor-pointer flex items-center gap-1.5 text-xs font-semibold"
          title={tema === 'claro' ? 'Tema Escuro' : 'Tema Claro'}
        >
          {tema === 'claro' ? <Moon size={14} /> : <Sun size={14} />}
          <span>{tema === 'claro' ? 'Escuro' : 'Claro'}</span>
        </button>

        <div className="flex flex-col items-center text-center space-y-2 pt-2">
          <div className="w-14 h-14 rounded-2xl bg-ink flex items-center justify-center shadow-md">
            <Wallet size={26} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">NossoFinanceiro</h1>
          <p className="text-xs text-muted">
            {modoRedefinir
              ? 'Redefinir senha de acesso compartilhado'
              : 'Digite a senha para acessar o painel online'}
          </p>
        </div>

        {msgSucesso && (
          <div className="bg-positive-soft rounded-xl p-3 text-xs flex items-center gap-2 font-semibold">
            <CheckCircle2 size={16} className="shrink-0" />
            <span>{msgSucesso}</span>
          </div>
        )}

        {!modoRedefinir ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="text-xs text-muted font-semibold flex items-center gap-1.5 mb-1.5">
                <Lock size={13} />
                Senha de acesso
              </label>
              <input
                type="password"
                required
                autoFocus
                placeholder="Digite sua senha"
                value={senhaInput}
                onChange={(e) => setSenhaInput(e.target.value)}
                className="field-input w-full px-4 py-3 text-sm font-semibold"
              />
              {erro && <p className="text-xs text-accent mt-1.5 font-semibold">{erro}</p>}
            </div>

            <button
              type="submit"
              disabled={carregando}
              className="pressable w-full bg-ink hover:opacity-90 disabled:opacity-50 font-semibold py-3.5 rounded-full text-sm flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <LogIn size={17} />
              {carregando ? 'Verificando...' : 'Entrar'}
            </button>

            <div className="pt-1 text-center">
              <button
                type="button"
                onClick={() => {
                  setModoRedefinir(true);
                  setErro('');
                  setMsgSucesso('');
                }}
                className="text-xs text-muted hover:text-ink inline-flex items-center gap-1.5 transition cursor-pointer font-medium"
              >
                <KeyRound size={13} />
                Alterar ou redefinir senha
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleRedefinirSenha} className="space-y-3.5">
            <div>
              <label className="text-xs text-muted font-semibold block mb-1">Senha atual</label>
              <input
                type="password"
                required
                placeholder="Senha atual (padrão: 123)"
                value={senhaAtualInput}
                onChange={(e) => setSenhaAtualInput(e.target.value)}
                className="field-input w-full px-3.5 py-2.5 text-sm font-semibold"
              />
            </div>

            <div>
              <label className="text-xs text-muted font-semibold block mb-1">Nova senha</label>
              <input
                type="password"
                required
                placeholder="Mínimo 3 caracteres"
                value={novaSenhaInput}
                onChange={(e) => setNovaSenhaInput(e.target.value)}
                className="field-input w-full px-3.5 py-2.5 text-sm font-semibold"
              />
            </div>

            <div>
              <label className="text-xs text-muted font-semibold block mb-1">
                Confirmar nova senha
              </label>
              <input
                type="password"
                required
                placeholder="Repita a nova senha"
                value={confirmarSenhaInput}
                onChange={(e) => setConfirmarSenhaInput(e.target.value)}
                className="field-input w-full px-3.5 py-2.5 text-sm font-semibold"
              />
            </div>

            {erro && <p className="text-xs text-accent font-semibold">{erro}</p>}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setModoRedefinir(false);
                  setErro('');
                }}
                className="pressable flex-1 bg-surface text-ink font-semibold py-3 rounded-full text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <ArrowLeft size={14} /> Voltar
              </button>

              <button
                type="submit"
                disabled={carregando}
                className="pressable flex-2 bg-ink hover:opacity-90 disabled:opacity-50 font-semibold py-3 px-4 rounded-full text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <KeyRound size={14} />
                {carregando ? 'Salvando...' : 'Salvar senha'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
