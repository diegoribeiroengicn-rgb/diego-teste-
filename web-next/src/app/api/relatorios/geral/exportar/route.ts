import { NextRequest, NextResponse } from "next/server";
import { obterSessao } from "@/lib/session";
import { areaPermitida } from "@/lib/permissoes";
import { registrarAtividade } from "@/lib/atividades";
import { gerarRelatorioGeral, modalidadeDaQuery, type Modalidade } from "@/lib/relatorio-geral/dados";
import { gerarExcelRelatorioGeral } from "@/lib/relatorio-geral/excel";
import { gerarPdfRelatorioGeral, gerarWordRelatorioGeral } from "@/lib/relatorio-geral/pdf-word";
import type { FiltrosRelatorio } from "@/lib/relatorio-geral/calculo";

export const maxDuration = 60;

const TIPOS = {
  excel: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
  word: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;

export async function POST(req: NextRequest) {
  const sessao = await obterSessao();
  if (!sessao) return NextResponse.json({ erro: "Sessão expirada." }, { status: 401 });
  if (!(await areaPermitida(sessao.id, sessao.perfil, "relatorios"))) {
    return NextResponse.json({ erro: "Acesso não autorizado a gerar relatórios." }, { status: 403 });
  }

  const corpo = (await req.json().catch(() => null)) as { modalidade?: string; formato?: string; filtros?: FiltrosRelatorio } | null;
  const formato = corpo?.formato;
  if (!corpo || (formato !== "excel" && formato !== "pdf" && formato !== "word")) {
    return NextResponse.json({ erro: "Formato inválido (use excel, pdf ou word)." }, { status: 400 });
  }
  const modalidade: Modalidade = modalidadeDaQuery(corpo.modalidade ?? null);
  const f = corpo.filtros ?? {};
  const filtros: FiltrosRelatorio = {
    codigos: Array.isArray(f.codigos) ? f.codigos.map(String) : [],
    de: f.de || null, ate: f.ate || null, empresa: f.empresa || null, obra: f.obra || null,
    disciplina: f.disciplina || null, situacao: f.situacao || null, tipo: f.tipo || null,
  };

  const rel = await gerarRelatorioGeral(modalidade, filtros);
  const { buffer, nomeArquivo } = formato === "excel" ? await gerarExcelRelatorioGeral(rel)
    : formato === "pdf" ? await gerarPdfRelatorioGeral(rel)
      : await gerarWordRelatorioGeral(rel, sessao.nomeCompleto || sessao.username);
  void registrarAtividade(sessao.username, sessao.perfil, "EXPORTACAO", "Relatório Geral", `${modalidade} · ${formato}`);

  return new NextResponse(new Uint8Array(buffer), {
    headers: { "Content-Type": TIPOS[formato], "Content-Disposition": `attachment; filename="${nomeArquivo}"` },
  });
}
