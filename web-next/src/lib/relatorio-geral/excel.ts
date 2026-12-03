import ExcelJS from "exceljs";
import { semAcento } from "@/lib/planilha-analise-calculo";
import {
  agruparDisciplinas, contar, COR_STATUS, NOTA_PERCENTUAIS, pct,
  type AtConsolidada, type Contagem, type GrupoResumo, type RelatorioCategoria, type StatusAt,
} from "@/lib/relatorio-geral/calculo";
import type { RelatorioGeral } from "@/lib/relatorio-geral/dados";
import { injetarGraficos, type GraficoXlsx } from "@/lib/relatorio-geral/excel-graficos";

/** Excel do Relatório Geral: tabelas estruturadas com filtro, formatação
 * condicional de status (verde/amarelo/vermelho), fórmulas auditáveis nos
 * totais/percentuais e gráficos nativos. Nada é gravado de volta nas
 * planilhas oficiais — os dados vêm da base já importada. */

const NAVY = "1B3A8A";
const VERDE = COR_STATUS["LIBERADA"];
const AMARELO = COR_STATUS["LIBERADA COM RESTRIÇÃO"];
const VERMELHO = COR_STATUS["NÃO LIBERADA"];
const NAO_INFORMADO = "(não informado)";

type Valor = string | number | Date | null | { formula: string; result: number | string };

type Ctx = {
  wb: ExcelJS.Workbook;
  graficos: GraficoXlsx[];
  tabelas: number;
};

const argb = (rgb: string) => `FF${rgb}`;

function dataExcel(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
}

const colLetra = (n: number): string => {
  let s = "";
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
};
const refPlanilha = (nome: string, a: string) => `'${nome.replace(/'/g, "''")}'!${a}`;

function novaPlanilha(ctx: Ctx, nome: string, titulo: string, subtitulo: string, larguras: number[]): ExcelJS.Worksheet {
  const ws = ctx.wb.addWorksheet(nome.slice(0, 31), { views: [{ showGridLines: false }] });
  larguras.forEach((l, i) => { ws.getColumn(i + 1).width = l; });
  const t = ws.getCell(1, 1);
  t.value = titulo;
  t.font = { bold: true, size: 15, color: { argb: argb(NAVY) } };
  const s = ws.getCell(2, 1);
  s.value = subtitulo;
  s.font = { size: 9, italic: true, color: { argb: "FF64748B" } };
  return ws;
}

function addTabela(
  ctx: Ctx, ws: ExcelJS.Worksheet, linhaInicio: number, colunas: string[], linhas: Valor[][],
  opts: { formatos?: Record<number, string>; tema?: string } = {},
): { primeira: number; ultima: number } {
  ctx.tabelas++;
  const linhasSeguras: Valor[][] = linhas.length ? linhas : [colunas.map((_, i) => (i === 0 ? "(sem registros)" : null))];
  ws.addTable({
    name: `T${ctx.tabelas}_${ws.id}`,
    ref: `A${linhaInicio}`,
    headerRow: true,
    totalsRow: false,
    style: { theme: (opts.tema ?? "TableStyleMedium2") as "TableStyleMedium2", showRowStripes: true },
    columns: colunas.map((name) => ({ name, filterButton: true })),
    rows: linhasSeguras as ExcelJS.CellValue[][],
  });
  const primeira = linhaInicio + 1;
  const ultima = linhaInicio + linhasSeguras.length;
  for (const [col, fmt] of Object.entries(opts.formatos ?? {})) {
    for (let r = primeira; r <= ultima; r++) ws.getCell(r, Number(col)).numFmt = fmt;
  }
  return { primeira, ultima };
}

function formatarStatus(ws: ExcelJS.Worksheet, colunaLetra: string, primeira: number, ultima: number) {
  const regra = (texto: string, fundo: string, fonte: string) => ({
    type: "cellIs" as const, operator: "equal" as const, formulae: [`"${texto}"`], priority: 1,
    style: { fill: { type: "pattern" as const, pattern: "solid" as const, bgColor: { argb: argb(fundo) } }, font: { bold: true, color: { argb: argb(fonte) } } },
  });
  ws.addConditionalFormatting({
    ref: `${colunaLetra}${primeira}:${colunaLetra}${ultima}`,
    rules: [
      regra("LIBERADA", VERDE, "FFFFFF"),
      regra("LIBERADA COM RESTRIÇÃO", "FACC15", "1F2937"),
      regra("NÃO LIBERADA", VERMELHO, "FFFFFF"),
      regra("A CONFERIR", "94A3B8", "FFFFFF"),
    ],
  });
}

const SUBTITULO = (rel: RelatorioGeral) => {
  const f = rel.filtros;
  const escopo = rel.modalidade === "PRESTADORES" ? [f.codigos?.length ? `Prestadores (códigos): ${f.codigos.join(", ")}` : "Prestadores: todos"]
    : rel.modalidade === "CESSIONARIOS" ? ["Cessionários: todos os da base"]
      : [f.codigos?.length ? `Prestadores (códigos): ${f.codigos.join(", ")}` : "Prestadores: todos", "Cessionários: todos os da base"];
  const partes = [
    ...escopo,
    f.de || f.ate ? `Período (última submissão): ${f.de ?? "…"} a ${f.ate ?? "…"}` : null,
    f.empresa ? `Empresa: ${f.empresa}` : null, f.obra ? `Obra/projeto: ${f.obra}` : null,
    f.disciplina ? `Disciplina: ${f.disciplina}` : null, f.situacao ? `Situação: ${f.situacao}` : null, f.tipo ? `Tipo: ${f.tipo}` : null,
  ].filter(Boolean);
  return `Gerado em ${new Date(rel.geradoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} · ${partes.join(" · ")} · Fonte: base oficial importada das planilhas (PROJ_PREST / PROJ_CESS), sem alteração.`;
};

function textoConferencia(at: AtConsolidada): string {
  return at.flags.filter((f) => f.severidade !== "INFO" || f.tipo === "REENVIO_PENDENTE").map((f) => `${f.tipo}: ${f.descricao}`).join(" | ");
}

