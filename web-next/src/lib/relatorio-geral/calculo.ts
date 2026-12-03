import { LINHA_CABECALHO, semAcento } from "@/lib/planilha-analise-calculo";
import { normalizarAts, type RegraNormalizacao } from "@/lib/relatorio-geral/normalizar-at";

/** Núcleo (puro, sem acesso a banco) do Relatório Geral: transforma as
 * linhas de PROJ_PREST/PROJ_CESS (cada linha = uma submissão) em ATs
 * consolidadas, com a última situação válida de cada AT.
 *
 * Regras (ver também normalizar-at.ts):
 *  1. AT = categoria + código + N° AT normalizado. A DISCIPLINA NÃO entra na
 *     chave: a mesma AT pode mudar de disciplina entre revisões e continua
 *     sendo uma AT. A disciplina exibida é a da última submissão válida.
 *  2. Submissão válida = LIBERADO, LIBERADO C/ REST. ou NÃO LIBERADO.
 *     CANCELADO e OBSOLETO não definem status; EM ANÁLISE vai para lista à parte.
 *  3. Status atual = última submissão válida, ordenada por: Data de
 *     Solicitação, Data de Análise, REV. AT e ordem da linha.
 *  4. Análises sem N° AT válido nunca são fundidas nem somadas às ATs: ficam
 *     numa seção própria, agrupadas por Código + Disciplina + Obra.
 *  5. Submissões antigas superadas nunca viram pendência. */

export type Categoria = "PRESTADOR" | "CESSIONARIO";
export type StatusFinal = "LIBERADA" | "LIBERADA COM RESTRIÇÃO" | "NÃO LIBERADA";
/** "A CONFERIR" fica reservado a status não reconhecidos — empates se resolvem pela regra 3. */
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
  /** Linha real na aba da planilha (quando a origem a conhece). No banco só existe o Item
   * (= linha − cabeçalho), então a linha é derivada: Item + LINHA_CABECALHO. */
  linha_planilha?: number | null;
  /** N° AT e REV. AT estavam invertidos na planilha e foram trocados na leitura. */
  at_invertido?: boolean;
};

/** Linha real do Excel (cabeçalho na 5, dados a partir da 6) — nunca o Item cru. */
export function linhaReal(l: Pick<LinhaBase, "linha_planilha" | "item">): number | null {
  if (l.linha_planilha != null) return l.linha_planilha;
  return l.item != null ? l.item + LINHA_CABECALHO : null;
}

export type Submissao = LinhaBase & {
  categoria: Categoria;
  atNorm: string | null;
  classe: ClasseSubmissao;
  statusFinal: StatusFinal | null;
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
  /** Disciplina da última submissão válida (ou da mais recente, se não houver válida). */
  disciplina: string;
  /** N° AT como na planilha (ex.: 0163/26). */
  numAt: string;
  /** Submissões únicas em ordem cronológica (regra 3). */
  submissoes: Submissao[];
  duplicadas: Submissao[];
  ultima: Submissao | null;
  statusAtual: StatusAt;
  /** Datas da última submissão válida. */
  dataSolicitacaoUltima: string | null;
  dataAnaliseUltima: string | null;
  /** Data usada nos filtros de período. */
  dataUltima: string | null;
  pendenteAposUltima: boolean;
  flags: Inconsistencia[];
};

export type GrupoSemAt = {
  chave: string;
  categoria: Categoria;
  codigo: string;
  empresa: string;
  disciplina: string;
  obra: string;
  submissoes: Submissao[];
  ultima: Submissao | null;
  statusAtual: StatusAt;
  dataSolicitacaoUltima: string | null;
  dataAnaliseUltima: string | null;
  /** ART/RRT normalmente não tem N° AT — não é pendência nem alerta. */
  art: boolean;
  /** Há AT numerada posterior do mesmo código + disciplina (nunca para ART/RRT). */
  possivelmenteSuperada: boolean;
  superadaPor: string | null;
  motivos: string[];
};

