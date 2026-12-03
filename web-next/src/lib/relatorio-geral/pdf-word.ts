import { criarDocumento, documentoParaBuffer as pdfParaBuffer, cabecalho, secao as pdfSecao, tabelaKpis, tabelaDados as pdfTabela, nomeArquivoPdf } from "@/lib/export-pdf";
import { desenharBarrasHorizontaisEmpilhadas, desenharDonut } from "@/lib/export-pdf-graficos";
import type { Paragraph, Table } from "docx";
import { cabecalhoInstitucional, documentoParaBuffer as wordParaBuffer, secao as wordSecao, paragrafo, tabelaDados as wordTabela, tabelaIndicadores, nomeArquivo } from "@/lib/export-word";
import { contar, type GrupoSemAt, NOTA_PERCENTUAIS, pctResultado, type AtConsolidada, type GrupoResumo, type RelatorioCategoria } from "@/lib/relatorio-geral/calculo";
import type { RelatorioGeral } from "@/lib/relatorio-geral/dados";

const VERDE = "#16A34A";
const AMARELO = "#EAB308";
const VERMELHO = "#DC2626";
const NOME: Record<"PRESTADOR" | "CESSIONARIO", string> = { PRESTADOR: "Prestadores", CESSIONARIO: "Cessionários" };

const fmtData = (iso: string | null | undefined) => (iso ? iso.split("-").reverse().join("/") : "—");
const pctTxt = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

function filtrosTexto(rel: RelatorioGeral): string {
  const f = rel.filtros;
  const escopo = rel.modalidade === "PRESTADORES" ? [f.codigos?.length ? `prestadores (códigos): ${f.codigos.join(", ")}` : "prestadores: todos"]
    : rel.modalidade === "CESSIONARIOS" ? ["cessionários: todos da base"]
      : [f.codigos?.length ? `prestadores (códigos): ${f.codigos.join(", ")}` : "prestadores: todos", "cessionários: todos da base"];
  const p = [
    ...escopo,
    f.de || f.ate ? `período: ${fmtData(f.de)} a ${fmtData(f.ate)}` : null,
    f.empresa ? `empresa: ${f.empresa}` : null, f.obra ? `obra/projeto: ${f.obra}` : null,
    f.disciplina ? `disciplina: ${f.disciplina}` : null, f.situacao ? `situação: ${f.situacao}` : null, f.tipo ? `tipo: ${f.tipo}` : null,
  ].filter(Boolean);
  return p.join(" · ");
}

function indicadores(cat: RelatorioCategoria): [string, string][] {
  const c = cat.resumo.contagem;
  const ent = NOME[cat.categoria].toLowerCase();
  return [
    ...(cat.codigosSolicitados.length ? [[`${NOME[cat.categoria]} solicitados (códigos)`, String(cat.resumo.entidadesSolicitadas)] as [string, string]] : []),
    [`${NOME[cat.categoria]} com AT numerada (códigos)`, String(cat.resumo.entidades)],
    ["Empresas (nomes distintos)", String(cat.resumo.empresas)],
    [cat.categoria === "PRESTADOR" ? "Obras/projetos (Obra de Referência da última submissão)" : "Empreendimentos", cat.resumo.obras === null ? "n/a" : String(cat.resumo.obras)],
    ["Projetos (PEP)", cat.resumo.projetos === null ? "n/a" : String(cat.resumo.projetos)],
    ["ATs analisadas (com Nº de AT)", String(c.total)],
    ["ATs com resultado (base dos percentuais)", String(c.comResultado)],
    ["ATs liberadas", `${c.liberada} (${pctTxt(pctResultado(c.liberada, c))})`],
    ["ATs liberadas com restrição", `${c.restricao} (${pctTxt(pctResultado(c.restricao, c))})`],
    ["ATs não liberadas", `${c.naoLiberada} (${pctTxt(pctResultado(c.naoLiberada, c))})`],
    ["ATs sem submissão válida (à parte)", String(cat.atsSemSubmissaoValida.length)],
    [`% liberadas (c/ e s/ restrição) — ${ent}`, pctTxt(c.pctLiberacao)],
    ["Análises sem Nº de AT (fora dos totais)", String(cat.resumoSemAt.total)],
  ];
}

const linhasGrupo = (grupos: GrupoResumo[]) => grupos.map((g) => ({
  rotulo: g.rotulo, segmentos: [g.contagem.liberada, g.contagem.restricao, g.contagem.naoLiberada], total: g.contagem.total,
}));