const rotuloAt = (at: AtConsolidada) => at.numAt;

// ------------------------------------------------------------- abas por categoria

type Rotulos = { entidade: string; empresa: string; obra: string; nomeCurto: string };
const ROTULOS: Record<"PRESTADOR" | "CESSIONARIO", Rotulos> = {
  PRESTADOR: { entidade: "Prestador (código)", empresa: "Empresa", obra: "Obra/Projeto", nomeCurto: "Prestadores" },
  CESSIONARIO: { entidade: "Cessionário (código)", empresa: "Cessionário", obra: "Empreendimento", nomeCurto: "Cessionários" },
};

function abaCompleta(ctx: Ctx, nome: string, titulo: string, rel: RelatorioGeral, cat: RelatorioCategoria, comCategoria: boolean) {
  const r = ROTULOS[cat.categoria];
  const colunas = [
    ...(comCategoria ? ["Categoria"] : []), r.entidade, r.empresa, r.obra, "Projeto (PEP)", "Tipo", "Disciplina (última)", "Código AT",
    "Nº submissões", "Data de solicitação (última)", "Data de análise (última)", "Status atual", "Reenvio pendente", "Conferência",
  ];
  const ws = novaPlanilha(ctx, nome, titulo, SUBTITULO(rel), colunas.map((c) => (c === "Conferência" ? 60 : c === r.empresa || c === r.obra ? 34 : c.length > 14 ? 20 : 15)));
  const linhas: Valor[][] = cat.ats.map((at) => [
    ...(comCategoria ? [r.nomeCurto] : []),
    at.codigo, at.empresa, at.obra || NAO_INFORMADO, at.projeto || "—", at.tipo || "—", at.disciplina, rotuloAt(at),
    at.submissoes.length, dataExcel(at.dataSolicitacaoUltima), dataExcel(at.dataAnaliseUltima), at.statusAtual, at.pendenteAposUltima ? "Sim" : "Não", textoConferencia(at),
  ]);
  const t = addTabela(ctx, ws, 4, colunas, linhas, { formatos: { [colunas.indexOf("Data de solicitação (última)") + 1]: "dd/mm/yyyy", [colunas.indexOf("Data de análise (última)") + 1]: "dd/mm/yyyy" } });
  formatarStatus(ws, colLetra(colunas.indexOf("Status atual") + 1), t.primeira, t.ultima);
  ws.views = [{ state: "frozen", ySplit: 4, showGridLines: false }];
  return ws;
}

type LinhaStatus = { rotulo: string; c: Contagem };

/** Tabela: rótulo | 5 status | Total (fórmula) | % liberação (fórmula). */
function tabelaStatus(ctx: Ctx, ws: ExcelJS.Worksheet, linhaInicio: number, primeiraColuna: string, itens: LinhaStatus[]) {
  const colunas = [primeiraColuna, "Liberada", "Liberada c/ restrição", "Não liberada", "A conferir", "Sem resultado", "Total de ATs", "% liberadas (sobre ATs com resultado)"];
  const linhas: Valor[][] = itens.map((it, i) => {
    const r = linhaInicio + 1 + i;
    return [
      it.rotulo, it.c.liberada, it.c.restricao, it.c.naoLiberada, it.c.aConferir, it.c.semResultado,
      { formula: `SUM(B${r}:F${r})`, result: it.c.total },
      { formula: `IF(B${r}+C${r}+D${r}=0,0,(B${r}+C${r})/(B${r}+C${r}+D${r}))`, result: it.c.comResultado ? (it.c.liberada + it.c.restricao) / it.c.comResultado : 0 },
    ];
  });
  const t = addTabela(ctx, ws, linhaInicio, colunas, linhas, { formatos: { 8: "0.0%" } });
  // linha de totais (fora da tabela) com fórmulas de conferência
  const rt = t.ultima + 1;
  const total = contar([]);
  void total;
  ws.getCell(rt, 1).value = "TOTAL";
  const soma = (campo: keyof Contagem) => itens.reduce((s, i) => s + (i.c[campo] as number), 0);
  const campos: (keyof Contagem)[] = ["liberada", "restricao", "naoLiberada", "aConferir", "semResultado"];
  campos.forEach((campo, i) => {
    const L = colLetra(i + 2);
    ws.getCell(rt, i + 2).value = { formula: `SUM(${L}${t.primeira}:${L}${t.ultima})`, result: soma(campo) };
  });
  ws.getCell(rt, 7).value = { formula: `SUM(G${t.primeira}:G${t.ultima})`, result: soma("total") };
  const lib = soma("liberada") + soma("restricao");
  const comRes = soma("liberada") + soma("restricao") + soma("naoLiberada");
  ws.getCell(rt, 8).value = { formula: `IF(B${rt}+C${rt}+D${rt}=0,0,(B${rt}+C${rt})/(B${rt}+C${rt}+D${rt}))`, result: comRes ? lib / comRes : 0 };
  ws.getCell(rt, 8).numFmt = "0.0%";
  for (let c = 1; c <= 8; c++) {
    const cell = ws.getCell(rt, c);
    cell.font = { bold: true };
    cell.border = { top: { style: "thin", color: { argb: "FF94A3B8" } } };
  }
  return { ...t, totais: rt };
}

function graficoStatusEmpilhado(
  ctx: Ctx, ws: ExcelJS.Worksheet, titulo: string, t: { primeira: number; ultima: number }, linhaTitulo: number, colunaAncora: number,
) {
  const n = t.ultima - t.primeira + 1;
  const nome = ws.name;
  const ref = (col: string, a: number, b: number) => refPlanilha(nome, `$${col}$${a}:$${col}$${b}`);
  ctx.graficos.push({
    planilha: nome, titulo, tipo: "barras-empilhadas", horizontal: true,
    categoriasRef: ref("A", t.primeira, t.ultima),
    series: [
      { nomeRef: refPlanilha(nome, `$B$${linhaTitulo}`), valoresRef: ref("B", t.primeira, t.ultima), cor: VERDE },
      { nomeRef: refPlanilha(nome, `$C$${linhaTitulo}`), valoresRef: ref("C", t.primeira, t.ultima), cor: AMARELO },
      { nomeRef: refPlanilha(nome, `$D$${linhaTitulo}`), valoresRef: ref("D", t.primeira, t.ultima), cor: VERMELHO },
    ],
    col: colunaAncora, lin: t.ultima + 3, colFim: colunaAncora + 9, linFim: t.ultima + 3 + Math.max(16, Math.round(n * 1.5) + 6),
  });
}

