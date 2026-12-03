/* Testes de aceitação do Relatório Geral contra a planilha oficial.
 * Uso: npx tsx scripts/testes/relatorio-geral.ts "<caminho>/Controle_GAT_Projetos_2026.xlsm"
 * Lê a planilha pelo MESMO leitor da importação (lerPlanilha) e roda o cálculo do relatório.
 * Não grava nada — nem na planilha, nem no banco. */
import fs from "node:fs";
import ExcelJS from "exceljs";
import { normalizarAts } from "../../src/lib/relatorio-geral/normalizar-at";
import { lerPlanilha } from "../../src/lib/planilha-analise";
import {
  classificarStatus, compararSubmissoes, LISTA_PADRAO_PRESTADORES, montarRelatorioCategoria,
  type LinhaBase, type RelatorioCategoria,
} from "../../src/lib/relatorio-geral/calculo";

const arquivo = process.argv[2];
if (!arquivo) { console.error("Informe o caminho da planilha .xlsm"); process.exit(2); }

type Esperado = Record<string, [number, number, number, number]>; // código → [ATs, lib, c/rest, não lib]
const ESPERADO_P: Esperado = {
  P238: [10, 4, 3, 3], P240: [15, 4, 4, 7], P245: [8, 2, 3, 3], P249: [10, 7, 1, 2], P255: [4, 2, 0, 2],
  P256: [9, 4, 4, 1], P260: [1, 1, 0, 0], P267: [25, 14, 4, 7], P268: [13, 9, 1, 3], P205: [0, 0, 0, 0],
};
const ESPERADO_C: Esperado = {
  F577: [7, 5, 1, 1], L181: [1, 0, 1, 0], L315: [8, 5, 3, 0], L337: [9, 3, 6, 0], L338: [7, 4, 3, 0], L340: [6, 3, 3, 0],
  L342: [4, 3, 1, 0], L351: [9, 2, 4, 3], L361: [6, 1, 2, 3], L370: [7, 4, 3, 0], L371: [9, 4, 5, 0],
};
const TOTAL_P: [number, number, number, number] = [128, 54, 28, 46];
const TOTAL_C: [number, number, number, number] = [260, 103, 93, 64];

type Linha = Record<string, unknown>;
const s = (v: unknown) => (v == null ? null : String(v).trim() || null);
const n = (v: unknown) => (v == null || Number.isNaN(Number(v)) ? null : Number(v));

function paraBase(l: Linha, entidade: "prestador" | "cessionario"): LinhaBase {
  return {
    id: Number(l._linha_excel), linha_planilha: Number(l._linha_excel), at_invertido: !!l._at_invertido, item: n(l.item), codigo: s(l.codigo), empresa: s(l[entidade]), disciplina: s(l.disciplina),
    obra: entidade === "prestador" ? s(l.obra_referencia) : null, tipo: entidade === "cessionario" ? s(l.tipo) : null,
    projeto: entidade === "prestador" ? s(l.peps) : null, num_at: s(l.num_at), revisao: n(l.revisao), revisao_at: n(l.revisao_at),
    num_documentos: n(l.num_documentos), data_solicitacao: s(l.data_solicitacao), data_analise: s(l.data_analise), status_analise: s(l.status_analise),
  };
}

let falhas = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) { falhas++; console.log(`  ✗ ${msg}`); } };