export type Normalizacao = {
  linhaId: number;
  /** Linha real do Excel. */
  linhaPlanilha: number | null;
  /** Valor da coluna Item. */
  item: number | null;
  observacao: string | null;
  codigo: string;
  disciplina: string;
  valorOriginal: string;
  atNorm: string | null;
  regra: RegraNormalizacao;
  motivo: string | null;
};

export type Alerta = { tipo: string; codigo: string; empresa: string; disciplina: string; at: string; descricao: string };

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

const limpar = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim();
const CODIGO_VALIDO = /^[A-Z]\d{2,4}$/;
const norm = (v: string | null | undefined) => semAcento(limpar(v)) ?? "";

/** Ordem da regra 3: Data de Solicitação, Data de Análise, REV. AT, ordem da linha. */
export function compararSubmissoes(a: Submissao, b: Submissao): number {
  const ka: (string | number)[] = [a.data_solicitacao ?? "", a.data_analise ?? "", a.revisao_at ?? -1, a.item ?? 0, a.id];
  const kb: (string | number)[] = [b.data_solicitacao ?? "", b.data_analise ?? "", b.revisao_at ?? -1, b.item ?? 0, b.id];
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] === kb[i]) continue;
    return ka[i] < kb[i] ? -1 : 1;
  }
  return 0;
}

function assinatura(s: Submissao): string {
  return JSON.stringify([
    s.categoria, limpar(s.codigo).toUpperCase(), norm(s.disciplina), s.atNorm ?? limpar(s.num_at),
    s.revisao, s.revisao_at, s.data_solicitacao, s.data_analise, limpar(s.status_analise).toUpperCase(),
    s.num_documentos, norm(s.obra), s.item,
  ]);
}

export type ResultadoConsolidacao = {
  ats: AtConsolidada[];
  /** ATs sem nenhuma submissão válida (só em análise/hold, canceladas ou obsoletas) — fora das contagens. */
  atsSemSubmissaoValida: AtConsolidada[];
  semAt: GrupoSemAt[];
  normalizacoes: Normalizacao[];
  alertas: Alerta[];
  /** Linhas por código para a conferência "total = válidas + canceladas/obsoletas + em análise". */
  linhasPorCodigo: Record<string, { total: number; validas: number; descartadas: number; emAnalise: number; outras: number }>;
};

