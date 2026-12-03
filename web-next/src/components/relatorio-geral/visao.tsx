import { contar, type GrupoSemAt, NOTA_PERCENTUAIS, pctResultado, type AtConsolidada, type Contagem, type GrupoResumo, type RelatorioCategoria, type StatusAt } from "@/lib/relatorio-geral/calculo";

/** Visualização em tela do Relatório Geral (somente leitura, sem estado). */

const COR = { liberada: "#16A34A", restricao: "#EAB308", naoLiberada: "#DC2626", outros: "#94A3B8" };
const fmtData = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");
const pct = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

function Cartao({ titulo, valor, cor }: { titulo: string; valor: string | number; cor?: string }) {
  return (
    <div className="rounded-2xl border border-(--color-border) bg-(--color-surface-1) px-4 py-3.5">
      <p className="text-xl font-semibold tabular-nums" style={cor ? { color: cor } : undefined}>{valor}</p>
      <p className="mt-0.5 text-xs text-(--color-text-weak)">{titulo}</p>
    </div>
  );
}

export function Legenda() {
  return (
    <div className="flex flex-wrap gap-4 text-xs text-(--color-text-weak)">
      {[["Liberada", COR.liberada], ["Liberada c/ restrição", COR.restricao], ["Não liberada", COR.naoLiberada]].map(([n, c]) => (
        <span key={n} className="inline-flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-sm" style={{ background: c }} />{n}</span>
      ))}
    </div>
  );
}

export function BarraStatus({ c, max }: { c: Contagem; max?: number }) {
  const base = max ?? c.total;
  const seg = (v: number, cor: string, rotulo: string) => v > 0 && (
    <div key={rotulo} title={`${rotulo}: ${v}`} className="flex h-full items-center justify-center text-[10px] font-semibold text-white" style={{ width: `${(v / (base || 1)) * 100}%`, background: cor, color: cor === COR.restricao ? "#1F2937" : "#fff" }}>{v}</div>
  );
  return (
    <div className="flex h-5 w-full overflow-hidden rounded bg-(--color-surface-2)">
      {seg(c.liberada, COR.liberada, "Liberada")}{seg(c.restricao, COR.restricao, "Liberada c/ restrição")}{seg(c.naoLiberada, COR.naoLiberada, "Não liberada")}
      {seg(c.aConferir + c.semResultado, COR.outros, "A conferir / sem resultado")}
    </div>
  );
}

export function PillStatus({ s }: { s: StatusAt }) {
  const estilo: Record<StatusAt, [string, string]> = {
    "LIBERADA": [COR.liberada, "#fff"], "LIBERADA COM RESTRIÇÃO": [COR.restricao, "#1F2937"], "NÃO LIBERADA": [COR.naoLiberada, "#fff"],
    "A CONFERIR": ["#64748B", "#fff"], "SEM RESULTADO": ["#CBD5E1", "#1F2937"],
  };
  return <span className="inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold" style={{ background: estilo[s][0], color: estilo[s][1] }}>{s}</span>;
}

export function GraficoGrupos({ titulo, grupos, limite = 25, proporcional }: { titulo: string; grupos: GrupoResumo[]; limite?: number; proporcional?: boolean }) {
  const max = Math.max(1, ...grupos.map((g) => g.contagem.total));
  return (
    <div className="rounded-2xl border border-(--color-border) bg-(--color-surface-1) p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-(--color-text)">{titulo}</h3><Legenda /></div>
      {grupos.length === 0 ? <p className="text-sm text-(--color-text-dim)">Sem dados para os filtros aplicados.</p> : (
        <ul className="space-y-1.5">
          {grupos.slice(0, limite).map((g) => (
            <li key={g.chave} className="grid grid-cols-[minmax(0,14rem)_1fr_3rem] items-center gap-2 text-xs">
              <span className="truncate text-(--color-text)" title={g.nota ? `${g.rotulo} — ${g.nota}` : g.rotulo}>{g.rotulo}{g.nota && <em className="text-(--color-text-dim)"> ({g.nota})</em>}</span>
              <BarraStatus c={g.contagem} max={proporcional ? undefined : max} />
              <span className="text-right tabular-nums text-(--color-text-weak)">{g.contagem.total}</span>
            </li>
          ))}
        </ul>
      )}
      {grupos.length > limite && <p className="mt-2 text-xs text-(--color-text-dim)">Exibindo {limite} de {grupos.length}; o Excel traz todos.</p>}
    </div>
  );
}

