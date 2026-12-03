/** Importação incremental da planilha oficial "Controle GAT Projetos"
 * (abas PROJ_PREST/PROJ_CESS) para prestadores/cessionarios — porta exata
 * da lógica de correspondência/diff de gat/planilha_import.py. Mesmas
 * garantias do original: nunca apaga/duplica registros, um valor
 * vazio/nulo na planilha nunca sobrescreve um valor já preenchido no
 * banco, e um registro já arquivado nunca é modificado — só sinalizado.
 *
 * Escopo deste primeiro incremento (ver lib/planilha-analise.ts):
 * mantém a chave de correspondência (código+disciplina+revisão+N° AT, com
 * o mesmo fallback "ainda sem AT" e o mesmo cuidado de nunca descartar o
 * ano do N° AT) e o diff preenchimentos/conflitos fiel ao original.
 * `preferencias_conflito_planilha` (lembrar a escolha entre importações)
 * e a "sugestão de continuação" de `registros_nao_encontrados` ficam para
 * um próximo incremento — sem elas, o usuário só resolve o conflito/decide
 * o registro "preso" de novo a cada importação, em vez de uma vez só. */

import { STATUS_ANALISE_OPCOES } from "@/lib/administracao-calculo";
import { STATUS_ATIVO_ANALISE } from "@/lib/visao-gestor-calculo";

export type TabelaPlanilha = "prestadores" | "cessionarios";

/** Cabeçalho real das abas PROJ_PREST/PROJ_CESS na planilha oficial — a
 * mesma linha 5 (1-indexada) de gat/planilha_import.py::_LINHA_CABECALHO. */
export const LINHA_CABECALHO = 5;

export const MAPA_COLUNAS_PRESTADORES: Record<string, string> = {
  Item: "item", Código: "codigo", "Prestador de Serviço": "prestador",
  Disciplina: "disciplina", "Disciplina (SLA)": "disciplina_sla", "PEP'S": "peps",
  "Obra de Referência": "obra_referencia", Revisão: "revisao", "N° de Doc.": "num_documentos",
  "Data de Solicitação": "data_solicitacao", "Data Limite": "data_limite", "Data Análise": "data_analise",
  "Hold (Início)": "hold_inicio", "Hold (Fim)": "hold_fim", "N° AT": "num_at", "REV. AT": "revisao_at",
  Responsável: "responsavel", "Status Análise": "status_analise", Observações: "observacoes",
  "Natureza da Revisão": "natureza_revisao", "N° de erros encontrados": "num_erros", ETG: "etg",
};

export const MAPA_COLUNAS_CESSIONARIOS: Record<string, string> = {
  Item: "item", Código: "codigo", Cessionário: "cessionario",
  Disciplina: "disciplina", "Disciplina (SLA)": "disciplina_sla",
  Revisão: "revisao", "N° de Doc.": "num_documentos", "Data de Solicitação": "data_solicitacao",
  "SLA (Dias úteis)": "sla_dias", "Data Limite": "data_limite", "Data Análise": "data_analise",
  "Hold (início)": "hold_inicio", "Hold (fim)": "hold_fim", "N° AT": "num_at", "REV. AT": "revisao_at",
  Responsável: "responsavel", "Status Análise": "status_analise", Observações: "observacoes",
  Tipo: "tipo", "Natureza da Revisão": "natureza_revisao", "N° de erros encontrados": "num_erros", ETG: "etg",
};

export const CAMPOS_DATA = new Set(["data_solicitacao", "data_limite", "data_analise", "hold_inicio", "hold_fim"]);
export const CAMPOS_INTEIROS = new Set(["item", "revisao", "num_documentos", "revisao_at", "num_erros", "sla_dias"]);
export const CAMPOS_TEXTO_MAIUSCULO = new Set(["status_analise", "etg"]);

/** Colunas sem default no banco — uma linha nova sem esse dado é
 * inconsistência real da planilha, não algo para preencher com um valor
 * inventado. Mesma regra de _CAMPOS_OBRIGATORIOS_PARA_NOVO. */
export const CAMPOS_OBRIGATORIOS_PARA_NOVO = ["data_solicitacao"];