function abaResumoGerencial(ctx: Ctx, nome: string, titulo: string, rel: RelatorioGeral, cat: RelatorioCategoria) {
  const r = ROTULOS[cat.categoria];
  const ws = novaPlanilha(ctx, nome, titulo, SUBTITULO(rel), [44, 16, 16, 16, 16, 16, 16, 16]);
  const c = cat.resumo.contagem;
  const base = 4;
  const itens: [string, number | string][] = [
    ...(cat.codigosSolicitados.length ? [[`${r.nomeCurto} solicitados (códigos)`, cat.resumo.entidadesSolicitadas] as [string, number]] : []),
    [`${r.nomeCurto} com AT numerada (códigos)`, cat.resumo.entidades],
    ["Empresas (nomes distintos)", cat.resumo.empresas],
    [cat.categoria === "PRESTADOR" ? "Obras/projetos (Obra de Referência da última submissão de cada AT)" : "Empreendimentos", cat.resumo.obras ?? "n/a"],
    ["Projetos (PEP informado)", cat.resumo.projetos ?? "n/a"],
  ];
  const kpi: Valor[][] = itens.map(([k, v]) => [k, v, null]);
  const linhaTotal = base + 1 + kpi.length + 1; // linha de "ATs analisadas"
  const primeiraStatus = linhaTotal + 1;
  const linhaBase = primeiraStatus + 5; // "ATs com resultado" (base dos percentuais)
  const status: [string, number, boolean][] = [
    ["ATs liberadas", c.liberada, true], ["ATs liberadas com restrição", c.restricao, true], ["ATs não liberadas", c.naoLiberada, true],
    ["ATs a conferir (status indefinido)", c.aConferir, false], ["ATs sem resultado (em análise/hold/canceladas)", c.semResultado, false],
  ];
  kpi.push([
    "ATs analisadas (com Nº de AT)",
    { formula: `SUM(B${primeiraStatus}:B${primeiraStatus + 4})`, result: c.total },
    null,
  ]);
  status.forEach(([k, v, naBase], i) => kpi.push([k, v, naBase
    ? { formula: `IF(B$${linhaBase}=0,0,B${primeiraStatus + i}/B$${linhaBase})`, result: c.comResultado ? v / c.comResultado : 0 }
    : null]));
  kpi.push(["ATs com resultado (base dos percentuais)", { formula: `SUM(B${primeiraStatus}:B${primeiraStatus + 2})`, result: c.comResultado }, { formula: `IF(B${linhaBase}=0,0,B${linhaBase}/B${linhaBase})`, result: c.comResultado ? 1 : 0 }]);
  kpi.push(["% liberadas (liberadas + c/ restrição)", { formula: `IF(B${linhaBase}=0,0,(B${primeiraStatus}+B${primeiraStatus + 1})/B${linhaBase})`, result: c.comResultado ? (c.liberada + c.restricao) / c.comResultado : 0 }, null]);
  const t = addTabela(ctx, ws, base, ["Indicador", "Quantidade", "% sobre ATs com resultado"], kpi, { formatos: { 3: "0.0%" } });
  ws.getCell(t.ultima, 2).numFmt = "0.0%"; // última linha = % liberadas

  // análises sem AT (à parte)
  const sa = cat.resumoSemAt;
  ws.getCell(t.ultima + 2, 1).value = `Análises SEM Nº de AT válido (tratadas isoladamente, fora dos totais acima): ${sa.total} — liberadas ${sa.liberada}, c/ restrição ${sa.restricao}, não liberadas ${sa.naoLiberada}, sem resultado ${sa.semResultado}`;
  ws.getCell(t.ultima + 2, 1).font = { italic: true, color: { argb: "FF64748B" } };
  ws.getCell(t.ultima + 4, 1).value = NOTA_PERCENTUAIS;
  ws.getCell(t.ultima + 4, 1).font = { italic: true, color: { argb: "FF64748B" } };
  ws.getCell(t.ultima + 3, 1).value = `Linhas lidas: ${cat.totalLinhasLidas} · submissões únicas: ${cat.totalSubmissoesUnicas} · cópias idênticas ignoradas: ${cat.totalDuplicadasIgnoradas}`;
  ws.getCell(t.ultima + 3, 1).font = { italic: true, color: { argb: "FF64748B" } };

  // gráfico: distribuição de status (rosca)
  ctx.graficos.push({
    planilha: ws.name, titulo: "Distribuição das ATs por situação", tipo: "rosca",
    categoriasRef: refPlanilha(ws.name, `$A$${primeiraStatus}:$A$${primeiraStatus + 2}`),
    series: [{ nomeRef: refPlanilha(ws.name, `$B$${base}`), valoresRef: refPlanilha(ws.name, `$B$${primeiraStatus}:$B$${primeiraStatus + 2}`), cor: VERDE }],
    coresFatias: [VERDE, AMARELO, VERMELHO],
    col: 4, lin: 3, colFim: 10, linFim: 20,
  });

  // por disciplina
  const linhaDisc = t.ultima + 7;
  ws.getCell(linhaDisc - 1, 1).value = "Distribuição por disciplina";
  ws.getCell(linhaDisc - 1, 1).font = { bold: true, size: 12, color: { argb: argb(NAVY) } };
  const disc = cat.porDisciplina.map((g) => ({ rotulo: g.rotulo, c: g.contagem }));
  const td = tabelaStatus(ctx, ws, linhaDisc, "Disciplina", disc);
  graficoStatusEmpilhado(ctx, ws, "ATs por disciplina e situação", td, linhaDisc, 0);
  ws.getColumn(1).width = 52;
  return ws;
}