export function TabelaResumo({ titulo, primeira, grupos }: { titulo: string; primeira: string; grupos: GrupoResumo[] }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-(--color-border) bg-(--color-surface-1)">
      <h3 className="px-4 pt-4 text-sm font-semibold text-(--color-text)">{titulo}</h3>
      <table className="mt-2 w-full text-left text-xs">
        <thead className="text-(--color-text-weak)"><tr>
          <th className="px-4 py-2 font-medium">{primeira}</th><th className="px-2 py-2 text-right font-medium">ATs</th><th className="px-2 py-2 text-right font-medium">Liberadas</th>
          <th className="px-2 py-2 text-right font-medium">C/ restrição</th><th className="px-2 py-2 text-right font-medium">Não lib.</th><th className="px-2 py-2 text-right font-medium">A conferir</th><th className="px-4 py-2 text-right font-medium">% liberadas</th>
        </tr></thead>
        <tbody>
          {grupos.map((g) => (
            <tr key={g.chave} className="border-t border-(--color-border)">
              <td className="px-4 py-1.5 text-(--color-text)">{g.rotulo}{g.nota && <em className="ml-1 text-(--color-text-dim)">({g.nota})</em>}</td>
              <td className="px-2 text-right tabular-nums">{g.contagem.total}</td>
              <td className="px-2 text-right tabular-nums" style={{ color: COR.liberada }}>{g.contagem.liberada}</td>
              <td className="px-2 text-right tabular-nums" style={{ color: "#A16207" }}>{g.contagem.restricao}</td>
              <td className="px-2 text-right tabular-nums" style={{ color: COR.naoLiberada }}>{g.contagem.naoLiberada}</td>
              <td className="px-2 text-right tabular-nums">{g.contagem.aConferir + g.contagem.semResultado}</td>
              <td className="px-4 text-right tabular-nums">{pct(g.contagem.pctLiberacao)}</td>
            </tr>
          ))}
          {grupos.length === 0 && <tr><td colSpan={7} className="px-4 py-3 text-(--color-text-dim)">Sem dados para os filtros aplicados.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export function TabelaAts({ titulo, ats, limite = 150, comCategoria }: { titulo: string; ats: AtConsolidada[]; limite?: number; comCategoria?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-(--color-border) bg-(--color-surface-1)">
      <h3 className="px-4 pt-4 text-sm font-semibold text-(--color-text)">{titulo} <span className="font-normal text-(--color-text-dim)">({ats.length})</span></h3>
      <table className="mt-2 w-full text-left text-xs">
        <thead className="text-(--color-text-weak)"><tr>
          {comCategoria && <th className="px-4 py-2 font-medium">Categoria</th>}
          <th className="px-4 py-2 font-medium">Código</th><th className="px-2 py-2 font-medium">Empresa</th><th className="px-2 py-2 font-medium">Obra/Empreend.</th>
          <th className="px-2 py-2 font-medium">Disciplina (última)</th><th className="px-2 py-2 font-medium">Código AT</th><th className="px-2 py-2 font-medium">Data de solicitação (última)</th><th className="px-2 py-2 font-medium">Data de análise (última)</th><th className="px-4 py-2 font-medium">Status atual</th>
        </tr></thead>
        <tbody>
          {ats.slice(0, limite).map((at) => (
            <tr key={at.chave} className="border-t border-(--color-border)">
              {comCategoria && <td className="px-4 py-1.5">{at.categoria === "PRESTADOR" ? "Prestador" : "Cessionário"}</td>}
              <td className="px-4 py-1.5 font-medium text-(--color-text)">{at.codigo}</td><td className="px-2">{at.empresa}</td>
              <td className="max-w-56 truncate px-2" title={at.obra}>{at.obra || "—"}</td><td className="px-2">{at.disciplina}</td>
              <td className="px-2 tabular-nums">{at.numAt}</td>
              <td className="px-2 tabular-nums">{fmtData(at.dataSolicitacaoUltima)}</td>
              <td className="px-2 tabular-nums">{fmtData(at.dataAnaliseUltima)}</td>
              <td className="px-4"><PillStatus s={at.statusAtual} />{at.flags.some((f) => f.severidade === "ERRO") && <span title={at.flags.filter((f) => f.severidade === "ERRO").map((f) => f.descricao).join(" | ")} className="ml-1 cursor-help">⚠</span>}</td>
            </tr>
          ))}
          {ats.length === 0 && <tr><td colSpan={9} className="px-4 py-3 text-(--color-text-dim)">Nenhuma AT para os filtros aplicados.</td></tr>}
        </tbody>
      </table>
      {ats.length > limite && <p className="px-4 py-2 text-xs text-(--color-text-dim)">Exibindo {limite} de {ats.length}. O Excel traz todas as ATs, o histórico de submissões e as inconsistências.</p>}
    </div>
  );
}

export function TabelaSemAt({ grupos }: { grupos: GrupoSemAt[] }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-(--color-border) bg-(--color-surface-1)">
      <h3 className="px-4 pt-4 text-sm font-semibold text-(--color-text)">Análises sem N° AT <span className="font-normal text-(--color-text-dim)">({grupos.length} grupos — fora das ATs e dos totais)</span></h3>
      <p className="px-4 pt-1 text-xs text-(--color-text-dim)">Agrupadas por Código + Disciplina + Obra, com o status da última submissão do grupo. ART/RRT normalmente não tem N° AT — aparece aqui só para consulta, sem alerta.</p>
      <table className="mt-2 w-full text-left text-xs">
        <thead className="text-(--color-text-weak)"><tr>
          <th className="px-4 py-2 font-medium">Natureza</th><th className="px-2 py-2 font-medium">Código</th><th className="px-2 py-2 font-medium">Empresa</th><th className="px-2 py-2 font-medium">Disciplina</th><th className="px-2 py-2 font-medium">Obra</th>
          <th className="px-2 py-2 text-right font-medium">Análises</th><th className="px-2 py-2 font-medium">Última solicitação</th><th className="px-2 py-2 font-medium">Status</th><th className="px-4 py-2 font-medium">Observação</th>
        </tr></thead>
        <tbody>
          {grupos.slice(0, 120).map((g) => (
            <tr key={g.chave} className="border-t border-(--color-border)">
              <td className="px-4 py-1.5">{g.art ? "ART/RRT" : "Análise"}</td><td className="px-2 font-medium text-(--color-text)">{g.codigo}</td><td className="px-2">{g.empresa}</td><td className="px-2">{g.disciplina}</td>
              <td className="max-w-56 truncate px-2" title={g.obra}>{g.obra || "—"}</td><td className="px-2 text-right tabular-nums">{g.submissoes.length}</td>
              <td className="px-2 tabular-nums">{fmtData(g.dataSolicitacaoUltima)}</td><td className="px-2"><PillStatus s={g.statusAtual} /></td>
              <td className="px-4 text-(--color-text-dim)">{g.possivelmenteSuperada ? (g.superadaPor ? `possivelmente superada pela AT ${g.superadaPor}` : "possivelmente superada (só canceladas/obsoletas)") : g.motivos.join("; ")}</td>
            </tr>
          ))}
          {grupos.length === 0 && <tr><td colSpan={9} className="px-4 py-3 text-(--color-text-dim)">Nenhuma análise sem N° AT.</td></tr>}
        </tbody>
      </table>
      {grupos.length > 120 && <p className="px-4 py-2 text-xs text-(--color-text-dim)">Exibindo 120 de {grupos.length}; o Excel traz todos.</p>}
    </div>
  );
}

export function SecaoCategoria({ cat, titulo }: { cat: RelatorioCategoria; titulo: string }) {
  const c = cat.resumo.contagem;
  const entidades = cat.categoria === "PRESTADOR" ? "Prestadores" : "Cessionários";
  const erros = cat.inconsistencias.filter((i) => i.flag.severidade !== "INFO").length;
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold text-(--color-text)">{titulo}</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
        <Cartao titulo={cat.codigosSolicitados.length ? `${entidades} com AT numerada (de ${cat.resumo.entidadesSolicitadas} solicitados)` : `${entidades} com AT numerada`} valor={cat.resumo.entidades} />
        <Cartao titulo="Empresas" valor={cat.resumo.empresas} />
        <Cartao titulo={cat.categoria === "PRESTADOR" ? "Obras/projetos" : "Empreendimentos"} valor={cat.resumo.obras ?? "n/a"} />
        <Cartao titulo="Projetos (PEP)" valor={cat.resumo.projetos ?? "n/a"} />
        <Cartao titulo="ATs analisadas" valor={c.total} />
        <Cartao titulo="% liberadas (c/ e s/ restrição)" valor={pct(c.pctLiberacao)} />
        <Cartao titulo="ATs com resultado (base dos %)" valor={c.comResultado} />
        <Cartao titulo="Liberadas" valor={`${c.liberada} · ${pct(pctResultado(c.liberada, c))}`} cor={COR.liberada} />
        <Cartao titulo="Liberadas c/ restrição" valor={`${c.restricao} · ${pct(pctResultado(c.restricao, c))}`} cor="#A16207" />
        <Cartao titulo="Não liberadas" valor={`${c.naoLiberada} · ${pct(pctResultado(c.naoLiberada, c))}`} cor={COR.naoLiberada} />
        <Cartao titulo="ATs sem submissão válida (à parte)" valor={cat.atsSemSubmissaoValida.length} />
        <Cartao titulo="Análises sem Nº de AT (à parte)" valor={cat.resumoSemAt.total} />
        <Cartao titulo="Registros p/ conferência" valor={erros} />
      </div>
      <p className="text-xs text-(--color-text-dim)">{NOTA_PERCENTUAIS}</p>
      {cat.resumo.contagem.total === 0 && <p className="rounded-xl border border-(--color-border) bg-(--color-surface-1) px-4 py-3 text-sm text-(--color-text-dim)">Nenhuma AT encontrada para estes filtros.</p>}
      <div className="grid gap-4 xl:grid-cols-2">
        <GraficoGrupos titulo={`ATs por ${cat.categoria === "PRESTADOR" ? "prestador" : "cessionário"}`} grupos={cat.porEntidade} />
        <GraficoGrupos titulo="ATs por disciplina" grupos={cat.porDisciplina} />
      </div>
      <TabelaResumo titulo={`Resumo individual — ${entidades.toLowerCase()}`} primeira="Código — Empresa" grupos={cat.porEntidade} />
      <TabelaAts titulo="ATs que permanecem não liberadas" ats={cat.naoLiberadas} />
      <TabelaAts titulo="Relatório completo — situação atual de cada AT" ats={cat.ats} />
      <TabelaSemAt grupos={cat.semAt} />
      {(cat.normalizacoes.length > 0 || cat.alertas.length > 0 || cat.atsSemSubmissaoValida.length > 0) && (
        <details className="rounded-2xl border border-(--color-border) bg-(--color-surface-1) p-4 text-xs">
          <summary className="cursor-pointer text-sm font-semibold text-(--color-text)">
            Alertas e códigos normalizados ({cat.alertas.length + cat.atsSemSubmissaoValida.length} alertas · {cat.normalizacoes.filter((n) => n.atNorm).length} códigos normalizados)
          </summary>
          <ul className="mt-2 space-y-1 text-(--color-text-weak)">
            {cat.normalizacoes.filter((n) => n.atNorm).map((n) => <li key={`n${n.linhaId}`}>Normalizado (linha {n.linhaPlanilha ?? "—"}): {n.codigo} “{n.valorOriginal}” → {n.atNorm}</li>)}
            {cat.atsSemSubmissaoValida.map((a) => <li key={`e${a.chave}`}>{a.submissoes.some((x) => x.classe === "PENDENTE") ? "Em análise" : "Só canceladas/obsoletas"} (fora das contagens): {a.codigo} AT {a.numAt} — {a.disciplina}</li>)}
            {cat.alertas.map((a, i) => <li key={`a${i}`}>{a.codigo} · {a.descricao}</li>)}
          </ul>
          <p className="mt-2 text-(--color-text-dim)">A lista completa está no Excel (abas “Alertas” e “Códigos normalizados”).</p>
        </details>
      )}
    </section>
  );
}