/** Consolida as linhas de uma categoria em ATs numeradas + análises sem AT. */
export function consolidar(linhas: LinhaBase[], categoria: Categoria): ResultadoConsolidacao {
  const alertas: Alerta[] = [];
  const linhasPorCodigo: ResultadoConsolidacao["linhasPorCodigo"] = {};

  // Só valem linhas com Código real (nunca se infere ou gera código).
  const validas: LinhaBase[] = [];
  for (const l of linhas) {
    const cod = limpar(l.codigo).toUpperCase();
    if (!cod) {
      alertas.push({ tipo: "SEM_CODIGO", codigo: "—", empresa: limpar(l.empresa), disciplina: limpar(l.disciplina), at: limpar(l.num_at), descricao: `Linha ${linhaReal(l) ?? l.id} sem Código — ignorada no relatório.` });
      continue;
    }
    if (!CODIGO_VALIDO.test(cod)) {
      alertas.push({ tipo: "CODIGO_INVALIDO", codigo: cod, empresa: limpar(l.empresa), disciplina: limpar(l.disciplina), at: limpar(l.num_at), descricao: `Código "${cod}" fora do padrão — ignorado no relatório.` });
      continue;
    }
    validas.push({ ...l, codigo: cod });
  }

  const todas = validas.map((l): Submissao => {
    const { classe, statusFinal } = classificarStatus(l.status_analise);
    return { ...l, categoria, atNorm: null, classe, statusFinal, duplicadaDe: null };
  });

  // normalização do N° AT (só no código)
  const resultadoNorm = normalizarAts(todas.map((s) => ({ id: s.id, codigo: s.codigo as string, disciplina: s.disciplina, num_at: s.num_at })));
  const normalizacoes: Normalizacao[] = [];
  const pendentesDeAlerta = new Map<string, { tipo: string; s: Submissao; original: string; motivo: string; linhas: number[] }>();
  for (const s of todas) {
    const r = resultadoNorm.get(s.id)!;
    s.atNorm = r.atNorm;
    if (r.regra === "padrao") continue;
    const original = limpar(s.num_at);
    if (r.regra === "sem_codigo" && (original === "" || /^[*\-–—.\s0]+$/.test(original))) continue; // vazio comum: sem log
    const linha = linhaReal(s);
    // "Códigos normalizados" só lista quando o valor usado é DIFERENTE do original
    if (r.atNorm && r.atNorm !== original) {
      normalizacoes.push({
        linhaId: s.id, linhaPlanilha: linha, item: s.item, codigo: s.codigo as string, disciplina: limpar(s.disciplina),
        valorOriginal: original, atNorm: r.atNorm, regra: r.regra, observacao: s.at_invertido ? "N° AT e REV. AT invertidos na planilha" : null, motivo: r.motivo,
      });
    }
    // sem alteração (ano atípico) ou sem vínculo: um alerta por código + valor, citando as linhas
    const tipo = r.regra === "ano_fora_do_padrao" ? "AT_ANO_ATIPICO" : r.regra === "sem_vinculo" || r.regra === "sem_codigo" ? "AT_SEM_VINCULO" : null;
    if (tipo) {
      const k = `${tipo}|${s.codigo}|${original}`;
      const g = pendentesDeAlerta.get(k) ?? { tipo, s, original, motivo: tipo === "AT_ANO_ATIPICO" ? "sufixo de ano fora do padrão (25/26) — confirmar" : `sem vínculo seguro com uma AT existente — tratada como análise sem N° AT`, linhas: [] };
      if (linha != null) g.linhas.push(linha);
      pendentesDeAlerta.set(k, g);
    }
  }
  for (const g of pendentesDeAlerta.values()) {
    const ls = [...new Set(g.linhas)].sort((x, y) => x - y);
    const lista = ls.length > 1 ? `${ls.slice(0, -1).join(", ")} e ${ls[ls.length - 1]}` : String(ls[0] ?? "?");
    alertas.push({ tipo: g.tipo, codigo: g.s.codigo as string, empresa: limpar(g.s.empresa), disciplina: limpar(g.s.disciplina), at: g.original,
      descricao: `${g.s.codigo} "${g.original}": ${g.motivo} (linha${ls.length > 1 ? "s" : ""} ${lista}).` });
  }

  for (const s of todas) {
    if (s.classe === "INDEFINIDA") {
      alertas.push({ tipo: "STATUS_INVALIDO", codigo: s.codigo as string, empresa: limpar(s.empresa), disciplina: limpar(s.disciplina), at: limpar(s.num_at),
        descricao: `Status Análise "${limpar(s.status_analise)}" (linha ${linhaReal(s) ?? s.id}) não é um status válido — ignorado no cálculo; corrigir na planilha.` });
    }
  }

  // contagem de linhas por código (conferência)
  for (const s of todas) {
    const c = (linhasPorCodigo[s.codigo as string] ??= { total: 0, validas: 0, descartadas: 0, emAnalise: 0, outras: 0 });
    c.total++;
    if (s.classe === "CONCLUSIVA") c.validas++;
    else if (s.classe === "DESCONSIDERADA") c.descartadas++;
    else if (s.classe === "PENDENTE") c.emAnalise++;
    else c.outras++;
  }

  // cópias idênticas
  const vistas = new Map<string, Submissao>();
  for (const s of [...todas].sort((a, b) => a.id - b.id)) {
    const a = assinatura(s);
    const original = vistas.get(a);
    if (original) s.duplicadaDe = original.id;
    else vistas.set(a, s);
  }

  // ---- ATs numeradas: chave = categoria + código + N° AT (sem disciplina)
  const grupos = new Map<string, Submissao[]>();
  const semAtSubs: Submissao[] = [];
  for (const s of todas) {
    if (s.atNorm) {
      const chave = `${categoria}|${s.codigo}|${s.atNorm}`;
      (grupos.get(chave) ?? grupos.set(chave, []).get(chave)!).push(s);
    } else {
      semAtSubs.push(s);
    }
  }

  const ats: AtConsolidada[] = [];
  for (const [chave, subsTodas] of grupos) {
    const subs = subsTodas.filter((s) => s.duplicadaDe == null).sort(compararSubmissoes);
    const duplicadas = subsTodas.filter((s) => s.duplicadaDe != null);
    const validasAt = subs.filter((s) => s.classe === "CONCLUSIVA");
    const ultima = validasAt.length ? validasAt[validasAt.length - 1] : null;
    const flags: Inconsistencia[] = [];
    const referencia = ultima ?? subs[subs.length - 1];

    let statusAtual: StatusAt = ultima ? (ultima.statusFinal as StatusFinal) : "SEM RESULTADO";
    if (ultima) {
      // empate nas 3 primeiras chaves com status diferentes → resolvido pela ordem da linha (regra 3), mas avisado
      const empatadas = validasAt.filter((s) => compararSubmissoes({ ...s, item: 0, id: 0 }, { ...ultima, item: 0, id: 0 }) === 0);
      if (new Set(empatadas.map((s) => s.statusFinal)).size > 1) {
        flags.push({ severidade: "AVISO", tipo: "EMPATE_RESOLVIDO_PELA_LINHA", descricao: "Submissões com mesma solicitação, análise e REV. AT e status diferentes; considerada a última linha da planilha." });
      }
    } else {
      flags.push({ severidade: "INFO", tipo: "SEM_RESULTADO", descricao: "Nenhuma submissão com resultado (liberada/não liberada); só pendentes, canceladas ou obsoletas." });
    }
    const posUltima = ultima ? subs.filter((s) => compararSubmissoes(s, ultima) > 0) : [];
    const pendenteAposUltima = posUltima.some((s) => s.classe === "PENDENTE");
    if (pendenteAposUltima) flags.push({ severidade: "INFO", tipo: "REENVIO_PENDENTE", descricao: "Há reenvio em análise/hold posterior à última submissão válida." });
    if (subs.some((s) => s.classe === "INDEFINIDA")) {
      statusAtual = ultima ? statusAtual : "A CONFERIR";
      flags.push({
        severidade: "ERRO", tipo: "STATUS_INDEFINIDO",
        descricao: `Status não reconhecido: ${[...new Set(subs.filter((s) => s.classe === "INDEFINIDA").map((s) => s.status_analise ?? "(vazio)"))].join(", ")}.`,
      });
    }
    if (duplicadas.length) flags.push({ severidade: "INFO", tipo: "SUBMISSOES_DUPLICADAS", descricao: `${duplicadas.length} cópia(s) idêntica(s) de submissão ignorada(s) nos quantitativos.` });
    if (new Set(subs.map((s) => norm(s.empresa)).filter(Boolean)).size > 1) flags.push({ severidade: "AVISO", tipo: "EMPRESAS_DISTINTAS", descricao: "Submissões da mesma AT com empresas diferentes." });
    if (new Set(subs.map((s) => norm(s.obra)).filter(Boolean)).size > 1) flags.push({ severidade: "INFO", tipo: "OBRAS_DISTINTAS", descricao: "Submissões da mesma AT com obras diferentes; considerada a da última submissão válida." });
    if (new Set(subs.map((s) => norm(s.disciplina)).filter(Boolean)).size > 1) flags.push({ severidade: "INFO", tipo: "DISCIPLINA_MUDOU", descricao: "A disciplina mudou entre revisões; exibida a da última submissão válida." });
    if (!limpar(referencia.empresa)) flags.push({ severidade: "ERRO", tipo: "EMPRESA_AUSENTE", descricao: "Empresa/cessionário não informado." });
    if (!limpar(referencia.disciplina)) flags.push({ severidade: "ERRO", tipo: "DISCIPLINA_AUSENTE", descricao: "Disciplina não informada." });
    if (!referencia.data_solicitacao) flags.push({ severidade: "AVISO", tipo: "SEM_DATA_SOLICITACAO", descricao: "Data de Solicitação não informada." });
    if (ultima && !ultima.data_analise) flags.push({ severidade: "AVISO", tipo: "SEM_DATA_ANALISE", descricao: "Última submissão válida sem Data de Análise." });

    const original = limpar(referencia.num_at);
    ats.push({
      chave, categoria,
      codigo: referencia.codigo as string,
      empresa: limpar(referencia.empresa),
      obra: limpar(referencia.obra),
      projeto: limpar(referencia.projeto),
      tipo: limpar(referencia.tipo),
      disciplina: limpar(referencia.disciplina),
      numAt: referencia.atNorm === original ? original : (referencia.atNorm as string),
      submissoes: subs, duplicadas, ultima, statusAtual,
      dataSolicitacaoUltima: ultima?.data_solicitacao ?? null,
      dataAnaliseUltima: ultima?.data_analise ?? null,
      dataUltima: ultima ? (ultima.data_analise ?? ultima.data_solicitacao) : null,
      pendenteAposUltima, flags,
    });
  }
  ats.sort((a, b) => a.codigo.localeCompare(b.codigo) || a.numAt.localeCompare(b.numAt));

  // ---- análises sem N° AT: agrupadas por Código + Disciplina + Obra
  const gruposSem = new Map<string, Submissao[]>();
  for (const s of semAtSubs) {
    const chave = `${categoria}|${s.codigo}|${norm(s.disciplina)}|${norm(s.obra)}`;
    (gruposSem.get(chave) ?? gruposSem.set(chave, []).get(chave)!).push(s);
  }
  const semAt: GrupoSemAt[] = [];
  for (const [chave, subsTodas] of gruposSem) {
    const subs = subsTodas.filter((s) => s.duplicadaDe == null).sort(compararSubmissoes);
    const validasG = subs.filter((s) => s.classe === "CONCLUSIVA");
    const ultima = validasG.length ? validasG[validasG.length - 1] : null;
    const ref = ultima ?? subs[subs.length - 1];
    const dataRef = ref.data_solicitacao ?? "";
    const art = /^ART/.test(norm(ref.disciplina));
    // só linhas canceladas/obsoletas: foram descartadas — possivelmente superadas por definição
    const descartada = !ultima && !art && subs.length > 0 && subs.every((x) => x.classe === "DESCONSIDERADA");
    const posterior = art ? [] : ats.filter((a) => a.codigo === ref.codigo && norm(a.disciplina) === norm(ref.disciplina)
      && (a.submissoes[a.submissoes.length - 1]?.data_solicitacao ?? "") > dataRef);
    const motivos: string[] = [];
    const rawAt = limpar(ref.num_at);
    if (descartada) motivos.push("só linhas canceladas/obsoletas");
    motivos.push(art ? "ART/RRT: normalmente não tem N° AT" : rawAt === "" || /^[*\-–—.\s0]+$/.test(rawAt) ? "sem N° AT na planilha" : `N° AT "${rawAt}" sem vínculo seguro`);
    semAt.push({
      chave, categoria,
      codigo: ref.codigo as string, empresa: limpar(ref.empresa), disciplina: limpar(ref.disciplina), obra: limpar(ref.obra),
      submissoes: subs, ultima,
      statusAtual: ultima ? (ultima.statusFinal as StatusFinal) : "SEM RESULTADO",
      dataSolicitacaoUltima: ref.data_solicitacao, dataAnaliseUltima: ref.data_analise,
      art,
      possivelmenteSuperada: posterior.length > 0 || descartada,
      superadaPor: posterior.length ? posterior[posterior.length - 1].numAt : null,
      motivos,
    });
  }
  semAt.sort((a, b) => Number(a.art) - Number(b.art) || a.codigo.localeCompare(b.codigo) || a.disciplina.localeCompare(b.disciplina) || a.obra.localeCompare(b.obra));

  const atsSemSubmissaoValida = ats.filter((a) => a.ultima === null && !a.flags.some((f) => f.tipo === "STATUS_INDEFINIDO"));
  const atsComResultado = ats.filter((a) => !atsSemSubmissaoValida.includes(a));
  return { ats: atsComResultado, atsSemSubmissaoValida, semAt, normalizacoes, alertas, linhasPorCodigo };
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

export function codigosSolicitados(filtros: FiltrosRelatorio): string[] {
  return [...new Set((filtros.codigos ?? []).map((c) => c.trim().toUpperCase()).filter(Boolean))];
}

export function linhasPermitidas(linhas: LinhaBase[], filtros: FiltrosRelatorio): LinhaBase[] {
  const codigos = codigosSolicitados(filtros);
  if (!codigos.length) return linhas;
  const set = new Set(codigos);
  return linhas.filter((l) => set.has(limpar(l.codigo).toUpperCase()));
}

export function filtrarAts(ats: AtConsolidada[], filtros: FiltrosRelatorio): AtConsolidada[] {
  return ats.filter((at) => {
    if (filtros.situacao && at.statusAtual !== filtros.situacao) return false;
    if (!contem(at.empresa, filtros.empresa)) return false;
    if (!contem(at.obra, filtros.obra) && !contem(at.projeto, filtros.obra)) return false;
    if (filtros.disciplina && !at.submissoes.some((s) => norm(s.disciplina) === norm(filtros.disciplina))) return false;
    if (filtros.tipo && norm(at.tipo) !== norm(filtros.tipo)) return false;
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

type ComStatus = { statusAtual: StatusAt };

export function contar(ats: ComStatus[]): Contagem {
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

export type GrupoResumo = {
  chave: string; rotulo: string; contagem: Contagem; porDisciplina: Record<string, Contagem>;
  /** Ex.: "somente análises sem N° AT" (código solicitado sem AT numerada). */
  nota?: string;
};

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
    const k = norm(at.disciplina);
    const g = grafias.get(k) ?? new Map<string, number>();
    g.set(at.disciplina, (g.get(at.disciplina) ?? 0) + 1);
    grafias.set(k, g);
  }
  const rotuloDe = (at: AtConsolidada) =>
    [...(grafias.get(norm(at.disciplina)) ?? new Map([[at.disciplina, 1]])).entries()].sort((a, b) => b[1] - a[1])[0][0] || "(sem disciplina)";
  return agruparPor(ats, (at) => norm(at.disciplina), rotuloDe);
}

export type ResumoGeral = {
  /** Códigos com pelo menos uma AT numerada. */
  entidades: number;
  /** Códigos solicitados (filtro); igual a `entidades` se não houve filtro. */
  entidadesSolicitadas: number;
  empresas: number;
  /** null = a base não traz esse dado ("n/a"). */
  obras: number | null;
  projetos: number | null;
  contagem: Contagem;
};

export function resumoGeral(ats: AtConsolidada[], solicitados: string[] = []): ResumoGeral {
  const conj = (f: (a: AtConsolidada) => string) => new Set(ats.map(f).map((v) => norm(v)).filter((v) => v !== "")).size;
  const obras = conj((a) => a.obra);
  const projetos = conj((a) => a.projeto);
  const entidades = new Set(ats.map((a) => a.codigo)).size;
  return {
    entidades,
    entidadesSolicitadas: solicitados.length || entidades,
    empresas: conj((a) => a.empresa),
    obras: obras || null,
    projetos: projetos || null,
    contagem: contar(ats),
  };
}

export type RelatorioCategoria = {
  categoria: Categoria;
  /** ATs numeradas (já filtradas), uma por Código + N° AT. */
  ats: AtConsolidada[];
  /** Análises sem N° AT — seção própria, fora de ATs e dos totais. */
  semAt: GrupoSemAt[];
  resumo: ResumoGeral;
  resumoSemAt: Contagem;
  porEntidade: GrupoResumo[];
  porEmpresa: GrupoResumo[];
  porDisciplina: GrupoResumo[];
  porTipo: GrupoResumo[];
  naoLiberadas: AtConsolidada[];
  /** ATs só com submissões em análise/hold (lista à parte, fora das contagens). */
  emAnalise: AtConsolidada[];
  /** ATs sem nenhuma submissão válida, incluindo as só canceladas/obsoletas. */
  atsSemSubmissaoValida: AtConsolidada[];
  inconsistencias: { at: AtConsolidada; flag: Inconsistencia }[];
  normalizacoes: Normalizacao[];
  alertas: Alerta[];
  linhasPorCodigo: ResultadoConsolidacao["linhasPorCodigo"];
  codigosSolicitados: string[];
  totalLinhasLidas: number;
  totalSubmissoesUnicas: number;
  totalDuplicadasIgnoradas: number;
};

export function montarRelatorioCategoria(linhas: LinhaBase[], categoria: Categoria, filtros: FiltrosRelatorio): RelatorioCategoria {
  const permitidas = linhasPermitidas(linhas, filtros);
  const solicitados = categoria === "PRESTADOR" ? codigosSolicitados(filtros) : [];
  const consol = consolidar(permitidas, categoria);
  const ats = filtrarAts(consol.ats, filtros);
  const filtrosAtivos = !!(filtros.situacao || filtros.empresa || filtros.obra || filtros.disciplina || filtros.tipo || filtros.de || filtros.ate);
  const semAt = filtrosAtivos
    ? consol.semAt.filter((g) => (!filtros.empresa || norm(g.empresa).includes(norm(filtros.empresa))) && (!filtros.disciplina || norm(g.disciplina) === norm(filtros.disciplina))
      && (!filtros.situacao || g.statusAtual === filtros.situacao) && (!filtros.obra || norm(g.obra).includes(norm(filtros.obra))))
    : consol.semAt;

  const porEntidade = agruparPor(ats, (a) => a.codigo, (a) => `${a.codigo} — ${a.empresa}`);
  // todo código solicitado aparece no resumo, mesmo sem AT numerada
  for (const cod of solicitados) {
    if (porEntidade.some((g) => g.chave === cod)) continue;
    const linhasCod = permitidas.filter((l) => limpar(l.codigo).toUpperCase() === cod);
    const empresa = limpar(linhasCod.find((l) => limpar(l.empresa))?.empresa);
    porEntidade.push({
      chave: cod, rotulo: `${cod} — ${empresa || "(sem registros na base)"}`, contagem: contar([]), porDisciplina: {},
      nota: linhasCod.length ? "somente análises sem N° AT" : "sem registros na base para este código",
    });
  }

  // código com mais de um nome de empresa na base — explica "empresas > códigos"
  const nomesPorCodigo = new Map<string, Map<string, string>>();
  for (const a of ats) {
    const m = nomesPorCodigo.get(a.codigo) ?? new Map<string, string>();
    if (norm(a.empresa)) m.set(norm(a.empresa), a.empresa);
    nomesPorCodigo.set(a.codigo, m);
  }
  const alertasFinais = [...consol.alertas];
  for (const [cod, nomes] of nomesPorCodigo) {
    if (nomes.size > 1) alertasFinais.push({ tipo: "CODIGO_COM_VARIAS_EMPRESAS", codigo: cod, empresa: [...nomes.values()].join(" / "), disciplina: "", at: "", descricao: `O código ${cod} aparece com ${nomes.size} nomes diferentes na base (${[...nomes.values()].join("; ")}); cada nome conta como uma empresa.` });
  }

  const inconsistencias = ats.flatMap((at) => at.flags.filter((f) => f.severidade !== "INFO" || f.tipo === "REENVIO_PENDENTE").map((flag) => ({ at, flag })));
  const resumo = resumoGeral(ats, solicitados);
  return {
    categoria,
    ats, semAt,
    resumo,
    resumoSemAt: contar(semAt),
    porEntidade,
    porEmpresa: agruparPor(ats, (a) => norm(a.empresa), (a) => a.empresa || "(sem empresa)"),
    porDisciplina: agruparDisciplinas(ats),
    porTipo: agruparPor(ats, (a) => norm(a.tipo), (a) => a.tipo || "(não informado)"),
    naoLiberadas: ats.filter((a) => a.statusAtual === "NÃO LIBERADA"),
    emAnalise: consol.atsSemSubmissaoValida.filter((a) => a.submissoes.some((s) => s.classe === "PENDENTE")),
    atsSemSubmissaoValida: consol.atsSemSubmissaoValida,
    inconsistencias,
    normalizacoes: consol.normalizacoes,
    alertas: alertasFinais,
    linhasPorCodigo: consol.linhasPorCodigo,
    codigosSolicitados: solicitados,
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