function abaResumoIndividual(ctx: Ctx, nome: string, titulo: string, rel: RelatorioGeral, cat: RelatorioCategoria) {
  const r = ROTULOS[cat.categoria];
  const ws = novaPlanilha(ctx, nome, titulo, SUBTITULO(rel), [46, 16, 16, 16, 16, 16, 16, 16]);
  const itens = cat.porEntidade.map((g) => ({ rotulo: g.nota ? `${g.rotulo} (${g.nota})` : g.rotulo, c: g.contagem }));
  const t = tabelaStatus(ctx, ws, 4, `${r.entidade} — ${r.empresa}`, itens);
  graficoStatusEmpilhado(ctx, ws, `ATs por ${r.nomeCurto.toLowerCase().replace(/s$/, "")} e situação`, t, 4, 0);

  // detalhamento por disciplina (formato longo)
  const linhaDet = t.ultima + 4 + Math.max(16, Math.round(itens.length * 1.5) + 6);
  ws.getCell(linhaDet - 1, 1).value = `Detalhamento por ${r.entidade.split(" ")[0].toLowerCase()} e disciplina`;
  ws.getCell(linhaDet - 1, 1).font = { bold: true, size: 12, color: { argb: argb(NAVY) } };
  const longo: Valor[][] = [];
  cat.porEntidade.forEach((g) => {
    for (const [disciplina, c] of Object.entries(g.porDisciplina)) {
      longo.push([g.nota ? `${g.rotulo} (${g.nota})` : g.rotulo, disciplina, c.liberada, c.restricao, c.naoLiberada, c.aConferir, c.semResultado, c.total, c.pctLiberacao / 100]);
    }
  });
  addTabela(ctx, ws, linhaDet, [r.entidade + " — " + r.empresa, "Disciplina", "Liberada", "Liberada c/ restrição", "Não liberada", "A conferir", "Sem resultado", "Total", "% liberadas (sobre ATs com resultado)"], longo, { formatos: { 9: "0.0%" } });
  ws.getColumn(2).width = 28;
  return ws;
}

function abaNaoLiberadas(ctx: Ctx, nome: string, titulo: string, rel: RelatorioGeral, itens: { cat: RelatorioCategoria; at: AtConsolidada }[], comCategoria: boolean) {
  const colunas = [
    ...(comCategoria ? ["Categoria"] : []), "Código", "Empresa", "Obra/Empreendimento", "Disciplina (última)", "Código AT", "Data de solicitação (última)", "Data de análise (última)", "Revisão", "Status atual", "Conferência",
  ];
  const ws = novaPlanilha(ctx, nome, titulo, SUBTITULO(rel), colunas.map((c) => (c === "Conferência" ? 60 : c === "Empresa" || c === "Obra/Empreendimento" ? 34 : 16)));
  const linhas: Valor[][] = itens.map(({ cat, at }) => [
    ...(comCategoria ? [ROTULOS[cat.categoria].nomeCurto] : []),
    at.codigo, at.empresa, at.obra || NAO_INFORMADO, at.disciplina, rotuloAt(at),
    dataExcel(at.dataSolicitacaoUltima), dataExcel(at.dataAnaliseUltima),
    at.ultima?.revisao ?? null, at.statusAtual, textoConferencia(at),
  ]);
  const t = addTabela(ctx, ws, 4, colunas, linhas, { formatos: { [colunas.indexOf("Data de solicitação (última)") + 1]: "dd/mm/yyyy", [colunas.indexOf("Data de análise (última)") + 1]: "dd/mm/yyyy" } });
  formatarStatus(ws, colLetra(colunas.indexOf("Status atual") + 1), t.primeira, t.ultima);
  ws.views = [{ state: "frozen", ySplit: 4, showGridLines: false }];
}

function abaHistorico(ctx: Ctx, nome: string, titulo: string, rel: RelatorioGeral, cats: RelatorioCategoria[], comCategoria: boolean) {
  const colunas = [
    ...(comCategoria ? ["Categoria"] : []), "Código", "Empresa", "Disciplina (da submissão)", "Código AT", "Ord.", "Revisão", "Rev. AT",
    "Data solicitação", "Data análise", "Status na planilha", "Tratamento", "Status atual da AT", "ID no sistema", "Item",
  ];
  const ws = novaPlanilha(ctx, nome, titulo, SUBTITULO(rel), colunas.map((c) => (c === "Empresa" ? 32 : c === "Tratamento" ? 30 : 15)));
  const linhas: Valor[][] = [];
  for (const cat of cats) {
    for (const at of cat.ats) {
      const ultimaId = at.ultima?.id;
      at.submissoes.forEach((s, i) => {
        const tratamento = s.id === ultimaId ? "ÚLTIMA VÁLIDA (define o status)"
          : s.classe === "CONCLUSIVA" ? "Anterior (substituída)"
            : s.classe === "PENDENTE" ? "Pendente (em análise/hold)"
              : s.classe === "DESCONSIDERADA" ? "Desconsiderada (cancelada/obsoleta)" : "Status não reconhecido";
        linhas.push([
          ...(comCategoria ? [ROTULOS[cat.categoria].nomeCurto] : []),
          at.codigo, at.empresa, s.disciplina ?? "", rotuloAt(at), i + 1, s.revisao, s.revisao_at,
          dataExcel(s.data_solicitacao), dataExcel(s.data_analise), s.status_analise ?? "", tratamento, at.statusAtual, s.id, s.item,
        ]);
      });
      for (const d of at.duplicadas) {
        linhas.push([
          ...(comCategoria ? [ROTULOS[cat.categoria].nomeCurto] : []),
          at.codigo, at.empresa, d.disciplina ?? "", rotuloAt(at), "—", d.revisao, d.revisao_at,
          dataExcel(d.data_solicitacao), dataExcel(d.data_analise), d.status_analise ?? "", `Cópia idêntica do ID ${d.duplicadaDe} (não conta)`, at.statusAtual, d.id, d.item,
        ]);
      }
    }
  }
  const t = addTabela(ctx, ws, 4, colunas, linhas, {
    formatos: { [colunas.indexOf("Data solicitação") + 1]: "dd/mm/yyyy", [colunas.indexOf("Data análise") + 1]: "dd/mm/yyyy" },
  });
  formatarStatus(ws, colLetra(colunas.indexOf("Status atual da AT") + 1), t.primeira, t.ultima);
  ws.views = [{ state: "frozen", ySplit: 4, showGridLines: false }];
}