function checagens(nome: string, rel: RelatorioCategoria, base: LinhaBase[], solicitados: string[]) {
  console.log(`\n== Checagens automáticas — ${nome}`);
  const antes = falhas;
  const codigosBase = new Set(base.map((l) => (l.codigo ?? "").trim().toUpperCase()).filter(Boolean));
  // 1. nenhuma AT repetida
  const chaves = rel.ats.map((a) => `${a.codigo}|${a.numAt}`);
  ok(new Set(chaves).size === chaves.length, `1. há AT repetida (${chaves.length - new Set(chaves).size})`);
  // 2. toda AT não liberada tem última submissão válida = NÃO LIBERADO (recalculado direto das linhas)
  const porId = new Map(base.map((l) => [l.id, l]));
  for (const at of rel.naoLiberadas) {
    const validas = at.submissoes.filter((x) => classificarStatus(x.status_analise).classe === "CONCLUSIVA").sort(compararSubmissoes);
    const ultima = validas[validas.length - 1];
    ok(!!ultima && classificarStatus(porId.get(ultima.id)?.status_analise).statusFinal === "NÃO LIBERADA", `2. AT ${at.codigo} ${at.numAt} listada como não liberada, mas a última válida não é NÃO LIBERADO`);
  }
  // 3. todo código do relatório existe na base
  for (const g of rel.porEntidade) ok(codigosBase.has(g.chave) || solicitados.includes(g.chave), `3. código ${g.chave} não existe na coluna Código da base`);
  for (const a of rel.ats) ok(codigosBase.has(a.codigo), `3. código ${a.codigo} (AT ${a.numAt}) não existe na base`);
  // 4. só os 3 status nas contagens (+ à parte: a conferir/sem resultado)
  const c = rel.resumo.contagem;
  ok(c.liberada + c.restricao + c.naoLiberada === c.comResultado, "4. contagens com status fora de LIBERADA/LIBERADA COM RESTRIÇÃO/NÃO LIBERADA");
  ok(c.aConferir === 0, `4. ${c.aConferir} AT(s) com status não reconhecido`);
  // 5. linhas = válidas + canceladas/obsoletas + em análise (por código)
  for (const [cod, l] of Object.entries(rel.linhasPorCodigo)) {
    if (solicitados.length && !solicitados.includes(cod)) continue;
    ok(l.total === l.validas + l.descartadas + l.emAnalise + l.outras, `5. código ${cod}: ${l.total} linhas ≠ ${l.validas} válidas + ${l.descartadas} canc./obs. + ${l.emAnalise} em análise + ${l.outras} status inválido`);
    if (l.outras > 0) console.log(`  ⚠ código ${cod}: ${l.outras} linha(s) com Status Análise inválido na base (listadas em Alertas) — fora das contagens`);
  }
  // 6. soma por status = total de ATs, por código e geral
  for (const g of rel.porEntidade) { const k = g.contagem; ok(k.liberada + k.restricao + k.naoLiberada + k.aConferir + k.semResultado === k.total, `6. soma dos status ≠ total em ${g.chave}`); }
  ok(c.liberada + c.restricao + c.naoLiberada + c.aConferir + c.semResultado === c.total && c.total === rel.ats.length, "6. soma geral dos status ≠ total de ATs");
  // 7. todos os códigos solicitados aparecem no resumo
  for (const cod of solicitados) ok(rel.porEntidade.some((g) => g.chave === cod), `7. código solicitado ${cod} ausente do resumo`);
  console.log(falhas === antes ? "  ✓ todas as checagens passaram" : `  ${falhas - antes} falha(s)`);
}

function aceitacao(nome: string, rel: RelatorioCategoria, esperado: Esperado, total: [number, number, number, number]) {
  console.log(`\n== Teste de aceitação — ${nome} (esperado × obtido)`);
  const c = rel.resumo.contagem;
  const linha = (rot: string, e: number[], o: number[]) => {
    const igual = e.every((x, i) => x === o[i]);
    if (!igual) falhas++;
    console.log(`  ${igual ? "✓" : "✗"} ${rot.padEnd(8)} esperado ${e.join("/")}  obtido ${o.join("/")}`);
  };
  linha("TOTAL", total, [c.total, c.liberada, c.restricao, c.naoLiberada]);
  for (const [cod, e] of Object.entries(esperado)) {
    const g = rel.porEntidade.find((x) => x.chave === cod)?.contagem;
    linha(cod, e, g ? [g.total, g.liberada, g.restricao, g.naoLiberada] : [0, 0, 0, 0]);
  }
}

const LINHAS_INDEVIDAS_C = [633, 632, 631, 646, 521, 637, 340, 636, 659, 649, 617, 619, 494, 616, 499, 622];

