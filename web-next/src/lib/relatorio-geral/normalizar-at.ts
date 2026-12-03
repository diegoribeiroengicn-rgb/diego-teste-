import { semAcento } from "@/lib/planilha-analise-calculo";

/** Normalização do N° AT para o Relatório Geral — só no código; a
 * planilha e os valores gravados nunca são alterados.
 *
 * Padrão: `^\d{4}/(25|26)$`. Fora do padrão, o valor só é vinculado a uma
 * AT existente quando o vínculo é seguro:
 *  - ano válido (25/26): a AT `NNNN/AA` já existe no mesmo código e tem
 *    submissão da mesma disciplina;
 *  - ano inválido (ex.: /10, /16, /23): existe exatamente UMA AT padrão com
 *    o mesmo número no mesmo código e ela tem a mesma disciplina.
 * Sem vínculo seguro: se o valor já tem o formato NNNN/AA (só o ano é atípico,
 * ex.: 0123/23) ele é mantido como uma AT própria, com alerta; se o formato
 * está quebrado (ex.: 0512//25) vira "sem código de AT" + alerta — nunca se
 * cria uma AT com código inventado. */

export const PADRAO_AT = /^\d{4}\/(25|26)$/;
/** Formato correto (4 dígitos/2 dígitos) mas com ano diferente de 25/26. */
const FORMATO_OK_ANO_ATIPICO = /^\d{4}\/\d{2}$/;
const FORA_DO_PADRAO = /^(?:AT\s*)?(\d{1,4})\s*\/+\s*(\d{2})$/i;

export type RegraNormalizacao = "padrao" | "formato" | "ano_invalido" | "ano_fora_do_padrao" | "sem_vinculo" | "sem_codigo";

export type EntradaNormalizacao = { id: number; codigo: string; disciplina: string | null; num_at: string | null };

export type ResultadoNormalizacao = { atNorm: string | null; regra: RegraNormalizacao; motivo: string | null };

const limpo = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim();

/** `entradas` = todas as submissões da categoria (para montar o conjunto de ATs padrão). */
export function normalizarAts(entradas: EntradaNormalizacao[]): Map<number, ResultadoNormalizacao> {
  const padrao = new Map<string, Map<string, Set<string>>>(); // código → atNorm → disciplinas
  for (const e of entradas) {
    const v = limpo(e.num_at);
    if (!PADRAO_AT.test(v)) continue;
    const porAt = padrao.get(e.codigo) ?? new Map<string, Set<string>>();
    const discs = porAt.get(v) ?? new Set<string>();
    discs.add(semAcento(e.disciplina) ?? "");
    porAt.set(v, discs);
    padrao.set(e.codigo, porAt);
  }

  const resultado = new Map<number, ResultadoNormalizacao>();
  for (const e of entradas) {
    const v = limpo(e.num_at);
    if (PADRAO_AT.test(v)) { resultado.set(e.id, { atNorm: v, regra: "padrao", motivo: null }); continue; }
    const m = FORA_DO_PADRAO.exec(v);
    if (!m) {
      const vazio = v === "" || /^[*\-–—.\s0]+$/.test(v);
      resultado.set(e.id, { atNorm: null, regra: "sem_codigo", motivo: vazio ? "sem código de AT" : `N° AT em formato não reconhecido ("${v}")` });
      continue;
    }
    const numero = String(parseInt(m[1], 10)).padStart(4, "0");
    const ano = m[2];
    const disc = semAcento(e.disciplina) ?? "";
    const pool = padrao.get(e.codigo) ?? new Map<string, Set<string>>();
    let candidato: string | null = null;
    if (ano === "25" || ano === "26") {
      const c = `${numero}/${ano}`;
      if (pool.get(c)?.has(disc)) candidato = c;
    } else {
      const iguais = [...pool.keys()].filter((a) => a.startsWith(`${numero}/`));
      if (iguais.length === 1 && pool.get(iguais[0])?.has(disc)) candidato = iguais[0];
    }
    if (candidato) {
      resultado.set(e.id, { atNorm: candidato, regra: ano === "25" || ano === "26" ? "formato" : "ano_invalido", motivo: `"${v}" interpretado como ${candidato}` });
    } else if (FORMATO_OK_ANO_ATIPICO.test(v)) {
      resultado.set(e.id, { atNorm: v, regra: "ano_fora_do_padrao", motivo: `"${v}" mantida como AT própria: ano fora de 25/26 e sem vínculo seguro com outra AT do mesmo código` });
    } else {
      resultado.set(e.id, { atNorm: null, regra: "sem_vinculo", motivo: `"${v}" sem vínculo seguro com uma AT existente do mesmo código e disciplina` });
    }
  }
  return resultado;
}