const linhaAt = (at: AtConsolidada) => ({
  "Código": at.codigo, "Empresa": at.empresa, "Disciplina": at.disciplina, "AT": at.numAt,
  "Solicitação (última)": fmtData(at.dataSolicitacaoUltima), "Análise (última)": fmtData(at.dataAnaliseUltima), "Status": at.statusAtual,
});
const COLUNAS_AT = ["Código", "Empresa", "Disciplina", "AT", "Solicitação (última)", "Análise (última)", "Status"];

const linhaSemAt = (g: GrupoSemAt) => ({
  "Natureza": g.art ? "ART/RRT" : "Análise", "Código": g.codigo, "Empresa": g.empresa, "Disciplina": g.disciplina, "Obra": g.obra || "—", "Análises": g.submissoes.length,
  "Solicitação (última)": fmtData(g.dataSolicitacaoUltima), "Status": g.statusAtual,
  "Observação": g.art ? "ART/RRT: normalmente sem N° AT" : g.possivelmenteSuperada ? (g.superadaPor ? `possivelmente superada pela AT ${g.superadaPor}` : "possivelmente superada (só canceladas/obsoletas)") : "sem N° AT",
});
const COLUNAS_SEM_AT = ["Natureza", "Código", "Empresa", "Disciplina", "Obra", "Análises", "Solicitação (última)", "Status", "Observação"];

// ---------------------------------------------------------------- PDF

function secaoPdfCategoria(doc: PDFKit.PDFDocument, cat: RelatorioCategoria) {
  const nome = NOME[cat.categoria];
  pdfSecao(doc, `${nome} — indicadores`);
  tabelaKpis(doc, indicadores(cat));

  const c = cat.resumo.contagem;
  doc.addPage();
  const larguraTotal = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  doc.font("Helvetica-Bold").fontSize(13).fillColor("#1B3A8A").text(`${nome} — situação das ATs`);
  doc.moveDown(0.4);
  const yDonut = doc.y;
  desenharDonut(doc, {
    x: doc.page.margins.left, y: yDonut, largura: larguraTotal * 0.62, altura: 190, titulo: "Distribuição por situação", valorAbsoluto: true, legendaLateral: true,
    fatias: [
      { rotulo: "Liberada", valor: c.liberada, cor: VERDE }, { rotulo: "Liberada c/ restrição", valor: c.restricao, cor: AMARELO },
      { rotulo: "Não liberada", valor: c.naoLiberada, cor: VERMELHO },
    ],
  });
  doc.y = yDonut + 200;
  const alturaDisc = desenharBarrasHorizontaisEmpilhadas(doc, {
    x: doc.page.margins.left, y: doc.y, largura: larguraTotal, titulo: "ATs por disciplina",
    cores: [VERDE, AMARELO, VERMELHO], legenda: ["Liberada", "Liberada c/ restrição", "Não liberada"], linhas: linhasGrupo(cat.porDisciplina).slice(0, 18),
  });
  doc.y += alturaDisc + 8;

  doc.addPage();
  const porEntidade = linhasGrupo(cat.porEntidade);
  for (let i = 0; i < porEntidade.length; i += 30) {
    if (i > 0) doc.addPage();
    const h = desenharBarrasHorizontaisEmpilhadas(doc, {
      x: doc.page.margins.left, y: doc.y, largura: larguraTotal, titulo: i === 0 ? `ATs por ${cat.categoria === "PRESTADOR" ? "prestador" : "cessionário"}` : "(continuação)",
      cores: [VERDE, AMARELO, VERMELHO], legenda: ["Liberada", "Liberada c/ restrição", "Não liberada"], linhas: porEntidade.slice(i, i + 30),
    });
    doc.y += h + 8;
  }

  doc.addPage();
  pdfSecao(doc, `${nome} — resumo individual`);
  pdfTabela(doc, ["Código — Empresa", "ATs", "Liberadas", "C/ restrição", "Não lib.", "% liberadas"],
    cat.porEntidade.map((g) => ({
      "Código — Empresa": g.nota ? `${g.rotulo} (${g.nota})` : g.rotulo, "ATs": g.contagem.total, "Liberadas": g.contagem.liberada, "C/ restrição": g.contagem.restricao,
      "Não lib.": g.contagem.naoLiberada, "% liberadas": pctTxt(g.contagem.pctLiberacao),
    })));
  pdfSecao(doc, `${nome} — ATs que permanecem não liberadas`);
  pdfTabela(doc, COLUNAS_AT, cat.naoLiberadas.map(linhaAt));
  pdfSecao(doc, `${nome} — análises sem N° AT (${cat.semAt.length} grupos, fora dos totais)`);
  pdfTabela(doc, COLUNAS_SEM_AT, cat.semAt.map(linhaSemAt));
  if (cat.normalizacoes.some((n) => n.atNorm)) {
    pdfSecao(doc, `${nome} — códigos de AT normalizados`);
    pdfTabela(doc, ["Linha", "Código", "Valor original", "AT usada"], cat.normalizacoes.filter((n) => n.atNorm).map((n) => ({ "Linha": n.linhaPlanilha ?? "—", "Código": n.codigo, "Valor original": n.valorOriginal, "AT usada": n.atNorm })));
  }
  const erros = cat.inconsistencias.filter((i) => i.flag.severidade !== "INFO");
  pdfSecao(doc, `${nome} — registros para conferência (${erros.length})`);
  const porTipo = new Map<string, number>();
  for (const i of erros) porTipo.set(i.flag.tipo, (porTipo.get(i.flag.tipo) ?? 0) + 1);
  pdfTabela(doc, ["Tipo", "Ocorrências"], [...porTipo.entries()].map(([Tipo, n]) => ({ "Tipo": Tipo, "Ocorrências": n })));
  doc.font("Helvetica-Oblique").fontSize(8.5).fillColor("#64748B").text(NOTA_PERCENTUAIS);
  doc.font("Helvetica-Oblique").fontSize(8.5).fillColor("#64748B").text("A lista completa de registros e o histórico de submissões estão no Excel.");
}

