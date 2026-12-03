import { obterPool } from "@/lib/db";
import { obterConfiguracao, definirConfiguracao } from "@/lib/administracao";
import {
  LISTA_PADRAO_PRESTADORES, montarRelatorioCategoria,
  type FiltrosRelatorio, type LinhaBase, type RelatorioCategoria,
} from "@/lib/relatorio-geral/calculo";

export type Modalidade = "PRESTADORES" | "CESSIONARIOS" | "CONSOLIDADO";

const CHAVE_CONFIG_PRESTADORES = "relatorio_geral_prestadores";

/** Lista (configurável, sem mexer no código) de códigos de prestadores do relatório. */
export async function obterListaPrestadores(): Promise<string[]> {
  const bruto = await obterConfiguracao(CHAVE_CONFIG_PRESTADORES, "");
  const lista = interpretarCodigos(bruto);
  return lista.length ? lista : LISTA_PADRAO_PRESTADORES;
}

export async function salvarListaPrestadores(codigos: string[]): Promise<void> {
  await definirConfiguracao(CHAVE_CONFIG_PRESTADORES, codigos.join(","));
}

export function interpretarCodigos(texto: string | null | undefined): string[] {
  return [...new Set((texto ?? "").split(/[\s,;]+/).map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z]\d{1,4}$/.test(c)))];
}

type LinhaBanco = {
  id: number; item: number | null; codigo: string | null; empresa: string | null; disciplina: string | null;
  obra: string | null; tipo: string | null; projeto: string | null; num_at: string | null; revisao: number | null;
  revisao_at: number | null; num_documentos: number | null; data_solicitacao: string | null;
  data_analise: string | null; status_analise: string | null;
};

/** Lê todas as submissões (uma linha = uma submissão) da base oficial — não
 * altera nada. Registros arquivados ficam de fora (já foram retirados da operação). */
export async function carregarLinhas(categoria: "PRESTADOR" | "CESSIONARIO"): Promise<LinhaBase[]> {
  const pool = obterPool();
  const sql = categoria === "PRESTADOR"
    ? `SELECT id, item, codigo, prestador AS empresa, disciplina, obra_referencia AS obra, NULL::text AS tipo, peps AS projeto,
              num_at, revisao, revisao_at, num_documentos, data_solicitacao, data_analise, status_analise
       FROM prestadores WHERE arquivado_em IS NULL`
    : `SELECT id, item, codigo, cessionario AS empresa, disciplina, obra_referencia AS obra, tipo, pep AS projeto,
              num_at, revisao, revisao_at, num_documentos, data_solicitacao, data_analise, status_analise
       FROM cessionarios WHERE arquivado_em IS NULL`;
  const { rows } = await pool.query<LinhaBanco>(sql);
  return rows.map((r) => ({ ...r }));
}

export type RelatorioGeral = {
  modalidade: Modalidade;
  filtros: FiltrosRelatorio;
  geradoEm: string;
  prestadores: RelatorioCategoria | null;
  cessionarios: RelatorioCategoria | null;
};

export async function gerarRelatorioGeral(modalidade: Modalidade, filtros: FiltrosRelatorio): Promise<RelatorioGeral> {
  const [linhasP, linhasC] = await Promise.all([
    modalidade !== "CESSIONARIOS" ? carregarLinhas("PRESTADOR") : Promise.resolve([]),
    modalidade !== "PRESTADORES" ? carregarLinhas("CESSIONARIO") : Promise.resolve([]),
  ]);
  // O filtro de códigos é de prestadores; cessionários usam os próprios identificadores.
  const { codigos, ...filtrosCessionarios } = filtros;
  void codigos;
  return {
    modalidade,
    filtros,
    geradoEm: new Date().toISOString(),
    prestadores: modalidade === "CESSIONARIOS" ? null : montarRelatorioCategoria(linhasP, "PRESTADOR", filtros),
    cessionarios: modalidade === "PRESTADORES" ? null : montarRelatorioCategoria(linhasC, "CESSIONARIO", filtrosCessionarios),
  };
}

export function filtrosDaQuery(params: URLSearchParams, listaPrestadores: string[]): FiltrosRelatorio {
  const texto = (k: string) => (params.get(k) ?? "").trim() || null;
  const situacao = texto("situacao");
  const codigosParam = params.get("prestadores");
  return {
    codigos: codigosParam === null ? listaPrestadores : interpretarCodigos(codigosParam),
    de: texto("de"),
    ate: texto("ate"),
    empresa: texto("empresa"),
    obra: texto("obra"),
    disciplina: texto("disciplina"),
    tipo: texto("tipo"),
    situacao: (["LIBERADA", "LIBERADA COM RESTRIÇÃO", "NÃO LIBERADA", "A CONFERIR", "SEM RESULTADO"] as const).find((s) => s === situacao) ?? null,
  };
}

export function modalidadeDaQuery(valor: string | null): Modalidade {
  const v = (valor ?? "").toUpperCase();
  return v === "CESSIONARIOS" || v === "CONSOLIDADO" ? v : "PRESTADORES";
}
