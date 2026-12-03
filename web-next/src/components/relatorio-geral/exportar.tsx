"use client";

import { useState } from "react";
import { baixarRelatorio } from "@/components/baixar-relatorio";

export function ExportarRelatorioGeral({ modalidade, filtros }: { modalidade: string; filtros: unknown }) {
  const [gerando, setGerando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  async function gerar(formato: "excel" | "pdf" | "word") {
    setGerando(formato);
    setErro(null);
    try {
      const r = await baixarRelatorio("/api/relatorios/geral/exportar", { modalidade, formato, filtros });
      if (r) setErro(r);
    } catch {
      setErro("Não foi possível conectar ao sistema.");
    } finally {
      setGerando(null);
    }
  }

  const botao = "rounded-full px-4 py-2 text-sm font-medium disabled:opacity-60";
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => gerar("excel")} disabled={!!gerando} className={`${botao} bg-(--color-navy) text-white hover:opacity-90`}>{gerando === "excel" ? "Gerando…" : "Exportar Excel"}</button>
        <button onClick={() => gerar("pdf")} disabled={!!gerando} className={`${botao} border border-(--color-navy) text-(--color-navy) hover:bg-(--color-surface-2)`}>{gerando === "pdf" ? "Gerando…" : "Exportar PDF"}</button>
        <button onClick={() => gerar("word")} disabled={!!gerando} className={`${botao} border border-(--color-navy) text-(--color-navy) hover:bg-(--color-surface-2)`}>{gerando === "word" ? "Gerando…" : "Exportar Word"}</button>
      </div>
      {erro && <p className="mt-1 text-xs text-(--color-red)">{erro}</p>}
    </div>
  );
}
