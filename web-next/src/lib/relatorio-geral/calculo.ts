import { numAtNormalizado, semAcento } from "@/lib/planilha-analise-calculo";

/** Núcleo (puro, sem acesso a banco) do Relatório Geral: transforma as
 * linhas de PROJ_PREST/PROJ_CESS (cada linha = uma submissão) em ATs
 * consolidadas, com a última situação válida de cada AT.
 *
 * Regras:
 *  - AT = chave composta categoria + código + disciplina (sem acento) +
 *    N° AT normalizado. O mesmo número de AT em códigos diferentes NÃO é
 *    fundido (é sinalizado).
 *  - Linhas sem N° AT válido ("***", "0", vazio…) nunca são fundidas: cada
 *    uma é uma análise "sem AT", contada à parte e sinalizada.
 *  - Submissão conclusiva = LIBERADO, LIBERADO C/ REST. ou NÃO LIBERADO.
 *    EM ANÁLISE/EM HOLD são pendentes (não definem o status atual);
 *    CANCELADO/OBSOLETO são desconsideradas (ficam só no histórico).
 *  - Status atual = a última submissão conclusiva (por Data Análise,
 *    depois revisão, revisão da AT, item). Se duas conclusivas empatam na
 *    data mais recente com status diferentes, o status é "A CONFERIR" —
 *    nunca se escolhe arbitrariamente.
 *  - Submissões idênticas (cópias) são contadas uma só vez. */

export type Categoria = "PRESTADOR" | "CESSIONARIO";
export type StatusFinal = "LIBERADA" | "LIBERADA COM RESTRIÇÃO" | "NÃO LIBERADA";
export type StatusAt = StatusFinal | "A CONFERIR" | "SEM RESULTADO";
export type ClasseSubmissao = "CONCLUSIVA" | "PENDENTE" | "DESCONSIDERADA" | "INDEFINIDA";

export const STATUS_ORDEM: StatusAt[] = ["LIBERADA", "LIBERADA COM RESTRIÇÃO", "NÃO LIBERADA", "A CONFERIR", "SEM RESULTADO"];

export type LinhaBase = {
  id: number;
  item: number | null;
  codigo: string | null;
  empresa: string | null;
  disciplina: string | null;
  obra: string | null;
  tipo: string | null;
  projeto: string | null;
  num_at: string | null;
  revisao: number | null;
  revisao_at: number | null;
  num_documentos: number | null;
  data_solicitacao: string | null;
  data_analise: string | null;
  status_analise: string | null;
};

export type Submissao = LinhaBase & {
  categoria: Categoria;
  atNorm: string | null;
  classe: ClasseSubmissao;
  statusFinal: StatusFinal | null;
  /** Data usada na ordenação cronológica (Data Análise; senão Data de Solicitação). */
  dataEfetiva: string | null;
  duplicadaDe: number | null;
};

export type Inconsistencia = {
  severidade: "ERRO" | "AVISO" | "INFO";
  tipo: string;
  descricao: string;
};

export type AtConsolidada = {
  chave: string;
  categoria: Categoria;
  codigo: string;
  empresa: string;
  obra: string;
  projeto: string;
  tipo: string;
  disciplina: string;
  numAt: string | null;
  /** Submissões únicas em ordem cronológica. */
  submissoes: Submissao[];
  /** Cópias idênticas ignoradas nos quantitativos (preservadas aqui). */
  duplicadas: Submissao[];
  ultima: Submissao | null;
  statusAtual: StatusAt;
  dataUltima: string | null;
  pendenteAposUltima: boolean;
  flags: Inconsistencia[];
};

const STATUS_CONCLUSIVOS: Record<string, StatusFinal> = {
  "LIBERADO": "LIBERADA",
  "LIBERADA": "LIBERADA",
  "NAO LIBERADO": "NÃO LIBERADA",
  "NAO LIBERADA": "NÃO LIBERADA",
};

