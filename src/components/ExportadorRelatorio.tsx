import * as XLSX from 'xlsx';
import { FileSpreadsheet, Printer } from 'lucide-react';
import {
  type Transaction,
  type CategoryBudget,
  type ObservacaoMes,
  type SaldoFinalBancoMes,
  formatarMoeda,
  formatarDataBR,
  nomeMesAno,
} from '../types';
import { toCents, toReais } from '../lib/money';

interface ExportadorRelatorioProps {
  mesSelecionado: string;
  pessoa1: string;
  pessoa2: string;
  filtroPessoaGlobal: string;
  transacoesMes: Transaction[];
  orcamentos: CategoryBudget[];
  observacoesMes: ObservacaoMes[];
  saldosFimMes?: SaldoFinalBancoMes[];
}

const traduzirTipo = (tipo: Transaction['tipo']) => {
  switch (tipo) {
    case 'despesa':
      return 'Despesa (-)';
    case 'receita':
      return 'Receita (+)';
    case 'poupanca':
      return 'Guardado Poupança';
    case 'resgate_poupanca':
      return 'Retirada Poupança';
    case 'transferencia_interna':
      return 'Movimentação Interna (⇄)';
  }
};

export function ExportadorRelatorio({
  mesSelecionado,
  pessoa1,
  pessoa2,
  filtroPessoaGlobal,
  transacoesMes,
  orcamentos,
  observacoesMes,
  saldosFimMes = [],
}: ExportadorRelatorioProps) {
  const calcularResumo = () => {
    let receitasCents = 0;
    let despesasCents = 0;
    let poupadoCents = 0;
    let resgatadoCents = 0;

    const porCategoriaCents: Record<string, number> = {};
    const porMetodoCents: Record<string, number> = {};
    const porPessoaCents: Record<string, number> = {
      [pessoa1]: 0,
      [pessoa2]: 0,
    };

    transacoesMes.forEach((t) => {
      const c = toCents(t.valor);
      if (t.tipo === 'receita') receitasCents += c;
      if (t.tipo === 'poupanca') poupadoCents += c;
      if (t.tipo === 'resgate_poupanca') resgatadoCents += c;
      if (t.tipo === 'despesa') {
        despesasCents += c;
        porCategoriaCents[t.categoria] = (porCategoriaCents[t.categoria] || 0) + c;
        porMetodoCents[t.metodoPagamento] = (porMetodoCents[t.metodoPagamento] || 0) + c;
        if (porPessoaCents[t.responsavel] !== undefined) {
          porPessoaCents[t.responsavel] += c;
        }
      }
    });

    const mapToReais = (m: Record<string, number>): Record<string, number> =>
      Object.fromEntries(Object.entries(m).map(([k, v]) => [k, toReais(v)]));

    return {
      receitas: toReais(receitasCents),
      despesas: toReais(despesasCents),
      poupado: toReais(poupadoCents),
      resgatado: toReais(resgatadoCents),
      saldoLivre: toReais(receitasCents + resgatadoCents - despesasCents - poupadoCents),
      porCategoria: mapToReais(porCategoriaCents),
      porMetodo: mapToReais(porMetodoCents),
      porPessoa: mapToReais(porPessoaCents),
    };
  };

  const handleExportarExcel = () => {
    const { receitas, despesas, poupado, resgatado, saldoLivre, porCategoria, porMetodo, porPessoa } =
      calcularResumo();
    const wb = XLSX.utils.book_new();

    const linhasResumo: (string | number)[][] = [
      [`RELATÓRIO FINANCEIRO - ${nomeMesAno(mesSelecionado).toUpperCase()}`],
      [`Filtro: ${filtroPessoaGlobal === 'Todos' ? 'Todos' : filtroPessoaGlobal}`],
      [],
      ['RESUMO DO MÊS', 'VALOR (R$)'],
      ['Entradas (Receitas)', Number(receitas.toFixed(2))],
      ['Gastos (Despesas)', Number(despesas.toFixed(2))],
      ['Guardado na Poupança', Number(poupado.toFixed(2))],
      ['Resgatado da Poupança', Number(resgatado.toFixed(2))],
      ['Saldo Livre do Mês', Number(saldoLivre.toFixed(2))],
      ...(saldosFimMes.length > 0
        ? [
            [],
            ['SALDO EM CONTA NO FIM DO MÊS (FORA DE GANHO/GASTO)', 'SALDO (R$)', 'DATA'],
            ...saldosFimMes.map((s) => [
              `${s.banco} (${s.responsavel})`,
              Number(s.saldoFinal.toFixed(2)),
              formatarDataBR(s.dataUltimoDia),
            ]),
          ]
        : []),
      [],
      ['GASTOS POR PESSOA', 'GASTO (R$)', '% DO TOTAL'],
      ...Object.entries(porPessoa).map(([nome, val]) => [
        nome,
        Number(val.toFixed(2)),
        despesas > 0 ? `${Math.round((val / despesas) * 100)}%` : '0%',
      ]),
      [],
      ['GASTOS POR MÉTODO', 'GASTO (R$)', '% DO TOTAL'],
      ...Object.entries(porMetodo).map(([metodo, val]) => [
        metodo,
        Number(val.toFixed(2)),
        despesas > 0 ? `${Math.round((val / despesas) * 100)}%` : '0%',
      ]),
      [],
      ['CATEGORIAS VS. TETO MENSAL', 'GASTO (R$)', 'TETO (R$)', 'STATUS'],
      ...orcamentos.map((orc) => {
        const gasto = porCategoria[orc.categoria] || 0;
        const status =
          orc.limite > 0 && gasto > orc.limite
            ? 'Acima do Teto'
            : gasto > 0
            ? 'Dentro do Teto'
            : 'Sem Gastos';
        return [orc.categoria, Number(gasto.toFixed(2)), Number(orc.limite.toFixed(2)), status];
      }),
    ];

    const wsResumo = XLSX.utils.aoa_to_sheet(linhasResumo);
    wsResumo['!cols'] = [{ wch: 36 }, { wch: 18 }, { wch: 18 }, { wch: 18 }];
    XLSX.utils.book_append_sheet(wb, wsResumo, 'Resumo do Mes');

    const linhasExtrato = transacoesMes.map((t) => ({
      Data: formatarDataBR(t.data),
      Tipo: traduzirTipo(t.tipo),
      Descrição: t.local,
      Categoria: t.categoria,
      Responsável: t.responsavel,
      Método: t.metodoPagamento,
      Parcela: t.parcelaInfo || '-',
      'Valor (R$)':
        t.tipo === 'despesa' ? -Number(t.valor.toFixed(2)) : Number(t.valor.toFixed(2)),
    }));

    const wsExtrato = XLSX.utils.json_to_sheet(
      linhasExtrato.length > 0 ? linhasExtrato : [{ Aviso: 'Nenhum lançamento neste mês.' }]
    );
    wsExtrato['!cols'] = [
      { wch: 12 },
      { wch: 22 },
      { wch: 34 },
      { wch: 20 },
      { wch: 14 },
      { wch: 20 },
      { wch: 10 },
      { wch: 15 },
    ];
    XLSX.utils.book_append_sheet(wb, wsExtrato, 'Lancamentos');

    const obsDoMes = observacoesMes.filter((o) => o.mes === mesSelecionado);
    if (obsDoMes.length > 0) {
      const wsObs = XLSX.utils.json_to_sheet(
        obsDoMes.map((o) => ({
          Data: formatarDataBR(o.dataCriacao),
          Autor: o.autor,
          Título: o.titulo,
          Detalhes: o.texto,
          'Valor (R$)': o.valor ? Number(o.valor.toFixed(2)) : 0,
          Status: o.resolvido ? 'Resolvido' : 'Pendente',
        }))
      );
      XLSX.utils.book_append_sheet(wb, wsObs, 'Notas do Mes');
    }

    XLSX.writeFile(wb, `Relatorio_Financeiro_${mesSelecionado}.xlsx`);
  };

  const handleGerarPDF = () => {
    const { receitas, despesas, poupado, saldoLivre, porCategoria, porMetodo, porPessoa } =
      calcularResumo();
    const obsDoMes = observacoesMes.filter((o) => o.mes === mesSelecionado);
    const categoriasOrdenadas = Object.entries(porCategoria).sort((a, b) => b[1] - a[1]);

    const janela = window.open('', '_blank', 'width=980,height=800');
    if (!janela) {
      alert('Permita pop-ups no navegador para gerar o PDF.');
      return;
    }

    const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8" />
<title>Relatório - ${nomeMesAno(mesSelecionado)}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#0b0b0c;background:#fff;padding:28px;font-size:12px;line-height:1.45}
.header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0b0b0c;padding-bottom:14px;margin-bottom:20px}
.header h1{font-size:20px;font-weight:800}
.header p{color:#71717a;font-size:12px;margin-top:2px}
.badge{background:#f4f4f5;padding:6px 12px;border-radius:10px;font-weight:700;font-size:13px}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:20px}
.kpi{border:1px solid #e4e4e7;border-radius:12px;padding:12px;background:#fafafa}
.kpi span{display:block;font-size:10px;text-transform:uppercase;color:#71717a;font-weight:600}
.kpi strong{display:block;font-size:16px;margin-top:4px}
.pos{color:#16a34a}.neg{color:#ff4d0d}.sky{color:#0284c7}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:20px}
.box{border:1px solid #e4e4e7;border-radius:12px;padding:14px}
.box h3{font-size:11px;text-transform:uppercase;color:#52525b;margin-bottom:8px;border-bottom:1px solid #f4f4f5;padding-bottom:5px}
.row{display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px dashed #f4f4f5}
table{width:100%;border-collapse:collapse;margin-top:8px}
th,td{border-bottom:1px solid #e4e4e7;padding:7px 6px;text-align:left;font-size:11px}
th{background:#f4f4f5;font-weight:700}
.right{text-align:right}
h2{font-size:14px;font-weight:800;margin:18px 0 8px}
@media print{body{padding:10px}}
</style></head><body>
<div class="header">
  <div><h1>NossoFinanceiro — Fechamento Mensal</h1><p>${pessoa1} & ${pessoa2} | Visão: ${filtroPessoaGlobal}</p></div>
  <div class="badge">${nomeMesAno(mesSelecionado)}</div>
</div>
<div class="kpis">
  <div class="kpi"><span>Entradas</span><strong class="pos">${formatarMoeda(receitas)}</strong></div>
  <div class="kpi"><span>Gastos</span><strong class="neg">${formatarMoeda(despesas)}</strong></div>
  <div class="kpi"><span>Guardado</span><strong class="sky">${formatarMoeda(poupado)}</strong></div>
  <div class="kpi"><span>Saldo Livre</span><strong class="${saldoLivre >= 0 ? 'pos' : 'neg'}">${formatarMoeda(saldoLivre)}</strong></div>
</div>
${
  saldosFimMes.length > 0
    ? `<div class="box" style="margin-bottom:16px;background:#f0fdf4;border-color:#bbf7d0">
       <h3>Saldo Final nos Bancos (Último Dia do Mês — Fora de Ganho/Gasto)</h3>
       ${saldosFimMes
         .map(
           (s) =>
             `<div class="row"><span><strong>${s.banco}</strong> (${s.responsavel}) · ${formatarDataBR(
               s.dataUltimoDia
             )}</span><strong class="${s.saldoFinal >= 0 ? 'pos' : 'neg'}">${formatarMoeda(
               s.saldoFinal
             )}</strong></div>`
         )
         .join('')}
     </div>`
    : ''
}
<div class="grid2">
  <div class="box"><h3>Gastos por Categoria</h3>${
    categoriasOrdenadas.length === 0
      ? '<p style="color:#71717a">Sem despesas.</p>'
      : categoriasOrdenadas
          .map(
            ([cat, val]) =>
              `<div class="row"><span>${cat}</span><strong>${formatarMoeda(val)} (${
                despesas > 0 ? Math.round((val / despesas) * 100) : 0
              }%)</strong></div>`
          )
          .join('')
  }</div>
  <div class="box"><h3>Por Pessoa & Método</h3>${Object.entries(porPessoa)
    .map(([n, v]) => `<div class="row"><span>${n}</span><strong>${formatarMoeda(v)}</strong></div>`)
    .join('')}<div style="margin-top:8px;padding-top:6px;border-top:1px solid #e4e4e7">${Object.entries(
      porMetodo
    )
      .map(([m, v]) => `<div class="row"><span>${m}</span><strong>${formatarMoeda(v)}</strong></div>`)
      .join('')}</div></div>
</div>
${
  obsDoMes.length > 0
    ? `<h2>Notas do Mês (${obsDoMes.length})</h2><table><thead><tr><th>Data</th><th>Autor</th><th>Nota</th><th>Status</th><th class="right">Valor</th></tr></thead><tbody>${obsDoMes
        .map(
          (o) =>
            `<tr><td>${formatarDataBR(o.dataCriacao)}</td><td>${o.autor}</td><td><strong>${o.titulo}</strong>: ${o.texto}</td><td>${
              o.resolvido ? 'Resolvido' : 'Pendente'
            }</td><td class="right">${o.valor ? formatarMoeda(o.valor) : '-'}</td></tr>`
        )
        .join('')}</tbody></table>`
    : ''
}
<h2>Extrato (${transacoesMes.length} lançamentos)</h2>
<table><thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Pessoa</th><th>Método</th><th class="right">Valor</th></tr></thead><tbody>
${transacoesMes
  .map(
    (t) =>
      `<tr><td>${formatarDataBR(t.data)}</td><td>${t.local}${
        t.parcelaInfo ? ` (${t.parcelaInfo})` : ''
      }</td><td>${t.categoria}</td><td>${t.responsavel}</td><td>${
        t.metodoPagamento
      }</td><td class="right" style="font-weight:700;color:${
        t.tipo === 'despesa' ? '#ff4d0d' : t.tipo === 'receita' ? '#16a34a' : '#52525b'
      }">${t.tipo === 'despesa' ? '− ' : t.tipo === 'receita' ? '+ ' : ''}${formatarMoeda(
        t.valor
      )}</td></tr>`
  )
  .join('')}
</tbody></table>
<script>window.onload=function(){setTimeout(function(){window.print();},250);};</script>
</body></html>`;

    janela.document.open();
    janela.document.write(html);
    janela.document.close();
  };

  return (
    <div className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={handleExportarExcel}
        className="pressable inline-flex items-center gap-1.5 bg-card border border-subtle hover:border-strong text-ink px-3 py-2 rounded-full text-xs font-semibold cursor-pointer"
        title="Baixar planilha Excel (.xlsx)"
      >
        <FileSpreadsheet size={14} className="text-positive" />
        <span>Excel</span>
      </button>

      <button
        type="button"
        onClick={handleGerarPDF}
        className="pressable inline-flex items-center gap-1.5 bg-card border border-subtle hover:border-strong text-ink px-3 py-2 rounded-full text-xs font-semibold cursor-pointer"
        title="Gerar PDF para impressão"
      >
        <Printer size={14} className="text-sky-accent" />
        <span>PDF</span>
      </button>
    </div>
  );
}
