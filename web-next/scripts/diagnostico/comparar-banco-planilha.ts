/* Compara o BANCO (export CSV do Supabase) com a PLANILHA oficial, linha a linha pelo Item
 * (Item = linha da planilha − 5), e aponta:
 *   - ÓRFÃS/DUPLICADAS: registros do banco que não correspondem a nenhuma linha da planilha
 *     (ou que são cópia de um registro que já bate melhor) — são elas que aparecem no relatório
 *     como "análises sem N° AT" com "SEM RESULTADO" e como "Análises" a mais nos grupos;
 *   - DIVERGENTES: o registro que fica, mas com campos diferentes da planilha (disciplina,
 *     N° AT, status…) — corrige-se reimportando a planilha e aceitando os conflitos;
 *   - FALTANTES: linhas da planilha que não existem no banco.
 * Não grava nada. Gera um SQL (reversível) para arquivar as órfãs/duplicadas.
 *
 * Uso: npx tsx scripts/diagnostico/comparar-banco-planilha.ts <planilha.xlsm> <prestadores|cessionarios> <export.csv> [saida.sql]
 * Export (SQL Editor do Supabase → Download CSV):
 *   SELECT id, item, codigo, <prestador|cessionario> AS empresa, disciplina, revisao, data_solicitacao,
 *          data_analise, num_at, revisao_at, status_analise, criado_em
 *   FROM <prestadores|cessionarios> WHERE arquivado_em IS NULL ORDER BY item, id; */
import fs from "node:fs";
import { lerPlanilha } from "../../src/lib/planilha-analise";
import { semAcento } from "../../src/lib/planilha-analise-calculo";

const [arquivo, tabela, csv, saidaSql] = process.argv.slice(2);
if (!arquivo || !["prestadores", "cessionarios"].includes(tabela) || !csv) { console.error("Uso: <planilha.xlsm> <prestadores|cessionarios> <export.csv> [saida.sql]"); process.exit(2); }

function lerCsv(texto: string): Record<string, string>[] {
  const linhas: string[][] = []; let campo = ""; let linha: string[] = []; let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (aspas) { if (ch === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += ch; }
    else if (ch === '"') aspas = true;
    else if (ch === ",") { linha.push(campo); campo = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && texto[i + 1] === "\n") i++; linha.push(campo); campo = ""; if (linha.some((x) => x !== "")) linhas.push(linha); linha = []; }
    else campo += ch;
  }
  if (campo !== "" || linha.length) { linha.push(campo); linhas.push(linha); }
  const [cab, ...resto] = linhas;
  return resto.map((l) => Object.fromEntries(cab.map((c, i) => [c.trim(), (l[i] ?? "").trim()])));
}

const nulo = (v: unknown) => { const t = String(v ?? "").trim(); return t === "" || t.toLowerCase() === "null" ? "" : t; };
const placeholder = (v: string) => /^[*\-–—.\s0]*$/.test(v) || /^n\/?a$/i.test(v);
const atCmp = (v: unknown) => { const t = nulo(v); return placeholder(t) ? "" : t.replace(/\s+/g, ""); };
const txt = (v: unknown) => semAcento(nulo(v).replace(/\s+/g, " ")) ?? "";