export function classificarStatus(bruto: string | null | undefined): { classe: ClasseSubmissao; statusFinal: StatusFinal | null } {
  const s = (semAcento(bruto) ?? "").replace(/\s+/g, " ");
  if (!s) return { classe: "INDEFINIDA", statusFinal: null };
  if (/^LIBERAD[OA]\b.*\bREST/.test(s)) return { classe: "CONCLUSIVA", statusFinal: "LIBERADA COM RESTRIÇÃO" };
  if (s in STATUS_CONCLUSIVOS) return { classe: "CONCLUSIVA", statusFinal: STATUS_CONCLUSIVOS[s] };
  if (s === "EM ANALISE" || s === "EM HOLD") return { classe: "PENDENTE", statusFinal: null };
  if (s === "CANCELADO" || s === "OBSOLETO") return { classe: "DESCONSIDERADA", statusFinal: null };
  return { classe: "INDEFINIDA", statusFinal: null };
}

const limpar = (v: string | null | undefined) => (v ?? "").trim();
const vazioTexto = (v: string | null | undefined) => limpar(v) === "";

function chaveOrdenacao(s: Submissao): [string, number, number, number, number] {
  return [s.dataEfetiva ?? s.data_solicitacao ?? "", s.revisao ?? -1, s.revisao_at ?? -1, s.item ?? 0, s.id];
}

function compararSubmissoes(a: Submissao, b: Submissao): number {
  const ka = chaveOrdenacao(a);
  const kb = chaveOrdenacao(b);
  if (ka[0] !== kb[0]) return ka[0] < kb[0] ? -1 : 1;
  for (let i = 1; i < ka.length; i++) if (ka[i] !== kb[i]) return (ka[i] as number) - (kb[i] as number);
  return 0;
}

export function prepararSubmissao(linha: LinhaBase, categoria: Categoria): Submissao {
  const { classe, statusFinal } = classificarStatus(linha.status_analise);
  return {
    ...linha,
    categoria,
    atNorm: numAtNormalizado(linha.num_at),
    classe,
    statusFinal,
    dataEfetiva: limpar(linha.data_analise) || null,
    duplicadaDe: null,
  };
}

function assinatura(s: Submissao): string {
  return JSON.stringify([
    s.categoria, limpar(s.codigo).toUpperCase(), semAcento(s.disciplina), s.atNorm ?? limpar(s.num_at),
    s.revisao, s.revisao_at, s.data_solicitacao, s.data_analise, (s.status_analise ?? "").trim().toUpperCase(),
    s.num_documentos, semAcento(s.obra),
  ]);
}