function abaInconsistencias(ctx: Ctx, nome: string, titulo: string, rel: RelatorioGeral, cats: RelatorioCategoria[], comCategoria: boolean) {
  const colunas = [...(comCategoria ? ["Categoria"] : []), "Severidade", "Tipo", "Código", "Empresa", "Disciplina", "Código AT", "Descrição"];
  const ws = novaPlanilha(ctx, nome, titulo, SUBTITULO(rel), colunas.map((c) => (c === "Descrição" ? 90 : c === "Empresa" ? 30 : c === "Tipo" ? 30 : 15)));
  const ordem = { ERRO: 0, AVISO: 1, INFO: 2 } as const;
  const itens = cats.flatMap((cat) => cat.inconsistencias.map((i) => ({ cat, ...i })))
    .sort((a, b) => ordem[a.flag.severidade] - ordem[b.flag.severidade]);
  const linhas: Valor[][] = itens.map(({ cat, at, flag }) => [
    ...(comCategoria ? [ROTULOS[cat.categoria].nomeCurto] : []),
    flag.severidade, flag.tipo, at.codigo, at.empresa, at.disciplina, rotuloAt(at), flag.descricao,
  ]);
  const t = addTabela(ctx, ws, 4, colunas, linhas);
  const colSev = colLetra(colunas.indexOf("Severidade") + 1);
  const regra = (txt: string, fundo: string, fonte: string) => ({
    type: "cellIs" as const, operator: "equal" as const, formulae: [`"${txt}"`], priority: 1,
    style: { fill: { type: "pattern" as const, pattern: "solid" as const, bgColor: { argb: argb(fundo) } }, font: { bold: true, color: { argb: argb(fonte) } } },
  });
  ws.addConditionalFormatting({ ref: `${colSev}${t.primeira}:${colSev}${t.ultima}`, rules: [regra("ERRO", VERMELHO, "FFFFFF"), regra("AVISO", "FACC15", "1F2937"), regra("INFO", "CBD5E1", "1F2937")] });
  ws.views = [{ state: "frozen", ySplit: 4, showGridLines: false }];
}

function abaSemAt(ctx: Ctx, nome: string, titulo: string, rel: RelatorioGeral, cats: RelatorioCategoria[], comCategoria: boolean) {
  const colunas = [
    ...(comCategoria ? ["Categoria"] : []), "Natureza", "Código", "Empresa", "Disciplina", "Obra", "Nº de análises", "Data de solicitação (última)",
    "Data de análise (última)", "Status da última submissão", "Possivelmente superada", "Observação",
  ];
  const ws = novaPlanilha(ctx, nome, titulo, SUBTITULO(rel), colunas.map((c) => (c === "Observação" ? 60 : c === "Empresa" || c === "Obra" ? 34 : 17)));
  const linhas: Valor[][] = cats.flatMap((cat) => cat.semAt.map((g): Valor[] => [
    ...(comCategoria ? [ROTULOS[cat.categoria].nomeCurto] : []),
    g.art ? "ART/RRT (normal sem AT)" : "Análise de projeto", g.codigo, g.empresa, g.disciplina, g.obra || NAO_INFORMADO, g.submissoes.length, dataExcel(g.dataSolicitacaoUltima), dataExcel(g.dataAnaliseUltima),
    g.statusAtual, g.possivelmenteSuperada ? (g.superadaPor ? `Sim — há AT posterior (${g.superadaPor})` : "Sim — só linhas canceladas/obsoletas") : "Não", g.motivos.join("; "),
  ]));
  ws.getCell(3, 1).value = "Análises sem Nº de AT válido ficam fora das ATs e dos totais: um registro por Código + Disciplina + Obra, com o status da última submissão do grupo.";
  ws.getCell(3, 1).font = { italic: true, color: { argb: "FF64748B" } };
  const t = addTabela(ctx, ws, 5, colunas, linhas);
  formatarStatus(ws, colLetra(colunas.indexOf("Status da última submissão") + 1), t.primeira, t.ultima);
  ws.views = [{ state: "frozen", ySplit: 5, showGridLines: false }];
}

function abaNormalizados(ctx: Ctx, rel: RelatorioGeral, cats: RelatorioCategoria[], comCategoria: boolean) {
  const colunas = [...(comCategoria ? ["Categoria"] : []), "Linha na planilha", "Item", "Código", "Disciplina", "Valor original", "Código de AT usado", "Regra", "Observação"];
  const ws = novaPlanilha(ctx, "Códigos normalizados", "Códigos de AT normalizados (só no código — a planilha não é alterada)", SUBTITULO(rel), colunas.map((c) => (c === "Observação" ? 70 : 20)));
  const regra: Record<string, string> = { formato: "Formato corrigido (zeros/prefixo)", ano_invalido: "Ano inválido → vínculo seguro", sem_vinculo: "Sem vínculo seguro (não vinculada)", sem_codigo: "Formato não reconhecido" };
  const linhas: Valor[][] = cats.flatMap((cat) => cat.normalizacoes.map((x): Valor[] => [
    ...(comCategoria ? [ROTULOS[cat.categoria].nomeCurto] : []),
    x.linhaPlanilha, x.item, x.codigo, x.disciplina, x.valorOriginal, x.atNorm ?? "— (sem código de AT)", regra[x.regra] ?? x.regra, [x.motivo, x.observacao].filter(Boolean).join(" · "),
  ]));
  addTabela(ctx, ws, 4, colunas, linhas);
  ws.views = [{ state: "frozen", ySplit: 4, showGridLines: false }];
}