async function testesPontuais(buf: Buffer, p: LinhaBase[], c: LinhaBase[], relP: RelatorioCategoria, relC: RelatorioCategoria) {
  const checa = (cond: boolean, rot: string, det = "") => { if (!cond) falhas++; console.log(`  ${cond ? "✓" : "✗"} ${rot}${det ? "  " + det : ""}`); };
  console.log("\n== Regressão (não pode mudar)");
  const cp = relP.resumo.contagem, cc = relC.resumo.contagem;
  checa(cp.total === 128 && cp.liberada === 54 && cp.restricao === 28 && cp.naoLiberada === 46, "Prestadores 128 ATs → 54/28/46", `obtido ${cp.total} → ${cp.liberada}/${cp.restricao}/${cp.naoLiberada}`);
  checa(relP.resumo.entidades === 22 && relP.resumo.empresas === 10 && relP.resumo.obras === 57 && relP.resumo.projetos === 17, "Prestadores: 22 códigos, 10 empresas, 57 obras, 17 PEPs", `obtido ${relP.resumo.entidades}/${relP.resumo.empresas}/${relP.resumo.obras}/${relP.resumo.projetos}`);
  checa(relP.semAt.length === 48, "Prestadores: 48 grupos sem N° AT", `obtido ${relP.semAt.length}`);
  checa(cc.total === 260 && cc.liberada === 103 && cc.restricao === 93 && cc.naoLiberada === 64, "Cessionários 260 ATs → 103/93/64", `obtido ${cc.total} → ${cc.liberada}/${cc.restricao}/${cc.naoLiberada}`);
  checa(relC.resumo.entidades === 68 && relC.resumo.empresas === 70, "Cessionários: 68 códigos, 70 empresas", `obtido ${relC.resumo.entidades}/${relC.resumo.empresas}`);
  checa(relP.naoLiberadas.length === 46 && relC.naoLiberadas.length === 64, "Não liberadas: 46 (prestadores) e 64 (cessionários)", `obtido ${relP.naoLiberadas.length}/${relC.naoLiberadas.length}`);

  console.log("\n== Análises sem N° AT");
  checa(relC.semAt.length === 91, "1. Cessionários: 91 grupos sem N° AT", `obtido ${relC.semAt.length}`);
  const idsGrupos = new Set(relC.semAt.flatMap((g) => g.submissoes.map((x) => x.id)));
  const indevidas = LINHAS_INDEVIDAS_C.filter((l) => idsGrupos.has(l));
  checa(indevidas.length === 0, "1. nenhum dos 16 grupos indevidos (linhas 633, 632, 631, 646, 521…)", indevidas.length ? `linhas ainda em grupo sem AT: ${indevidas.join(", ")}` : "");
  checa(!relC.semAt.some((g) => g.codigo === "L072" && g.disciplina.toUpperCase().startsWith("EL")), "1. L072 ELÉTRICA (02/09) inexistente — não aparece");
  for (const [cod, disc] of [["F322", "ELETRICA"], ["L194", "ART/RRT"], ["L323", "ART/RRT"]]) {
    const g = relC.semAt.find((x) => x.codigo === cod && (x.disciplina.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase() === disc));
    checa(!!g && g.submissoes.length === 1, `2. ${cod} ${disc}: Análises = 1`, `obtido ${g?.submissoes.length ?? "grupo ausente"}`);
  }
  for (const [nome, rel, base] of [["prestadores", relP, p], ["cessionários", relC, c]] as const) {
    const norm = normalizarAts(base.map((b) => ({ id: b.id, codigo: (b.codigo ?? "").trim().toUpperCase(), disciplina: b.disciplina, num_at: b.num_at })));
    const vinc = rel.semAt.flatMap((g) => g.submissoes).filter((x) => norm.get(x.id)?.atNorm);
    checa(vinc.length === 0, `3. ${nome}: nenhum grupo sem N° AT contém linha com N° AT vinculável`, vinc.length ? `linhas: ${vinc.map((x) => x.id).join(", ")}` : "");
    const ruins = rel.semAt.filter((g) => g.statusAtual === "SEM RESULTADO" && g.submissoes.some((x) => classificarStatus(x.status_analise).classe === "CONCLUSIVA"));
    checa(ruins.length === 0, `4. ${nome}: nenhum grupo SEM RESULTADO contém linha com status válido`, ruins.length ? `${ruins.length} grupo(s)` : "");
  }

  console.log("\n== Códigos de AT normalizados");
  const linhasP = relP.normalizacoes.map((x) => x.linhaPlanilha).sort((a, b) => (a ?? 0) - (b ?? 0));
  checa(JSON.stringify(linhasP) === JSON.stringify([580, 641, 645, 651, 663, 674, 721, 722]), "5. Prestadores: 8 itens nas linhas 580, 641, 645, 651, 663, 674, 721, 722", `obtido ${linhasP.join(", ")}`);
  checa(relC.normalizacoes.length === 0, "6. Cessionários: tabela de normalizados vazia", `obtido ${relC.normalizacoes.length}`);
  const l147 = relC.alertas.filter((a) => a.tipo === "AT_ANO_ATIPICO" && a.codigo === "L147");
  checa(l147.length === 1 && /564, 640 e 793/.test(l147[0].descricao), "6. L147 0123/23 aparece uma vez em Alertas, citando 564, 640 e 793", l147[0]?.descricao ?? "ausente");

  console.log("\n== Rastreabilidade (7): N° AT da linha citada = Valor original");
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf as unknown as Parameters<typeof wb.xlsx.load>[0]);
  const limpa = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
  let verificados = 0, ruinsT7 = 0;
  for (const [aba, rel] of [["PROJ_PREST", relP], ["PROJ_CESS", relC]] as const) {
    const ws = wb.getWorksheet(aba)!; const cab: Record<string, number> = {};
    ws.getRow(5).eachCell((cel, i) => { cab[limpa(cel.value)] = i; });
    const citacoes = [
      ...rel.normalizacoes.map((x) => ({ linha: x.linhaPlanilha, original: x.valorOriginal, inv: x.observacao != null })),
      ...rel.alertas.filter((a) => a.tipo === "AT_ANO_ATIPICO" || a.tipo === "AT_SEM_VINCULO").flatMap((a) => {
        const ls = [...a.descricao.matchAll(/linhas? ([\d, e]+)\)/g)].flatMap((m) => m[1].match(/\d+/g) ?? []).map(Number);
        return ls.map((linha) => ({ linha, original: a.at, inv: false }));
      }),
    ];
    for (const ct of citacoes) {
      const cel = ws.getRow(ct.linha as number);
      const noAt = limpa(cel.getCell(cab["N° AT"]).value), noRev = limpa(cel.getCell(cab["REV. AT"]).value);
      const confere = ct.inv ? noRev === ct.original : noAt === ct.original;
      verificados++; if (!confere) { ruinsT7++; console.log(`  ✗ ${aba} linha ${ct.linha}: planilha tem N° AT "${noAt}" / REV. AT "${noRev}" ≠ valor original "${ct.original}"`); }
    }
  }
  checa(ruinsT7 === 0, `7. ${verificados} itens que citam "Linha" conferidos na planilha`);
  const itens = [...p, ...c].filter((b) => b.item != null && b.linha_planilha != null && b.item + 5 !== b.linha_planilha);
  checa(itens.length === 0, "7. Item = linha − 5 em todas as linhas (derivação usada quando só o banco é conhecido)", itens.length ? `${itens.length} exceções` : "");
}