/** Consolida as linhas de uma categoria em ATs. */
export function consolidarAts(linhas: LinhaBase[], categoria: Categoria): AtConsolidada[] {
  const todas = linhas.map((l) => prepararSubmissao(l, categoria));

  // 1) cópias idênticas — a primeira (menor id) fica; as demais viram "duplicadas".
  const vistas = new Map<string, Submissao>();
  const duplicadasPorAssinatura = new Map<string, Submissao[]>();
  for (const s of [...todas].sort((a, b) => a.id - b.id)) {
    const a = assinatura(s);
    const original = vistas.get(a);
    if (original) {
      s.duplicadaDe = original.id;
      const lista = duplicadasPorAssinatura.get(a) ?? [];
      lista.push(s);
      duplicadasPorAssinatura.set(a, lista);
    } else {
      vistas.set(a, s);
    }
  }

  // 2) agrupa por chave composta
  const grupos = new Map<string, { unicas: Submissao[]; duplicadas: Submissao[]; semAt: boolean }>();
  for (const s of todas) {
    const base = `${categoria}|${limpar(s.codigo).toUpperCase()}|${semAcento(s.disciplina) ?? ""}`;
    const chave = s.atNorm ? `${base}|${s.atNorm}` : `${base}|SEM_AT|${s.duplicadaDe ?? s.id}`;
    const g = grupos.get(chave) ?? { unicas: [], duplicadas: [], semAt: !s.atNorm };
    if (s.duplicadaDe == null) g.unicas.push(s);
    else g.duplicadas.push(s);
    grupos.set(chave, g);
  }

  // AT (nº) usado em mais de um código/disciplina — contexto diferente, não fundir.
  const contextosPorAt = new Map<string, Set<string>>();
  for (const [chave, g] of grupos) {
    if (g.semAt) continue;
    const at = g.unicas[0]?.atNorm;
    if (!at) continue;
    const set = contextosPorAt.get(at) ?? new Set<string>();
    set.add(chave);
    contextosPorAt.set(at, set);
  }

  const resultado: AtConsolidada[] = [];
  for (const [chave, g] of grupos) {
    if (g.unicas.length === 0) continue; // grupo só com duplicadas não ocorre (a original está sempre em unicas)
    const subs = [...g.unicas].sort(compararSubmissoes);
    const conclusivas = subs.filter((s) => s.classe === "CONCLUSIVA");
    const flags: Inconsistencia[] = [];

    const ultimaConclusiva = conclusivas.length ? conclusivas[conclusivas.length - 1] : null;
    let statusAtual: StatusAt = "SEM RESULTADO";
    if (ultimaConclusiva) {
      statusAtual = ultimaConclusiva.statusFinal as StatusFinal;
      const dataMax = ultimaConclusiva.dataEfetiva ?? ultimaConclusiva.data_solicitacao ?? "";
      const empatadas = conclusivas.filter((s) => (s.dataEfetiva ?? s.data_solicitacao ?? "") === dataMax);
      const statusDistintos = new Set(empatadas.map((s) => s.statusFinal));
      if (statusDistintos.size > 1) {
        statusAtual = "A CONFERIR";
        flags.push({
          severidade: "ERRO", tipo: "STATUS_CONFLITANTE_MESMA_DATA",
          descricao: `Submissões em ${dataMax || "data não informada"} com status diferentes (${[...statusDistintos].join(" × ")}): não foi possível definir a última situação — conferir na planilha.`,
        });
      }
      const maiorRev = Math.max(...conclusivas.map((s) => s.revisao ?? -1));
      if ((ultimaConclusiva.revisao ?? -1) < maiorRev) {
        flags.push({
          severidade: "AVISO", tipo: "ORDEM_REVISAO_DIVERGE",
          descricao: `A submissão mais recente é a revisão ${ultimaConclusiva.revisao ?? "?"}, mas existe revisão ${maiorRev} com data anterior — conferir a ordem.`,
        });
      }
      if (!ultimaConclusiva.data_analise) {
        flags.push({ severidade: "AVISO", tipo: "SEM_DATA_ANALISE", descricao: "Última submissão conclusiva sem Data Análise; usada a Data de Solicitação na ordenação." });
      }
    } else {
      flags.push({
        severidade: "INFO", tipo: "SEM_RESULTADO",
        descricao: "Nenhuma submissão com resultado (liberada/não liberada); só pendentes, canceladas ou obsoletas.",
      });
    }

    const posUltima = ultimaConclusiva ? subs.filter((s) => compararSubmissoes(s, ultimaConclusiva) > 0) : [];
    const pendenteAposUltima = posUltima.some((s) => s.classe === "PENDENTE");
    if (pendenteAposUltima) {
      flags.push({ severidade: "INFO", tipo: "REENVIO_PENDENTE", descricao: "Há reenvio em análise/hold posterior à última submissão com resultado." });
    }

    if (subs.some((s) => s.classe === "INDEFINIDA")) {
      flags.push({
        severidade: "ERRO", tipo: "STATUS_INDEFINIDO",
        descricao: `Status não reconhecido: ${[...new Set(subs.filter((s) => s.classe === "INDEFINIDA").map((s) => s.status_analise ?? "(vazio)"))].join(", ")}.`,
      });
    }
    if (g.semAt) {
      flags.push({ severidade: "AVISO", tipo: "SEM_AT", descricao: `N° AT ausente ou inválido ("${subs[0].num_at ?? ""}"): análise tratada isoladamente, sem consolidação por AT.` });
    } else {
      const contextos = contextosPorAt.get(subs[0].atNorm as string);
      if (contextos && contextos.size > 1) {
        flags.push({ severidade: "AVISO", tipo: "AT_EM_VARIOS_CONTEXTOS", descricao: `O N° AT ${subs[0].atNorm} aparece em ${contextos.size} combinações de código/disciplina — mantidas separadas.` });
      }
    }
    if (g.duplicadas.length) {
      flags.push({ severidade: "INFO", tipo: "SUBMISSOES_DUPLICADAS", descricao: `${g.duplicadas.length} cópia(s) idêntica(s) de submissão ignorada(s) nos quantitativos.` });
    }

    const ultimaLinha = ultimaConclusiva ?? subs[subs.length - 1];
    const distintos = (campo: (s: Submissao) => string | null) => new Set(subs.map((s) => semAcento(campo(s)) ?? "").filter((v) => v !== ""));
    if (distintos((s) => s.obra).size > 1) flags.push({ severidade: "AVISO", tipo: "OBRAS_DISTINTAS", descricao: "Submissões da mesma AT com obras/projetos diferentes." });
    if (distintos((s) => s.empresa).size > 1) flags.push({ severidade: "AVISO", tipo: "EMPRESAS_DISTINTAS", descricao: "Submissões da mesma AT com empresas diferentes." });
    if (vazioTexto(ultimaLinha.codigo)) flags.push({ severidade: "ERRO", tipo: "CODIGO_AUSENTE", descricao: "Código não informado." });
    if (vazioTexto(ultimaLinha.empresa)) flags.push({ severidade: "ERRO", tipo: "EMPRESA_AUSENTE", descricao: "Empresa/cessionário não informado." });
    if (vazioTexto(ultimaLinha.disciplina)) flags.push({ severidade: "ERRO", tipo: "DISCIPLINA_AUSENTE", descricao: "Disciplina não informada." });
    if (!ultimaLinha.data_solicitacao) flags.push({ severidade: "AVISO", tipo: "SEM_DATA_SOLICITACAO", descricao: "Data de Solicitação não informada." });

    // dados de exibição: da última submissão com valor preenchido (mais recente primeiro)
    const maisRecente = <K extends keyof Submissao>(campo: K): string => {
      for (let i = subs.length - 1; i >= 0; i--) {
        const v = subs[i][campo];
        if (typeof v === "string" && v.trim() !== "") return v.trim();
      }
      return "";
    };

    resultado.push({
      chave,
      categoria,
      codigo: limpar(ultimaLinha.codigo),
      empresa: maisRecente("empresa"),
      obra: maisRecente("obra"),
      projeto: maisRecente("projeto"),
      tipo: maisRecente("tipo"),
      disciplina: maisRecente("disciplina"),
      // exibe o N° AT como está na planilha (ex.: 0163/26); a chave usa a forma normalizada
      numAt: g.semAt ? null : (maisRecente("num_at") || (subs[0].atNorm as string)),
      submissoes: subs,
      duplicadas: g.duplicadas,
      ultima: ultimaConclusiva,
      statusAtual,
      dataUltima: ultimaConclusiva ? (ultimaConclusiva.dataEfetiva ?? ultimaConclusiva.data_solicitacao) : null,
      pendenteAposUltima,
      flags,
    });
  }

  return resultado.sort((a, b) =>
    a.codigo.localeCompare(b.codigo) || a.disciplina.localeCompare(b.disciplina) || (a.numAt ?? "~").localeCompare(b.numAt ?? "~"));
}