function abaAlertas(ctx: Ctx, rel: RelatorioGeral, cats: RelatorioCategoria[], comCategoria: boolean) {
  const colunas = [...(comCategoria ? ["Categoria"] : []), "Tipo", "Código", "Empresa", "Disciplina", "Código AT", "Descrição"];
  const ws = novaPlanilha(ctx, "Alertas", "Alertas — análises sem AT, possivelmente superadas, em análise e dados a corrigir", SUBTITULO(rel), colunas.map((c) => (c === "Descrição" ? 100 : c === "Empresa" ? 30 : 18)));
  const linhas: Valor[][] = [];
  for (const cat of cats) {
    const cc = comCategoria ? [ROTULOS[cat.categoria].nomeCurto] : [];
    for (const g of cat.semAt.filter((x) => !x.art && (!x.possivelmenteSuperada || x.superadaPor))) { // ART/RRT sem AT é normal: não gera alerta
      linhas.push([...cc, g.possivelmenteSuperada ? "POSSIVELMENTE_SUPERADA" : "SEM_AT", g.codigo, g.empresa, g.disciplina, "—",
        g.possivelmenteSuperada ? `Análise sem N° AT (${g.submissoes.length}) possivelmente superada pela AT ${g.superadaPor}, posterior no mesmo código e disciplina.` : `Análise sem N° AT (${g.submissoes.length} submissão(ões)); status da última: ${g.statusAtual}.`]);
    }
    for (const at of cat.atsSemSubmissaoValida) {
      const emAnalise = at.submissoes.some((x) => x.classe === "PENDENTE");
      linhas.push([...cc, emAnalise ? "EM_ANALISE" : "SEM_SUBMISSAO_VALIDA", at.codigo, at.empresa, at.disciplina, at.numAt,
        emAnalise ? "AT somente em análise/hold — lista à parte, fora das contagens de liberação." : "AT só com submissões canceladas/obsoletas — fora das contagens."]);
    }
    for (const a of cat.alertas) linhas.push([...cc, a.tipo, a.codigo, a.empresa, a.disciplina, a.at || "—", a.descricao]);
    for (const { at, flag } of cat.inconsistencias.filter((i) => i.flag.severidade === "ERRO")) {
      linhas.push([...cc, flag.tipo, at.codigo, at.empresa, at.disciplina, at.numAt, flag.descricao]);
    }
  }
  addTabela(ctx, ws, 4, colunas, linhas);
  ws.views = [{ state: "frozen", ySplit: 4, showGridLines: false }];
}

// ------------------------------------------------------------- consolidado

function abaVisaoGeral(ctx: Ctx, rel: RelatorioGeral, p: RelatorioCategoria, c: RelatorioCategoria) {
  const ws = novaPlanilha(ctx, "Visão geral", "Relatório Consolidado — Prestadores + Cessionários", SUBTITULO(rel), [52, 16, 16, 16, 4]);
  const empresasGlobais = new Set([...p.ats, ...c.ats].map((a) => semAcento(a.empresa) ?? "").filter(Boolean)).size;
  const pc = p.resumo.contagem;
  const cc = c.resumo.contagem;
  const base = 4;
  const L = (i: number) => base + 1 + i; // linha de dados i
  const linhas: Valor[][] = [
    ["Prestadores analisados (códigos)", p.resumo.entidades, "—", "—"],
    ["Cessionários analisados (códigos)", "—", c.resumo.entidades, "—"],
    ["Empresas / cessionários (nomes distintos)", p.resumo.empresas, c.resumo.empresas, empresasGlobais],
    ["Obras/empreendimentos (n/a = a base não traz o dado)", p.resumo.obras ?? "n/a", c.resumo.obras ?? "n/a", p.resumo.obras !== null && c.resumo.obras !== null ? p.resumo.obras + c.resumo.obras : "—"],
    ["Projetos — PEP (n/a = a base não traz o dado)", p.resumo.projetos ?? "n/a", c.resumo.projetos ?? "n/a", p.resumo.projetos !== null && c.resumo.projetos !== null ? p.resumo.projetos + c.resumo.projetos : "—"],
    ["Total de ATs", { formula: `SUM(B${L(6)}:B${L(10)})`, result: pc.total }, { formula: `SUM(C${L(6)}:C${L(10)})`, result: cc.total }, { formula: `B${L(5)}+C${L(5)}`, result: pc.total + cc.total }],
    ["ATs liberadas", pc.liberada, cc.liberada, { formula: `B${L(6)}+C${L(6)}`, result: pc.liberada + cc.liberada }],
    ["ATs liberadas com restrição", pc.restricao, cc.restricao, { formula: `B${L(7)}+C${L(7)}`, result: pc.restricao + cc.restricao }],
    ["ATs não liberadas", pc.naoLiberada, cc.naoLiberada, { formula: `B${L(8)}+C${L(8)}`, result: pc.naoLiberada + cc.naoLiberada }],
    ["ATs a conferir", pc.aConferir, cc.aConferir, { formula: `B${L(9)}+C${L(9)}`, result: pc.aConferir + cc.aConferir }],
    ["ATs sem resultado", pc.semResultado, cc.semResultado, { formula: `B${L(10)}+C${L(10)}`, result: pc.semResultado + cc.semResultado }],
  ];
  const t = addTabela(ctx, ws, base, ["Indicador", "Prestadores", "Cessionários", "Global"], linhas);

  // percentuais
  const linhaPct = t.ultima + 3;
  ws.getCell(linhaPct - 1, 1).value = "Percentual de cada situação (sobre as ATs com resultado de cada categoria — as três somam 100%)";
  ws.getCell(linhaPct - 1, 1).font = { bold: true, size: 12, color: { argb: argb(NAVY) } };
  const rot = ["Liberadas", "Liberadas com restrição", "Não liberadas"];
  const campos: (keyof Contagem)[] = ["liberada", "restricao", "naoLiberada", "aConferir", "semResultado"];
  const totais = { B: pc.comResultado, C: cc.comResultado, D: pc.comResultado + cc.comResultado };
  const linhasPct: Valor[][] = rot.map((nome, i) => {
    const r = linhaPct + 1 + i;
    const v = (k: "B" | "C" | "D") => {
      const val = k === "B" ? pc[campos[i]] as number : k === "C" ? cc[campos[i]] as number : (pc[campos[i]] as number) + (cc[campos[i]] as number);
      return { formula: `IF(SUM(${k}$${L(6)}:${k}$${L(8)})=0,0,${k}${L(6 + i)}/SUM(${k}$${L(6)}:${k}$${L(8)}))`, result: totais[k] ? val / totais[k] : 0 };
    };
    return [nome, v("B"), v("C"), v("D")];
  });
  const tp = addTabela(ctx, ws, linhaPct, ["Situação", "Prestadores", "Cessionários", "Global"], linhasPct, { formatos: { 2: "0.0%", 3: "0.0%", 4: "0.0%" } });

  ws.getCell(tp.ultima + 1, 1).value = NOTA_PERCENTUAIS;
  ws.getCell(tp.ultima + 1, 1).font = { italic: true, color: { argb: "FF64748B" } };
  const sa = (x: RelatorioCategoria) => x.resumoSemAt;
  ws.getCell(tp.ultima + 3, 1).value = `Análises SEM Nº de AT (fora dos totais): prestadores ${sa(p).total} · cessionários ${sa(c).total}. Identificadores de naturezas diferentes não são fundidos: cada categoria mantém suas próprias chaves.`;
  ws.getCell(tp.ultima + 3, 1).font = { italic: true, color: { argb: "FF64748B" } };

  // gráficos
  ctx.graficos.push({
    planilha: ws.name, titulo: "Comparativo de situação: prestadores × cessionários × global (%)", tipo: "barras-agrupadas", formato: "0.0%",
    categoriasRef: refPlanilha(ws.name, `$A$${tp.primeira}:$A$${tp.primeira + 2}`),
    series: [
      { nomeRef: refPlanilha(ws.name, `$B$${linhaPct}`), valoresRef: refPlanilha(ws.name, `$B$${tp.primeira}:$B$${tp.primeira + 2}`), cor: "1B3A8A" },
      { nomeRef: refPlanilha(ws.name, `$C$${linhaPct}`), valoresRef: refPlanilha(ws.name, `$C$${tp.primeira}:$C$${tp.primeira + 2}`), cor: "0284C7" },
      { nomeRef: refPlanilha(ws.name, `$D$${linhaPct}`), valoresRef: refPlanilha(ws.name, `$D$${tp.primeira}:$D$${tp.primeira + 2}`), cor: "94A3B8" },
    ],
    col: 5, lin: 3, colFim: 13, linFim: 22,
  });
  ctx.graficos.push({
    planilha: ws.name, titulo: "Distribuição global das ATs por situação", tipo: "rosca",
    categoriasRef: refPlanilha(ws.name, `$A$${L(6)}:$A$${L(8)}`),
    series: [{ nomeRef: refPlanilha(ws.name, `$D$${base}`), valoresRef: refPlanilha(ws.name, `$D$${L(6)}:$D$${L(8)}`), cor: VERDE }],
    coresFatias: [VERDE, AMARELO, VERMELHO],
    col: 5, lin: 23, colFim: 13, linFim: 42,
  });
}