(async () => {
  const buf = fs.readFileSync(arquivo);
  const p = (await lerPlanilha(buf, "prestadores")).linhas.map((l) => paraBase(l as Linha, "prestador"));
  const c = (await lerPlanilha(buf, "cessionarios")).linhas.map((l) => paraBase(l as Linha, "cessionario"));
  console.log(`Planilha: ${arquivo}\nLinhas lidas — PROJ_PREST: ${p.length} (última linha ${Math.max(...p.map((l) => l.id))}) · PROJ_CESS: ${c.length} (última linha ${Math.max(...c.map((l) => l.id))})`);
  const relP = montarRelatorioCategoria(p, "PRESTADOR", { codigos: LISTA_PADRAO_PRESTADORES });
  const relC = montarRelatorioCategoria(c, "CESSIONARIO", {});
  console.log(`Normalizações de N° AT: prestadores ${relP.normalizacoes.length}, cessionários ${relC.normalizacoes.length}`);
  for (const x of [...relP.normalizacoes, ...relC.normalizacoes]) console.log(`   linha ${x.linhaPlanilha} (Item ${x.item}): ${x.codigo} "${x.valorOriginal}" → ${x.atNorm}`);
  checagens("Prestadores (23 códigos)", relP, p, LISTA_PADRAO_PRESTADORES);
  checagens("Cessionários", relC, c, []);
  aceitacao("Prestadores (23 códigos)", relP, ESPERADO_P, TOTAL_P);
  aceitacao("Cessionários", relC, ESPERADO_C, TOTAL_C);
  await testesPontuais(buf, p, c, relP, relC);
  console.log(falhas ? `\nRESULTADO: ${falhas} divergência(s).` : "\nRESULTADO: tudo conforme.");
  process.exit(falhas ? 1 : 0);
})();