// ---------------------------------------------------------------- filtros

export type FiltrosRelatorio = {
  /** Códigos de prestador (P071…) — vazio/ausente = todos. */
  codigos?: string[];
  de?: string | null;
  ate?: string | null;
  empresa?: string | null;
  obra?: string | null;
  disciplina?: string | null;
  situacao?: StatusAt | null;
  /** Tipo (cessionários: Loja/Quiosque/Externo…). */
  tipo?: string | null;
};

const contem = (valor: string, termo: string | null | undefined) =>
  !termo || (semAcento(valor) ?? "").includes(semAcento(termo) ?? "");

export function linhasPermitidas(linhas: LinhaBase[], filtros: FiltrosRelatorio): LinhaBase[] {
  const codigos = (filtros.codigos ?? []).map((c) => c.trim().toUpperCase()).filter(Boolean);
  if (!codigos.length) return linhas;
  const set = new Set(codigos);
  return linhas.filter((l) => set.has(limpar(l.codigo).toUpperCase()));
}

export function filtrarAts(ats: AtConsolidada[], filtros: FiltrosRelatorio): AtConsolidada[] {
  return ats.filter((at) => {
    if (filtros.situacao && at.statusAtual !== filtros.situacao) return false;
    if (!contem(at.empresa, filtros.empresa)) return false;
    if (!contem(at.obra, filtros.obra) && !contem(at.projeto, filtros.obra)) return false;
    if (filtros.disciplina && (semAcento(at.disciplina) ?? "") !== (semAcento(filtros.disciplina) ?? "")) return false;
    if (filtros.tipo && (semAcento(at.tipo) ?? "") !== (semAcento(filtros.tipo) ?? "")) return false;
    const data = at.dataUltima ?? at.submissoes[at.submissoes.length - 1]?.data_solicitacao ?? null;
    if (filtros.de && (!data || data < filtros.de)) return false;
    if (filtros.ate && (!data || data > filtros.ate)) return false;
    return true;
  });
}