export async function gerarPdfRelatorioGeral(rel: RelatorioGeral): Promise<{ buffer: Buffer; nomeArquivo: string }> {
  const doc = criarDocumento({ paisagem: true });
  const titulo = rel.modalidade === "PRESTADORES" ? "Relatório de Prestadores" : rel.modalidade === "CESSIONARIOS" ? "Relatório de Cessionários" : "Relatório Consolidado";
  cabecalho(doc, `GAT — ${titulo}`, `Situação atual de cada AT · ${filtrosTexto(rel)}`);
  const p = rel.prestadores;
  const c = rel.cessionarios;

  if (rel.modalidade === "CONSOLIDADO" && p && c) {
    const pc = p.resumo.contagem; const cc = c.resumo.contagem; const gl = contar([...p.ats, ...c.ats]);
    const linha = (n: string, a: number, b: number, g: number) => [n, String(a), String(b), String(g)];
    pdfSecao(doc, "Visão geral da operação");
    pdfTabela(doc, ["Indicador", "Prestadores", "Cessionários", "Global"], [
      ["Códigos com AT numerada", p.resumo.entidades, c.resumo.entidades, "—"], ["Empresas (nomes distintos)", p.resumo.empresas, c.resumo.empresas, "—"],
      ["Obras/empreendimentos", p.resumo.obras ?? "n/a", c.resumo.obras ?? "n/a", "—"],
      ["ATs analisadas", pc.total, cc.total, gl.total], ["Liberadas", pc.liberada, cc.liberada, gl.liberada],
      ["Liberadas c/ restrição", pc.restricao, cc.restricao, gl.restricao], ["Não liberadas", pc.naoLiberada, cc.naoLiberada, gl.naoLiberada],
      ["% liberadas", pctTxt(pc.pctLiberacao), pctTxt(cc.pctLiberacao), pctTxt(gl.pctLiberacao)],
    ].map((l) => Object.fromEntries(["Indicador", "Prestadores", "Cessionários", "Global"].map((k, i) => [k, l[i]]))));
    void linha;
    const larguraTotal = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    desenharBarrasHorizontaisEmpilhadas(doc, {
      x: doc.page.margins.left, y: doc.y, largura: larguraTotal, titulo: "Comparativo de ATs por situação",
      cores: [VERDE, AMARELO, VERMELHO], legenda: ["Liberada", "Liberada c/ restrição", "Não liberada"],
      linhas: [
        { rotulo: "Prestadores", segmentos: [pc.liberada, pc.restricao, pc.naoLiberada], total: pc.total },
        { rotulo: "Cessionários", segmentos: [cc.liberada, cc.restricao, cc.naoLiberada], total: cc.total },
        { rotulo: "Global", segmentos: [gl.liberada, gl.restricao, gl.naoLiberada], total: gl.total },
      ], alturaLinha: 22,
    });
    doc.addPage();
    secaoPdfCategoria(doc, p);
    doc.addPage();
    secaoPdfCategoria(doc, c);
  } else if (p) {
    secaoPdfCategoria(doc, p);
  } else if (c) {
    secaoPdfCategoria(doc, c);
  }
  const buffer = await pdfParaBuffer(doc);
  return { buffer, nomeArquivo: nomeArquivoPdf("GAT_Relatorio_Geral", rel.modalidade, new Date(rel.geradoEm).toISOString().slice(0, 10)) };
}