function abaResumoComparativo(ctx: Ctx, rel: RelatorioGeral, p: RelatorioCategoria, c: RelatorioCategoria) {
  const ws = novaPlanilha(ctx, "Resumo comparativo", "Resumo gerencial comparativo", SUBTITULO(rel), [46, 16, 16, 16, 16, 16, 16, 16]);
  const todas = [...p.ats, ...c.ats];
  const itens: LinhaStatus[] = [
    { rotulo: "Prestadores", c: p.resumo.contagem },
    { rotulo: "Cessionários", c: c.resumo.contagem },
    { rotulo: "Global", c: contar(todas) },
  ];
  const t = tabelaStatus(ctx, ws, 4, "Categoria", itens);
  graficoStatusEmpilhado(ctx, ws, "ATs por categoria e situação", { primeira: t.primeira, ultima: t.ultima }, 4, 0);

  const linhaTipo = t.ultima + 28;
  ws.getCell(linhaTipo - 1, 1).value = "Cessionários por tipo (Loja/Quiosque/Externo…)";
  ws.getCell(linhaTipo - 1, 1).font = { bold: true, size: 12, color: { argb: argb(NAVY) } };
  tabelaStatus(ctx, ws, linhaTipo, "Tipo", c.porTipo.map((g) => ({ rotulo: g.rotulo, c: g.contagem })));
}

