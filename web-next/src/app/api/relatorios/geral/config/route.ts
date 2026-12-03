import { NextRequest, NextResponse } from "next/server";
import { obterSessao } from "@/lib/session";
import { registrarAtividade } from "@/lib/atividades";
import { interpretarCodigos, salvarListaPrestadores } from "@/lib/relatorio-geral/dados";
import { PERFIL_ADMIN, PERFIL_GESTOR } from "@/lib/administracao-calculo";

/** Salva a lista padrão de prestadores do Relatório Geral (somente Gestor/Admin). */
export async function POST(req: NextRequest) {
  const sessao = await obterSessao();
  if (!sessao) return NextResponse.json({ erro: "Sessão expirada." }, { status: 401 });
  if (sessao.perfil !== PERFIL_ADMIN && sessao.perfil !== PERFIL_GESTOR) {
    return NextResponse.json({ erro: "Somente Gestor ou Administrador pode alterar a lista padrão." }, { status: 403 });
  }
  const { prestadores } = (await req.json().catch(() => ({}))) as { prestadores?: string };
  const codigos = interpretarCodigos(prestadores);
  await salvarListaPrestadores(codigos);
  void registrarAtividade(sessao.username, sessao.perfil, "CONFIGURACAO", "Relatório Geral", `lista de prestadores: ${codigos.length} códigos`);
  return NextResponse.json({ ok: true, total: codigos.length });
}