export function SecaoComparativo({ p, c }: { p: RelatorioCategoria; c: RelatorioCategoria }) {
  const pc = p.resumo.contagem; const cc = c.resumo.contagem; const gl = contar([...p.ats, ...c.ats]);
  const g = (rotulo: string, ct: Contagem): GrupoResumo => ({ chave: rotulo, rotulo, contagem: ct, porDisciplina: {} });
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold text-(--color-text)">Visão geral da operação</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Cartao titulo="Prestadores analisados" valor={p.resumo.entidades} />
        <Cartao titulo="Cessionários analisados" valor={c.resumo.entidades} />
        <Cartao titulo="Total de ATs (global)" valor={gl.total} />
        <Cartao titulo="% liberadas (global, c/ e s/ restrição)" valor={pct(gl.pctLiberacao)} />
        <Cartao titulo="Liberadas" valor={`${gl.liberada} · ${pct(pctResultado(gl.liberada, gl))}`} cor={COR.liberada} />
        <Cartao titulo="Liberadas c/ restrição" valor={`${gl.restricao} · ${pct(pctResultado(gl.restricao, gl))}`} cor="#A16207" />
        <Cartao titulo="Não liberadas" valor={`${gl.naoLiberada} · ${pct(pctResultado(gl.naoLiberada, gl))}`} cor={COR.naoLiberada} />
        <Cartao titulo="Obras/empreendimentos (prestadores | cessionários)" valor={`${p.resumo.obras ?? "n/a"} | ${c.resumo.obras ?? "n/a"}`} />
      </div>
      <GraficoGrupos titulo="Comparativo entre categorias (proporção de cada situação)" proporcional grupos={[g("Prestadores", pc), g("Cessionários", cc), g("Global", gl)]} />
      <p className="text-xs text-(--color-text-dim)">{NOTA_PERCENTUAIS}</p>
      <p className="text-xs text-(--color-text-dim)">Prestadores e cessionários mantêm identificadores próprios — códigos e ATs de uma categoria nunca são fundidos com os da outra.</p>
    </section>
  );
}