function abaIndicadoresDisciplina(ctx: Ctx, rel: RelatorioGeral, p: RelatorioCategoria, c: RelatorioCategoria) {
  const ws = novaPlanilha(ctx, "Indicadores por disciplina", "Indicadores por disciplina — prestadores × cessionários", SUBTITULO(rel), [38, 18, 18, 14, 18, 18]);
  const grupos = agruparDisciplinas([...p.ats, ...c.ats]);
  const chaves = new Map(grupos.map((g) => [g.chave, g.rotulo]));
  const cont = (cat: RelatorioCategoria, k: string) => cat.porDisciplina.find((g) => (semAcento(g.rotulo) ?? "") === k)?.contagem;
  const linhas: Valor[][] = [...chaves.entries()].map(([k, rotulo], i) => {
    const r = 5 + i;
    const cp = cont(p, k); const cc = cont(c, k);
    return [
      rotulo, cp?.total ?? 0, cc?.total ?? 0, { formula: `B${r}+C${r}`, result: (cp?.total ?? 0) + (cc?.total ?? 0) },
      (cp?.pctLiberacao ?? 0) / 100, (cc?.pctLiberacao ?? 0) / 100,
    ];
  });
  const t = addTabela(ctx, ws, 4, ["Disciplina", "ATs prestadores", "ATs cessionários", "Total", "% liberadas prestadores", "% liberadas cessionários"], linhas, { formatos: { 5: "0.0%", 6: "0.0%" } });
  ctx.graficos.push({
    planilha: ws.name, titulo: "ATs por disciplina — prestadores × cessionários", tipo: "barras-agrupadas", horizontal: true,
    categoriasRef: refPlanilha(ws.name, `$A$${t.primeira}:$A$${t.ultima}`),
    series: [
      { nomeRef: refPlanilha(ws.name, "$B$4"), valoresRef: refPlanilha(ws.name, `$B$${t.primeira}:$B$${t.ultima}`), cor: "1B3A8A" },
      { nomeRef: refPlanilha(ws.name, "$C$4"), valoresRef: refPlanilha(ws.name, `$C$${t.primeira}:$C$${t.ultima}`), cor: "0284C7" },
    ],
    col: 7, lin: 3, colFim: 16, linFim: 3 + Math.max(20, Math.round(linhas.length * 1.6) + 6),
  });

  const linhaLongo = t.ultima + 4;
  ws.getCell(linhaLongo - 1, 1).value = "Detalhe por disciplina, categoria e situação";
  ws.getCell(linhaLongo - 1, 1).font = { bold: true, size: 12, color: { argb: argb(NAVY) } };
  const longo: Valor[][] = [];
  for (const [k, rotulo] of chaves) {
    for (const [cat, rel2] of [["Prestadores", p], ["Cessionários", c]] as const) {
      const cn = cont(rel2, k);
      if (cn) longo.push([rotulo, cat, cn.liberada, cn.restricao, cn.naoLiberada, cn.aConferir, cn.semResultado, cn.total, cn.pctLiberacao / 100]);
    }
  }
  addTabela(ctx, ws, linhaLongo, ["Disciplina", "Categoria", "Liberada", "Liberada c/ restrição", "Não liberada", "A conferir", "Sem resultado", "Total", "% liberadas (sobre ATs com resultado)"], longo, { formatos: { 9: "0.0%" } });
}

// ------------------------------------------------------------- entrada

export async function gerarExcelRelatorioGeral(rel: RelatorioGeral): Promise<{ buffer: Buffer; nomeArquivo: string }> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "GAT — Governança de ATs";
  wb.created = new Date(rel.geradoEm);
  const ctx: Ctx = { wb, graficos: [], tabelas: 0 };
  const p = rel.prestadores;
  const c = rel.cessionarios;

  if (rel.modalidade === "PRESTADORES" && p) {
    abaCompleta(ctx, "Relatório completo", "Relatório de Prestadores — situação atual de cada AT", rel, p, false);
    abaResumoGerencial(ctx, "Resumo gerencial", "Resumo gerencial — Prestadores", rel, p);
    abaResumoIndividual(ctx, "Resumo por prestador", "Resumo individual por prestador", rel, p);
    abaNaoLiberadas(ctx, "ATs não liberadas", "ATs que permanecem não liberadas — Prestadores", rel, p.naoLiberadas.map((at) => ({ cat: p, at })), false);
    abaSemAt(ctx, "Análises sem Nº AT", "Análises sem N° AT — Prestadores", rel, [p], false);
    abaHistorico(ctx, "Histórico de submissões", "Histórico completo das submissões — Prestadores", rel, [p], false);
    abaInconsistencias(ctx, "Inconsistências", "Inconsistências e registros para conferência — Prestadores", rel, [p], false);
    abaNormalizados(ctx, rel, [p], false);
    abaAlertas(ctx, rel, [p], false);
  } else if (rel.modalidade === "CESSIONARIOS" && c) {
    abaCompleta(ctx, "Relatório completo", "Relatório de Cessionários — situação atual de cada AT", rel, c, false);
    abaResumoGerencial(ctx, "Resumo gerencial", "Resumo gerencial — Cessionários", rel, c);
    abaResumoIndividual(ctx, "Resumo por cessionário", "Resumo individual por cessionário", rel, c);
    abaNaoLiberadas(ctx, "ATs não liberadas", "ATs que permanecem não liberadas — Cessionários", rel, c.naoLiberadas.map((at) => ({ cat: c, at })), false);
    abaSemAt(ctx, "Análises sem Nº AT", "Análises sem N° AT — Cessionários", rel, [c], false);
    abaHistorico(ctx, "Histórico de submissões", "Histórico completo das submissões — Cessionários", rel, [c], false);
    abaInconsistencias(ctx, "Inconsistências", "Inconsistências e registros para conferência — Cessionários", rel, [c], false);
    abaNormalizados(ctx, rel, [c], false);
    abaAlertas(ctx, rel, [c], false);
  } else if (rel.modalidade === "CONSOLIDADO" && p && c) {
    abaVisaoGeral(ctx, rel, p, c);
    abaCompleta(ctx, "Prestadores completo", "Relatório completo de Prestadores", rel, p, false);
    abaCompleta(ctx, "Cessionários completo", "Relatório completo de Cessionários", rel, c, false);
    abaResumoComparativo(ctx, rel, p, c);
    abaIndicadoresDisciplina(ctx, rel, p, c);
    abaNaoLiberadas(ctx, "ATs não liberadas", "ATs que permanecem não liberadas — Prestadores e Cessionários", rel,
      [...p.naoLiberadas.map((at) => ({ cat: p, at })), ...c.naoLiberadas.map((at) => ({ cat: c, at }))], true);
    abaSemAt(ctx, "Análises sem Nº AT", "Análises sem N° AT — Prestadores e Cessionários", rel, [p, c], true);
    abaHistorico(ctx, "Histórico de submissões", "Histórico completo das submissões — Prestadores e Cessionários", rel, [p, c], true);
    abaInconsistencias(ctx, "Inconsistências", "Inconsistências e registros para conferência — Prestadores e Cessionários", rel, [p, c], true);
    abaNormalizados(ctx, rel, [p, c], true);
    abaAlertas(ctx, rel, [p, c], true);
  }

  const bruto = Buffer.from(await wb.xlsx.writeBuffer());
  const buffer = await injetarGraficos(bruto, ctx.graficos);
  const data = new Date(rel.geradoEm).toISOString().slice(0, 10);
  return { buffer, nomeArquivo: `GAT_Relatorio_Geral_${rel.modalidade}_${data}.xlsx` };
}

export type { GrupoResumo, StatusAt };
export { pct };