// ---------------------------------------------------------------- resumos

export type Contagem = {
  total: number;
  liberada: number;
  restricao: number;
  naoLiberada: number;
  aConferir: number;
  semResultado: number;
    /** liberada + liberada c/ restrição + não liberada — base de todos os percentuais. */
  comResultado: number;
  /** (liberadas + c/ restrição) ÷ ATs com resultado. */
  pctLiberacao: number;
};

export function contar(ats: AtConsolidada[]): Contagem {
  const c = { total: ats.length, liberada: 0, restricao: 0, naoLiberada: 0, aConferir: 0, semResultado: 0, comResultado: 0, pctLiberacao: 0 };
  for (const at of ats) {
    if (at.statusAtual === "LIBERADA") c.liberada++;
    else if (at.statusAtual === "LIBERADA COM RESTRIÇÃO") c.restricao++;
    else if (at.statusAtual === "NÃO LIBERADA") c.naoLiberada++;
    else if (at.statusAtual === "A CONFERIR") c.aConferir++;
    else c.semResultado++;
  }
  c.comResultado = c.liberada + c.restricao + c.naoLiberada;
  c.pctLiberacao = c.comResultado ? Math.round(((c.liberada + c.restricao) / c.comResultado) * 1000) / 10 : 0;
  return c;
}

export const pct = (parte: number, total: number): number => (total ? Math.round((parte / total) * 1000) / 10 : 0);

export type GrupoResumo = { chave: string; rotulo: string; contagem: Contagem; porDisciplina: Record<string, Contagem> };

export function agruparPor(
  ats: AtConsolidada[], chaveDe: (at: AtConsolidada) => string, rotuloDe: (at: AtConsolidada) => string = chaveDe,
): GrupoResumo[] {
  const mapa = new Map<string, AtConsolidada[]>();
  const rotulos = new Map<string, string>();
  for (const at of ats) {
    const k = chaveDe(at);
    (mapa.get(k) ?? mapa.set(k, []).get(k)!).push(at);
    if (!rotulos.has(k)) rotulos.set(k, rotuloDe(at));
  }
  return [...mapa.entries()]
    .map(([chave, lista]) => {
      const porDisc = new Map<string, AtConsolidada[]>();
      for (const at of lista) {
        const d = at.disciplina || "(sem disciplina)";
        (porDisc.get(d) ?? porDisc.set(d, []).get(d)!).push(at);
      }
      const porDisciplina: Record<string, Contagem> = {};
      for (const [d, l] of [...porDisc.entries()].sort((a, b) => a[0].localeCompare(b[0]))) porDisciplina[d] = contar(l);
      return { chave, rotulo: rotulos.get(chave) ?? chave, contagem: contar(lista), porDisciplina };
    })
    .sort((a, b) => b.contagem.total - a.contagem.total || a.rotulo.localeCompare(b.rotulo));
}

/** Agrupa disciplinas ignorando acento/caixa (ELÉTRICA = ELETRICA), exibindo a grafia mais comum. */
export function agruparDisciplinas(ats: AtConsolidada[]): GrupoResumo[] {
  const grafias = new Map<string, Map<string, number>>();
  for (const at of ats) {
    const k = semAcento(at.disciplina) ?? "";
    const g = grafias.get(k) ?? new Map<string, number>();
    g.set(at.disciplina, (g.get(at.disciplina) ?? 0) + 1);
    grafias.set(k, g);
  }
  const rotuloDe = (at: AtConsolidada) =>
    [...(grafias.get(semAcento(at.disciplina) ?? "") ?? new Map([[at.disciplina, 1]])).entries()].sort((a, b) => b[1] - a[1])[0][0] || "(sem disciplina)";
  return agruparPor(ats, (at) => semAcento(at.disciplina) ?? "", rotuloDe);
}