// ---------------------------------------------------------------- Word

function secaoWord(cat: RelatorioCategoria): (Paragraph | Table)[] {
  const nome = NOME[cat.categoria];
  return [
    wordSecao(`${nome} — indicadores`, 1),
    ...tabelaIndicadores(indicadores(cat)),
    wordSecao(`${nome} — resumo individual`, 2),
    ...wordTabela(["Código — Empresa", "ATs", "Liberadas", "C/ restrição", "Não lib.", "% liberadas"],
      cat.porEntidade.map((g) => ({
        "Código — Empresa": g.nota ? `${g.rotulo} (${g.nota})` : g.rotulo, "ATs": g.contagem.total, "Liberadas": g.contagem.liberada, "C/ restrição": g.contagem.restricao,
        "Não lib.": g.contagem.naoLiberada, "% liberadas": pctTxt(g.contagem.pctLiberacao),
      }))),
    wordSecao(`${nome} — distribuição por disciplina`, 2),
    ...wordTabela(["Disciplina", "ATs", "Liberadas", "C/ restrição", "Não lib.", "% liberadas"],
      cat.porDisciplina.map((g) => ({
        "Disciplina": g.rotulo, "ATs": g.contagem.total, "Liberadas": g.contagem.liberada, "C/ restrição": g.contagem.restricao,
        "Não lib.": g.contagem.naoLiberada, "% liberadas": pctTxt(g.contagem.pctLiberacao),
      }))),
    wordSecao(`${nome} — ATs que permanecem não liberadas`, 2),
    ...wordTabela(COLUNAS_AT, cat.naoLiberadas.map(linhaAt)),
    wordSecao(`${nome} — análises sem N° AT (fora dos totais)`, 2),
    ...wordTabela(COLUNAS_SEM_AT, cat.semAt.map(linhaSemAt)),
  ];
}

export async function gerarWordRelatorioGeral(rel: RelatorioGeral, usuario: string): Promise<{ buffer: Buffer; nomeArquivo: string }> {
  const titulo = rel.modalidade === "PRESTADORES" ? "Relatório de Prestadores" : rel.modalidade === "CESSIONARIOS" ? "Relatório de Cessionários" : "Relatório Consolidado";
  const filhos: (Paragraph | Table)[] = [
    ...cabecalhoInstitucional({
      titulo: `GAT — ${titulo}`, subtitulo: "Situação atual de cada AT (última submissão válida)",
      periodoLabel: new Date(rel.geradoEm).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }),
      filtrosAplicados: { Filtros: filtrosTexto(rel) }, usuarioResponsavel: usuario,
    }),
  ];
  const p = rel.prestadores; const c = rel.cessionarios;
  if (rel.modalidade === "CONSOLIDADO" && p && c) {
    const pc = p.resumo.contagem; const cc = c.resumo.contagem; const gl = contar([...p.ats, ...c.ats]);
    filhos.push(wordSecao("Visão geral da operação", 1));
    filhos.push(...wordTabela(["Indicador", "Prestadores", "Cessionários", "Global"], [
      { Indicador: "ATs analisadas", Prestadores: pc.total, "Cessionários": cc.total, Global: gl.total },
      { Indicador: "Liberadas", Prestadores: pc.liberada, "Cessionários": cc.liberada, Global: gl.liberada },
      { Indicador: "Liberadas c/ restrição", Prestadores: pc.restricao, "Cessionários": cc.restricao, Global: gl.restricao },
      { Indicador: "Não liberadas", Prestadores: pc.naoLiberada, "Cessionários": cc.naoLiberada, Global: gl.naoLiberada },
      { Indicador: "% liberadas", Prestadores: pctTxt(pc.pctLiberacao), "Cessionários": pctTxt(cc.pctLiberacao), Global: pctTxt(gl.pctLiberacao) },
    ]));
    filhos.push(paragrafo("Prestadores e cessionários mantêm identificadores próprios; os códigos não são somados entre as categorias.", { italico: true }));
    filhos.push(...secaoWord(p), ...secaoWord(c));
  } else if (p) filhos.push(...secaoWord(p));
  else if (c) filhos.push(...secaoWord(c));
  filhos.push(paragrafo(NOTA_PERCENTUAIS, { italico: true }));
  filhos.push(paragrafo("Gráficos e o histórico completo das submissões estão disponíveis no arquivo Excel e no PDF.", { italico: true }));
  const buffer = await wordParaBuffer(filhos);
  return { buffer, nomeArquivo: nomeArquivo("GAT_Relatorio_Geral", rel.modalidade, new Date(rel.geradoEm).toISOString().slice(0, 10)) };
}