/** Só para completar um registro NOVO — nunca sobrescrevem um existente.
 * Mesma regra de _PADROES_SO_PARA_INSERCAO (reduzida às colunas deste
 * incremento). */
export const PADROES_SO_PARA_INSERCAO: Record<string, string | number> = {
  etg: "NÃO", revisao: 0, num_documentos: 0, status_analise: "EM ANÁLISE",
};

const CAMPOS_IGNORADOS_NA_COMPARACAO = new Set(["item"]);

const STATUS_ANALISE_VALIDOS = new Set(STATUS_ANALISE_OPCOES.map((s) => s.trim().toUpperCase()));

export function vazio(valor: unknown): boolean {
  if (valor === null || valor === undefined) return true;
  if (typeof valor === "string") return !valor.trim();
  if (typeof valor === "number") return Number.isNaN(valor);
  return false;
}

export function texto(valor: unknown, maiusculo = false): string | null {
  if (vazio(valor)) return null;
  const t = String(valor).trim();
  return maiusculo ? t.toUpperCase() : t;
}

/** Maiúsculas e sem acento — só para comparar (ELÉTRICA = ELETRICA).
 * O valor gravado no banco nunca é alterado. */
export function semAcento(valor: unknown): string | null {
  const t = texto(valor, true);
  return t === null ? null : t.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

export function inteiro(valor: unknown): number | null {
  if (vazio(valor)) return null;
  const n = Number(valor);
  return Number.isNaN(n) ? null : Math.trunc(n);
}

/** Converte célula do Excel (Date, serial numérico ou texto dd/mm/aaaa)
 * para "YYYY-MM-DD". Sempre via `Date.UTC` — nunca o construtor local
 * `new Date(ano, mes, dia)` — mesma garantia de dias-uteis.ts::paraData
 * (datas são sempre UTC-meia-noite internamente); usar o construtor local
 * deslocaria o dia conforme o fuso do servidor que rodar a importação. */
export function dataIso(valor: unknown): string | null {
  if (vazio(valor)) return null;
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor.toISOString().slice(0, 10);
  if (typeof valor === "number") {
    // Serial de data do Excel (dias desde 1899-12-30, já compensando o bug
    // do ano bissexto de 1900) — ocorre quando a célula tem valor numérico
    // sem o formato de data devidamente aplicado, e o exceljs devolve o
    // número bruto em vez de um Date. Sem isso, a data vira null (perdida)
    // em vez do valor que o Excel efetivamente mostra para o usuário.
    if (!Number.isFinite(valor)) return null;
    const ms = Math.round((valor - 25569) * 86400 * 1000);
    const data = new Date(ms);
    return Number.isNaN(data.getTime()) ? null : data.toISOString().slice(0, 10);
  }
  const texto = String(valor).trim();
  const match = texto.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (match) {
    const [, d, m, a] = match;
    const ano = a.length === 2 ? `20${a}` : a;
    const data = new Date(Date.UTC(Number(ano), Number(m) - 1, Number(d)));
    return Number.isNaN(data.getTime()) ? null : data.toISOString().slice(0, 10);
  }
  const data = new Date(texto);
  return Number.isNaN(data.getTime()) ? null : data.toISOString().slice(0, 10);
}

export type LinhaPlanilha = Record<string, unknown> & { _linha_excel?: number };

/** Campos invertidos na planilha: N° AT com um número pequeno (1, 2, 3…) e
 * REV. AT com o código da AT (ex.: N° AT = 1, REV. AT = "0399/10"). Troca de
 * volta na leitura — só no código, a planilha não é alterada. Sem isso o
 * REV. AT (que vira inteiro) perde o código da AT e a análise fica sem AT. */
export function corrigirAtInvertido(bruta: Record<string, unknown>): Record<string, unknown> {
  const at = String(bruta.num_at ?? "").trim();
  const rev = String(bruta.revisao_at ?? "").trim();
  if (/^\d{1,2}$/.test(at) && /\d+\s*\/+\s*\d{2}/.test(rev)) return { ...bruta, num_at: rev, revisao_at: Number(at), _at_invertido: true };
  return bruta;
}

export function normalizarLinha(brutaOriginal: Record<string, unknown>): LinhaPlanilha {
  const bruta = corrigirAtInvertido(brutaOriginal);
  const linha: LinhaPlanilha = {};
  for (const [campo, valor] of Object.entries(bruta)) {
    if (campo === "_linha_excel") linha[campo] = valor as number;
    else if (campo === "_at_invertido") linha[campo] = valor as unknown as number; // marcador (só leitura)
    else if (CAMPOS_DATA.has(campo)) linha[campo] = dataIso(valor);
    else if (CAMPOS_INTEIROS.has(campo)) linha[campo] = inteiro(valor);
    else if (CAMPOS_TEXTO_MAIUSCULO.has(campo)) linha[campo] = texto(valor, true);
    else linha[campo] = texto(valor);
  }
  return linha;
}

/** Normaliza o cabeçalho de uma coluna da planilha para comparação
 * tolerante a variações de digitação (maiúscula/minúscula, acentuação,
 * aspas retas × curvas, "N°" × "Nº") — mesma regra de
 * _normalizar_nome_coluna. */
export function normalizarNomeColuna(nome: string): string {
  return String(nome)
    .split(/\s+/).join(" ")
    .replace(/[’‘]/g, "'")
    .replace(/º/g, "°")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

/** Número + ano do N° AT ("0468/26" → "468/26"), só como chave de
 * comparação — o valor original nunca é alterado ao gravar. O ano faz
 * parte da identidade da AT (duas ATs com o mesmo número em anos
 * diferentes são análises diferentes) — mesma regra de
 * _num_at_normalizado. */
export function numAtNormalizado(numAt: unknown): string | null {
  if (!numAt) return null;
  const partes = String(numAt).split("/");
  if (partes.length !== 2) return null;
  const numero = partes[0].trim();
  const ano = partes[1].trim();
  if (!/^\d+$/.test(numero) || !/^\d+$/.test(ano)) return null;
  return `${parseInt(numero, 10)}/${ano}`;
}

export type Chave = (string | number | null)[];

/** Chave de identificação única de uma análise: código (ou nome da
 * entidade, se ainda sem código) + disciplina + revisão + N° AT. Quando o
 * N° AT não é um identificador confiável (ausente ou valor de rascunho),
 * a Data de Solicitação entra como critério adicional — e, para
 * Prestadores, também a Obra de Referência. Mesma regra de
 * chave_registro. */
export function chaveRegistro(linha: LinhaPlanilha, campoNomeEntidade: string, campoExtra: string | null = null): Chave {
  const codigo = texto(linha.codigo, true);
  const identificador = codigo || texto(linha[campoNomeEntidade], true);
  const disciplina = semAcento(linha.disciplina);
  const revisao = (linha.revisao as number | null) ?? null;
  const numAt = numAtNormalizado(linha.num_at);
  if (numAt !== null) return [identificador, disciplina, revisao, numAt];
  const extras: (string | null)[] = [texto(linha.data_solicitacao)];
  if (campoExtra) extras.push(texto(linha[campoExtra], true));
  return [identificador, disciplina, revisao, numAt, ...extras];
}

/** A chave que `chaveRegistro` devolveria para `linha` se ela NÃO
 * tivesse N° AT — critério de correspondência de reserva para quando o AT
 * é atribuído depois de a análise já estar cadastrada (sem isso, a
 * importação duplicaria a análise ao atribuir o AT). Mesma regra de
 * `_chave_sem_at`. */
export function chaveSemAt(linha: LinhaPlanilha, campoNomeEntidade: string, campoExtra: string | null = null): Chave {
  const codigo = texto(linha.codigo, true);
  const identificador = codigo || texto(linha[campoNomeEntidade], true);
  const disciplina = semAcento(linha.disciplina);
  const revisao = (linha.revisao as number | null) ?? null;
  const extras: (string | null)[] = [texto(linha.data_solicitacao)];
  if (campoExtra) extras.push(texto(linha[campoExtra], true));
  return [identificador, disciplina, revisao, null, ...extras];
}

export function serializarChave(chave: Chave): string {
  return JSON.stringify(chave);
}

function valoresEquivalentes(valorExistente: unknown, valorNovo: unknown, campo: string): boolean {
  if (CAMPOS_INTEIROS.has(campo)) {
    const a = Number(valorExistente);
    const b = Number(valorNovo);
    if (!Number.isNaN(a) && !Number.isNaN(b)) return a === b;
  }
  return String(valorExistente).trim() === String(valorNovo).trim();
}

/** Compara os campos vindos da planilha com o registro já cadastrado:
 * `preenchimentos` (campos vazios no banco que a planilha preenche —
 * aplicados automaticamente) e `conflitos` (valor diferente e não vazio
 * dos dois lados — sempre listados na prévia, mesmo a planilha sendo a
 * referência). Mesma regra de `_diff_campos`. */
export function diffCampos(
  existente: Record<string, unknown>, novo: Record<string, unknown>,
): { preenchimentos: Record<string, unknown>; conflitos: Record<string, [unknown, unknown]> } {
  const preenchimentos: Record<string, unknown> = {};
  const conflitos: Record<string, [unknown, unknown]> = {};
  for (const [campo, valorNovo] of Object.entries(novo)) {
    if (CAMPOS_IGNORADOS_NA_COMPARACAO.has(campo) || vazio(valorNovo)) continue;
    const valorExistente = existente[campo];
    // Marcador ("***", "-", "0") gravado no banco no lugar do N° AT conta como vazio quando a
    // planilha já traz uma AT válida — senão a AT preenchida depois virava "conflito" e a
    // análise continuava "sem AT" no relatório.
    const marcadorDeAt = campo === "num_at" && !vazio(valorExistente) && numAtNormalizado(valorExistente) === null
      && /^[*\-–—.\s0]+$/.test(String(valorExistente).trim()) && numAtNormalizado(valorNovo) !== null;
    if (vazio(valorExistente) || marcadorDeAt) preenchimentos[campo] = valorNovo;
    else if (!valoresEquivalentes(valorExistente, valorNovo, campo)) conflitos[campo] = [valorExistente, valorNovo];
  }
  return { preenchimentos, conflitos };
}

export type TipoItemPlano = "novo" | "atualizacao" | "sem_mudanca" | "arquivado" | "inconsistente";

export type ItemPlanoImportacao = {
  itemOrigem: unknown;
  identificacao: string;
  chave: Chave;
  tipo: TipoItemPlano;
  linhaPlanilha: number | null;
  dadosNovos: Record<string, unknown>;
  existenteId: number | null;
  existente: Record<string, unknown>;
  preenchimentos: Record<string, unknown>;
  conflitos: Record<string, [unknown, unknown]>;
  motivoInconsistencia: string | null;
  /** Data de entrega da planilha diferente do prazo (contratual ou da
   * prioridade já cadastrada) — exige decisão do usuário na prévia. */
  divergencia?: DivergenciaImportacao;
};

export type DivergenciaImportacao = {
  /** "SLA": linha sem prioridade com data diferente do contratual.
   * "REIMPORTACAO": linha que já tem prioridade e a planilha traz outra data. */
  origem: "SLA" | "REIMPORTACAO";
  entrada: string;
  slaContratualDias: number;
  vencimentoContratual: string;
  dataPlanilha: string;
  diferencaDiasUteis: number;
  /** Só em REIMPORTACAO: vencimento operacional da prioridade existente. */
  vencimentoOperacionalAtual?: string;
  disciplina: string | null;
  revisao: number | null;
  entidade: string;
};

/** Decisão do usuário para uma divergência (por linha). */
export type DecisaoDivergencia = { prioritaria?: boolean; dataOperacional?: string; justificativa?: string; substituir?: boolean };

export type RegistroNaoEncontrado = {
  id: number;
  identificacao: string | null;
  disciplina: string | null;
  num_at: string | null;
  revisao: number | null;
  status_analise: string | null;
  data_solicitacao: string | null;
};

export type PlanoImportacao = {
  origem: string;
  itens: ItemPlanoImportacao[];
  colunasNaoMapeadas: string[];
  registrosNaoEncontrados: RegistroNaoEncontrado[];
};

/** Identifica um item do plano nas escolhas de conflito. A chave de
 * correspondência sozinha não basta: duas linhas da planilha podem ter a
 * mesma chave e estar ligadas a registros diferentes. */
export function chaveResolucao(item: ItemPlanoImportacao): string {
  return `${serializarChave(item.chave)}#${item.existenteId ?? ""}`;
}

/** Número do Item da planilha a gravar no registro já cadastrado, quando
 * os dois diferem — `null` se não há nada a ajustar. */
export function itemAAjustar(item: ItemPlanoImportacao): number | null {
  if (item.existenteId == null || typeof item.itemOrigem !== "number") return null;
  return Number(item.existente.item) === item.itemOrigem ? null : item.itemOrigem;
}

export function resumoPlano(plano: PlanoImportacao) {
  const itensAAjustar = plano.itens.filter((i) => itemAAjustar(i) != null).length;
  const novos = plano.itens.filter((i) => i.tipo === "novo").length;
  const atualizados = plano.itens.filter((i) => i.tipo === "atualizacao").length;
  const semMudanca = plano.itens.filter((i) => i.tipo === "sem_mudanca").length;
  const arquivados = plano.itens.filter((i) => i.tipo === "arquivado").length;
  const inconsistentes = plano.itens.filter((i) => i.tipo === "inconsistente").length;
  const comConflito = plano.itens.filter((i) => Object.keys(i.conflitos).length > 0);
  return { lidos: plano.itens.length, novos, atualizados, semMudanca, arquivados, inconsistentes, totalConflitos: comConflito.length, itensAAjustar };
}

/** Liga cada linha da planilha a um registro ativo de mesma chave, um
 * para um. Com uma linha e um registro é a correspondência de sempre.
 * Quando a chave se repete, o desempate é: mesmo número de Item; depois
 * mesma Data de Solicitação; por fim a ordem (linhas na ordem da
 * planilha, registros na ordem em que vieram do banco). Linha que ficar
 * sem par não entra em `pares`; `usados` são os registros já ligados. */
export function parearPorChave(
  linhas: LinhaPlanilha[], indiceAtivos: Map<string, Record<string, unknown>[]>,
  campoNomeEntidade: string, campoNomeObra: string | null,
): { pares: Map<LinhaPlanilha, Record<string, unknown>>; usados: Set<Record<string, unknown>> } {
  const pares = new Map<LinhaPlanilha, Record<string, unknown>>();
  const usados = new Set<Record<string, unknown>>();

  const linhasPorChave = new Map<string, LinhaPlanilha[]>();
  for (const linha of linhas) {
    const chaveStr = serializarChave(chaveRegistro(linha, campoNomeEntidade, campoNomeObra));
    const lista = linhasPorChave.get(chaveStr);
    if (lista) lista.push(linha);
    else linhasPorChave.set(chaveStr, [linha]);
  }

  const igual = (a: unknown, b: unknown) => a != null && b != null && String(a).trim() === String(b).trim();
  for (const [chaveStr, grupo] of linhasPorChave) {
    const candidatos = indiceAtivos.get(chaveStr);
    if (!candidatos) continue;
    const ligar = (criterio: (linha: LinhaPlanilha, registro: Record<string, unknown>) => boolean) => {
      for (const linha of grupo) {
        if (pares.has(linha)) continue;
        const registro = candidatos.find((c) => !usados.has(c) && criterio(linha, c));
        if (registro) {
          pares.set(linha, registro);
          usados.add(registro);
        }
      }
    };
    ligar((linha, registro) => linha.item != null && registro.item != null && Number(linha.item) === Number(registro.item));
    ligar((linha, registro) => igual(linha.data_solicitacao, registro.data_solicitacao));
    ligar(() => true);
  }
  return { pares, usados };
}

/** Classifica cada linha já normalizada (novo/atualização/sem
 * mudança/arquivado/inconsistente) sem gravar nada — fase 1 (prévia).
 * Mesma regra de `_planejar`, reduzida ao escopo deste incremento (sem
 * `preferencias_conflito_planilha`).
 *
 * Diferença deliberada em relação ao original: a chave (código +
 * disciplina + revisão + N° AT) NÃO é única na planilha oficial — a
 * mesma AT/revisão reaparece em linhas diferentes (reenvios, ARTs do
 * mesmo dia), cada uma com seu Item, datas e resultado. O original
 * fundia essas linhas num registro só, e o sistema ficava com menos
 * registros que a planilha. Aqui cada linha fica ligada a um registro
 * próprio (ver `parearPorChave`); o que sobrar sem registro é "novo". */
export function planejarLinhas(
  linhas: LinhaPlanilha[], colunasNaoMapeadas: string[], origem: string,
  campoCodigo: string, campoNomeEntidade: string, campoNomeObra: string | null,
  ativos: Record<string, unknown>[], arquivados: Record<string, unknown>[],
  colunasTabela: readonly string[],
): PlanoImportacao {
  const plano: PlanoImportacao = { origem, itens: [], colunasNaoMapeadas, registrosNaoEncontrados: [] };

  const indiceAtivos = new Map<string, Record<string, unknown>[]>();
  for (const linha of ativos) {
    const chaveStr = serializarChave(chaveRegistro(linha, campoNomeEntidade, campoNomeObra));
    const lista = indiceAtivos.get(chaveStr);
    if (lista) lista.push(linha);
    else indiceAtivos.set(chaveStr, [linha]);
  }
  const { pares, usados } = parearPorChave(linhas, indiceAtivos, campoNomeEntidade, campoNomeObra);
  const encontrados = new Set<Record<string, unknown>>();
  const chavesArquivadas = new Set(
    arquivados.map((linha) => serializarChave(chaveRegistro(linha, campoNomeEntidade, campoNomeObra))),
  );

  for (const linha of linhas) {
    const itemOrigem = linha.item;
    const linhaPlanilha = linha._linha_excel ?? null;

    if (!linha[campoNomeEntidade] || !linha.disciplina) {
      plano.itens.push({
        itemOrigem, identificacao: String(linha[campoCodigo] ?? "?"), chave: [], tipo: "inconsistente",
        linhaPlanilha, dadosNovos: {}, existenteId: null, existente: {}, preenchimentos: {}, conflitos: {},
        motivoInconsistencia: `sem ${campoNomeEntidade === "prestador" ? "Prestador de Serviço" : "Cessionário"} ou disciplina`,
      });
      continue;
    }

    const chave = chaveRegistro(linha, campoNomeEntidade, campoNomeObra);
    const identificacao = String(linha[campoCodigo] ?? linha[campoNomeEntidade]);
    const camposPlanilha: Record<string, unknown> = {};
    for (const c of colunasTabela) if (c in linha) camposPlanilha[c] = linha[c];

    const statusPlanilha = String(camposPlanilha.status_analise ?? "").trim().toUpperCase();
    if (statusPlanilha && !STATUS_ANALISE_VALIDOS.has(statusPlanilha)) {
      plano.itens.push({
        itemOrigem, identificacao, chave, tipo: "inconsistente", linhaPlanilha,
        dadosNovos: {}, existenteId: null, existente: {}, preenchimentos: {}, conflitos: {},
        motivoInconsistencia: `Status Análise "${camposPlanilha.status_analise}" não é um valor válido (esperado um de: ${STATUS_ANALISE_OPCOES.join(", ")}) — corrija a planilha antes de importar`,
      });
      continue;
    }

    if (camposPlanilha.data_analise && STATUS_ATIVO_ANALISE.has(statusPlanilha)) {
      plano.itens.push({
        itemOrigem, identificacao, chave, tipo: "inconsistente", linhaPlanilha,
        dadosNovos: {}, existenteId: null, existente: {}, preenchimentos: {}, conflitos: {},
        motivoInconsistencia: `Data Análise preenchida (${camposPlanilha.data_analise}) mas Status Análise ainda "${camposPlanilha.status_analise}" na planilha — corrija o status antes de importar, ou a contagem de projetos em análise não vai bater`,
      });
      continue;
    }

    const holdAbertoPlanilha = !!camposPlanilha.hold_inicio && !camposPlanilha.hold_fim;
    if (holdAbertoPlanilha && statusPlanilha === "EM ANÁLISE") {
      plano.itens.push({
        itemOrigem, identificacao, chave, tipo: "inconsistente", linhaPlanilha,
        dadosNovos: {}, existenteId: null, existente: {}, preenchimentos: {}, conflitos: {},
        motivoInconsistencia: `Hold em aberto (Início preenchido, Fim vazio) mas Status Análise "${camposPlanilha.status_analise || "(vazio)"}" na planilha — corrija para EM HOLD antes de importar, ou o registro vai aparecer como Em Análise nos filtros mesmo estando em Hold`,
      });
      continue;
    }

    let existente = pares.get(linha) ?? null;
    let chaveEfetiva = chave;
    if (existente === null) {
      const numAtPlanilha = numAtNormalizado(camposPlanilha.num_at);
      if (numAtPlanilha !== null) {
        const chaveFallback = chaveSemAt(linha, campoNomeEntidade, campoNomeObra);
        const candidato = (indiceAtivos.get(serializarChave(chaveFallback)) ?? [])
          .find((c) => !usados.has(c) && numAtNormalizado(c.num_at) === null);
        if (candidato) {
          usados.add(candidato);
          existente = candidato;
          chaveEfetiva = chaveFallback;
        }
      }
    }
    if (existente === null && linha.item != null) {
      // Reserva por Item: a linha da planilha é a mesma (mesmo Item, mesmo
      // código e disciplina) mas algum campo da chave foi editado depois
      // (N° AT, Data de Solicitação, Obra). Sem isso a importação criava
      // um registro novo e deixava o antigo duplicando os indicadores.
      const candidato = ativos.find((c) =>
        !usados.has(c) && c.item != null && Number(c.item) === Number(linha.item)
        && semAcento(c.codigo) === semAcento(linha.codigo)
        && semAcento(c[campoNomeEntidade]) === semAcento(linha[campoNomeEntidade])
        && semAcento(c.disciplina) === semAcento(linha.disciplina));
      if (candidato) {
        usados.add(candidato);
        existente = candidato;
      }
    }
    if (existente) encontrados.add(existente);

    if (existente === null && chavesArquivadas.has(serializarChave(chaveEfetiva))) {
      plano.itens.push({
        itemOrigem, identificacao, chave: chaveEfetiva, tipo: "arquivado", linhaPlanilha,
        dadosNovos: {}, existenteId: null, existente: {}, preenchimentos: {}, conflitos: {}, motivoInconsistencia: null,
      });
      continue;
    }

    if (existente === null) {
      const faltando = CAMPOS_OBRIGATORIOS_PARA_NOVO.filter((c) => vazio(camposPlanilha[c]));
      if (faltando.length) {
        plano.itens.push({
          itemOrigem, identificacao, chave: chaveEfetiva, tipo: "inconsistente", linhaPlanilha,
          dadosNovos: {}, existenteId: null, existente: {}, preenchimentos: {}, conflitos: {},
          motivoInconsistencia: `registro novo sem ${faltando.join(", ")}`,
        });
        continue;
      }
      plano.itens.push({
        itemOrigem, identificacao, chave: chaveEfetiva, tipo: "novo", linhaPlanilha,
        dadosNovos: camposPlanilha, existenteId: null, existente: {}, preenchimentos: {}, conflitos: {}, motivoInconsistencia: null,
      });
      continue;
    }

    const { preenchimentos, conflitos } = diffCampos(existente, camposPlanilha);
    const tipo: TipoItemPlano = Object.keys(preenchimentos).length || Object.keys(conflitos).length ? "atualizacao" : "sem_mudanca";
    plano.itens.push({
      itemOrigem, identificacao, chave: chaveEfetiva, tipo, linhaPlanilha,
      dadosNovos: camposPlanilha, existenteId: (existente.id as number) ?? null, existente,
      preenchimentos, conflitos, motivoInconsistencia: null,
    });
  }

  for (const registroAtivo of ativos) {
    const statusAtivo = String(registroAtivo.status_analise ?? "").trim().toUpperCase();
    if (!encontrados.has(registroAtivo) && STATUS_ATIVO_ANALISE.has(statusAtivo)) {
      plano.registrosNaoEncontrados.push({
        id: registroAtivo.id as number,
        identificacao: (registroAtivo[campoCodigo] as string) || (registroAtivo[campoNomeEntidade] as string) || null,
        disciplina: (registroAtivo.disciplina as string) ?? null,
        num_at: (registroAtivo.num_at as string) ?? null,
        revisao: (registroAtivo.revisao as number) ?? null,
        status_analise: (registroAtivo.status_analise as string) ?? null,
        data_solicitacao: (registroAtivo.data_solicitacao as string) ?? null,
      });
    }
  }

  return plano;
}