export type ResumoGeral = {
  entidades: number;
  empresas: number;
  obras: number;
  projetos: number;
  contagem: Contagem;
};

export function resumoGeral(ats: AtConsolidada[]): ResumoGeral {
  const conj = (f: (a: AtConsolidada) => string) => new Set(ats.map(f).map((v) => semAcento(v) ?? "").filter((v) => v !== "")).size;
  return {
    entidades: conj((a) => a.codigo),
    empresas: conj((a) => a.empresa),
    obras: conj((a) => a.obra),
    projetos: conj((a) => a.projeto),
    contagem: contar(ats),
  };
}

export type RelatorioCategoria = {
  categoria: Categoria;
  /** Todas as ATs (com e sem número) após filtros, em ordem. */
  ats: AtConsolidada[];
  comAt: AtConsolidada[];
  semAt: AtConsolidada[];
  resumo: ResumoGeral;
  resumoSemAt: Contagem;
  porEntidade: GrupoResumo[];
  porEmpresa: GrupoResumo[];
  porDisciplina: GrupoResumo[];
  porTipo: GrupoResumo[];
  naoLiberadas: AtConsolidada[];
  inconsistencias: { at: AtConsolidada; flag: Inconsistencia }[];
  totalLinhasLidas: number;
  totalSubmissoesUnicas: number;
  totalDuplicadasIgnoradas: number;
};

export function montarRelatorioCategoria(linhas: LinhaBase[], categoria: Categoria, filtros: FiltrosRelatorio): RelatorioCategoria {
  const permitidas = linhasPermitidas(linhas, filtros);
  const todas = consolidarAts(permitidas, categoria);
  const ats = filtrarAts(todas, filtros);
  const comAt = ats.filter((a) => a.numAt !== null);
  const semAt = ats.filter((a) => a.numAt === null);
  const inconsistencias = ats.flatMap((at) => at.flags.filter((f) => f.severidade !== "INFO" || f.tipo === "REENVIO_PENDENTE").map((flag) => ({ at, flag })));
  return {
    categoria,
    ats, comAt, semAt,
    resumo: resumoGeral(comAt),
    resumoSemAt: contar(semAt),
    porEntidade: agruparPor(comAt, (a) => a.codigo, (a) => `${a.codigo} — ${a.empresa}`),
    porEmpresa: agruparPor(comAt, (a) => semAcento(a.empresa) ?? "", (a) => a.empresa || "(sem empresa)"),
    porDisciplina: agruparDisciplinas(comAt),
    porTipo: agruparPor(comAt, (a) => semAcento(a.tipo) ?? "", (a) => a.tipo || "(não informado)"),
    naoLiberadas: ats.filter((a) => a.statusAtual === "NÃO LIBERADA" || a.statusAtual === "A CONFERIR"),
    inconsistencias,
    totalLinhasLidas: permitidas.length,
    totalSubmissoesUnicas: ats.reduce((s, a) => s + a.submissoes.length, 0),
    totalDuplicadasIgnoradas: ats.reduce((s, a) => s + a.duplicadas.length, 0),
  };
}

export const LISTA_PADRAO_PRESTADORES = [
  "P071", "P195", "P205", "P209", "P214", "P217", "P221", "P237", "P238", "P240", "P245", "P247", "P249", "P254",
  "P255", "P256", "P257", "P259", "P260", "P265", "P267", "P268", "P269",
];

export const COR_STATUS: Record<StatusAt, string> = {
  "LIBERADA": "16A34A",
  "LIBERADA COM RESTRIÇÃO": "EAB308",
  "NÃO LIBERADA": "DC2626",
  "A CONFERIR": "64748B",
  "SEM RESULTADO": "CBD5E1",
};

export const NOTA_PERCENTUAIS =
  "Percentuais calculados sobre as ATs com resultado (liberada + liberada c/ restrição + não liberada), por isso as três somam 100%. " +
  "ATs a conferir e sem resultado são mostradas à parte, em quantidade, e não entram nessa base. \"% liberadas\" = liberadas + liberadas c/ restrição.";

/** Percentual de `parte` sobre as ATs com resultado do grupo. */
export const pctResultado = (parte: number, c: Contagem): number => pct(parte, c.comResultado);