(async () => {
  const entidade = tabela === "prestadores" ? "prestador" : "cessionario";
  const plan = (await lerPlanilha(fs.readFileSync(arquivo), tabela as "prestadores" | "cessionarios")).linhas as Record<string, unknown>[];
  const porItem = new Map<number, Record<string, unknown>>();
  for (const l of plan) if (l.item != null) porItem.set(Number(l.item), l);
  const db = lerCsv(fs.readFileSync(csv, "utf8"));
  console.log(`Planilha: ${plan.length} linhas · banco (ativos): ${db.length} registros`);

  const campos: [string, (d: Record<string, string>) => string, (p: Record<string, unknown>) => string][] = [
    ["código", (d) => txt(d.codigo).toUpperCase(), (p) => txt(p.codigo).toUpperCase()],
    ["disciplina", (d) => txt(d.disciplina), (p) => txt(p.disciplina)],
    ["revisão", (d) => nulo(d.revisao), (p) => nulo(p.revisao)],
    ["data de solicitação", (d) => nulo(d.data_solicitacao).slice(0, 10), (p) => nulo(p.data_solicitacao).slice(0, 10)],
    ["data de análise", (d) => nulo(d.data_analise).slice(0, 10), (p) => nulo(p.data_analise).slice(0, 10)],
    ["N° AT", (d) => atCmp(d.num_at), (p) => atCmp(p.num_at)],
    ["status", (d) => txt(d.status_analise).toUpperCase(), (p) => txt(p.status_analise).toUpperCase()],
  ];
  const divergencias = (d: Record<string, string>, p: Record<string, unknown>) => campos.filter(([, a, b]) => a(d) !== b(p)).map(([n]) => n);

  const porItemDb = new Map<number, Record<string, string>[]>();
  const semItem: Record<string, string>[] = [];
  for (const d of db) { const it = Number(d.item); if (!Number.isFinite(it) || !porItem.has(it)) semItem.push(d); else (porItemDb.get(it) ?? porItemDb.set(it, []).get(it)!).push(d); }

  const arquivar: { d: Record<string, string>; motivo: string }[] = [];
  const divergentes: { d: Record<string, string>; campos: string[] }[] = [];
  for (const d of semItem) arquivar.push({ d, motivo: "ÓRFÃ — o Item não existe na planilha" });
  for (const [it, lista] of porItemDb) {
    const p = porItem.get(it)!;
    const ord = [...lista].sort((a, b) => divergencias(a, p).length - divergencias(b, p).length || Number(b.id) - Number(a.id));
    const [melhor, ...resto] = ord;
    const dv = divergencias(melhor, p);
    if (dv.length) divergentes.push({ d: melhor, campos: dv });
    for (const r of resto) arquivar.push({ d: r, motivo: `DUPLICADA do registro ${melhor.id} (mesmo Item ${it}${divergencias(r, p).length ? "; diverge em " + divergencias(r, p).join(", ") : ""})` });
  }
  const faltantes = [...porItem.keys()].filter((it) => !porItemDb.has(it));

  console.log(`\nÓRFÃS/DUPLICADAS a arquivar: ${arquivar.length}`);
  for (const { d, motivo } of arquivar.slice(0, 60)) console.log(`  id ${d.id} · Item ${d.item} · ${d.codigo} · ${d.disciplina} · AT ${nulo(d.num_at) || "—"} · ${d.status_analise} → ${motivo}`);
  console.log(`\nREGISTROS QUE FICAM mas divergem da planilha (reimportar e aceitar o valor da planilha): ${divergentes.length}`);
  for (const { d, campos: c } of divergentes.slice(0, 60)) console.log(`  id ${d.id} · Item ${d.item} (linha ${Number(d.item) + 5}) · ${d.codigo} · diverge em: ${c.join(", ")}`);
  console.log(`\nLINHAS DA PLANILHA ausentes no banco: ${faltantes.length}${faltantes.length ? " (Itens " + faltantes.slice(0, 40).join(", ") + ")" : ""}`);

  if (saidaSql) {
    const ids = arquivar.map((x) => x.d.id).filter(Boolean);
    fs.writeFileSync(saidaSql, `-- Arquiva (reversível) ${ids.length} registros órfãos/duplicados de ${tabela}. Confira a lista antes.\n` +
      `UPDATE ${tabela} SET arquivado_em = to_char(now() AT TIME ZONE 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI:SS'), arquivado_por = 'reconciliacao-planilha', arquivado_teste = 0,\n` +
      `       motivo_arquivamento = 'Órfão/duplicado de importação (reconciliação com a planilha)'\nWHERE arquivado_em IS NULL AND id IN (${ids.join(",")});\n` +
      `-- Desfazer: UPDATE ${tabela} SET arquivado_em = NULL, arquivado_por = NULL, motivo_arquivamento = NULL WHERE arquivado_por = 'reconciliacao-planilha';\n`);
    console.log(`\nSQL gravado em ${saidaSql}`);
  }
})();
