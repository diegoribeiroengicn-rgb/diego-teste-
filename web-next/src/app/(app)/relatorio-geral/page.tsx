import { connection } from "next/server";
import { obterSessao } from "@/lib/session";
import { areaPermitida } from "@/lib/permissoes";
import { PERFIL_ADMIN, PERFIL_GESTOR } from "@/lib/administracao-calculo";
import { filtrosDaQuery, gerarRelatorioGeral, modalidadeDaQuery, obterListaPrestadores } from "@/lib/relatorio-geral/dados";
import { FiltrosRelatorioGeral } from "@/components/relatorio-geral/filtros";
import { ExportarRelatorioGeral } from "@/components/relatorio-geral/exportar";
import { SecaoCategoria, SecaoComparativo } from "@/components/relatorio-geral/visao";

export default async function PaginaRelatorioGeral({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const sessao = await obterSessao();
  if (!sessao) return null;

  if (!(await areaPermitida(sessao.id, sessao.perfil, "relatorios"))) {
    return (
      <div className="mx-auto max-w-3xl px-8 py-10">
        <h1 className="text-2xl font-semibold text-(--color-text)">Relatório Geral</h1>
        <p className="mt-3 rounded-xl border border-(--color-red)/30 bg-(--color-red)/10 px-4 py-3 text-sm text-(--color-red)">
          Acesso não autorizado ao módulo Relatórios. Solicite liberação ao administrador do sistema.
        </p>
      </div>
    );
  }

  const sp = await searchParams;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string") params.set(k, v);
  const modalidade = modalidadeDaQuery(params.get("modalidade"));
  const lista = await obterListaPrestadores();
  const filtros = filtrosDaQuery(params, lista);
  const rel = await gerarRelatorioGeral(modalidade, filtros);

  const valores = {
    modalidade,
    prestadores: (filtros.codigos ?? []).join(", "),
    de: filtros.de ?? "", ate: filtros.ate ?? "", empresa: filtros.empresa ?? "", obra: filtros.obra ?? "",
    disciplina: filtros.disciplina ?? "", situacao: filtros.situacao ?? "", tipo: filtros.tipo ?? "",
  };
  const podeSalvarLista = sessao.perfil === PERFIL_ADMIN || sessao.perfil === PERFIL_GESTOR;

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-(--color-text)">Relatório Geral</h1>
          <p className="mt-1 max-w-3xl text-sm text-(--color-text-weak)">
            Situação atual de cada AT, considerando todo o histórico de submissões: vale a última submissão com resultado
            (liberada, liberada com restrição ou não liberada). Independente dos dashboards; não altera nenhum dado.
          </p>
        </div>
        <ExportarRelatorioGeral modalidade={modalidade} filtros={filtros} />
      </header>

      <FiltrosRelatorioGeral valores={valores} podeSalvarLista={podeSalvarLista} />

      {modalidade === "CONSOLIDADO" && rel.prestadores && rel.cessionarios && <SecaoComparativo p={rel.prestadores} c={rel.cessionarios} />}
      {rel.prestadores && <SecaoCategoria cat={rel.prestadores} titulo="Prestadores" />}
      {rel.cessionarios && <SecaoCategoria cat={rel.cessionarios} titulo="Cessionários" />}
    </div>
  );
}
