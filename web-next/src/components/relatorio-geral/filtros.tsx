"use client";

import { useState } from "react";
import Link from "next/link";
import { LISTA_PADRAO_PRESTADORES } from "@/lib/relatorio-geral/calculo";

type ValoresFiltro = {
  modalidade: string; prestadores: string; de: string; ate: string; empresa: string; obra: string; disciplina: string; situacao: string; tipo: string;
};

const MODALIDADES = [
  { id: "PRESTADORES", rotulo: "Prestadores" },
  { id: "CESSIONARIOS", rotulo: "Cessionários" },
  { id: "CONSOLIDADO", rotulo: "Consolidado" },
];

const campo = "w-full rounded-lg border border-(--color-border) bg-(--color-surface-1) px-3 py-2 text-sm text-(--color-text) outline-none focus:border-(--color-navy) focus:ring-2 focus:ring-(--color-navy)/15";

export function FiltrosRelatorioGeral({ valores, podeSalvarLista }: { valores: ValoresFiltro; podeSalvarLista: boolean }) {
  const [prestadores, setPrestadores] = useState(valores.prestadores);
  const [msg, setMsg] = useState<string | null>(null);
  const usaPrestadores = valores.modalidade !== "CESSIONARIOS";
  const usaCessionarios = valores.modalidade !== "PRESTADORES";

  async function salvarLista() {
    setMsg(null);
    const r = await fetch("/api/relatorios/geral/config", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prestadores }),
    });
    const j = await r.json().catch(() => ({}));
    setMsg(r.ok ? `Lista salva como padrão (${j.total} códigos).` : j.erro || "Não foi possível salvar.");
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Modalidade do relatório">
        {MODALIDADES.map((m) => (
          <Link
            key={m.id} role="tab" aria-selected={valores.modalidade === m.id}
            href={`/relatorio-geral?modalidade=${m.id}`}
            className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${valores.modalidade === m.id
              ? "bg-(--color-navy) text-white" : "border border-(--color-border) bg-(--color-surface-1) text-(--color-text) hover:bg-(--color-surface-2)"}`}
          >
            {m.rotulo}
          </Link>
        ))}
      </div>

      <form method="get" action="/relatorio-geral" className="space-y-3 rounded-2xl border border-(--color-border) bg-(--color-surface-1) p-4">
        <input type="hidden" name="modalidade" value={valores.modalidade} />
        {usaPrestadores && (
          <label className="block text-xs text-(--color-text-weak)">
            Códigos de prestadores (separados por vírgula ou espaço — vazio = todos)
            <textarea name="prestadores" value={prestadores} onChange={(e) => setPrestadores(e.target.value)} rows={2} className={`${campo} mt-1 font-mono`} />
            <span className="mt-1 flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => setPrestadores(LISTA_PADRAO_PRESTADORES.join(", "))} className="text-(--color-navy) underline">Usar lista de referência</button>
              <button type="button" onClick={() => setPrestadores("")} className="text-(--color-navy) underline">Todos os prestadores</button>
              {podeSalvarLista && <button type="button" onClick={salvarLista} className="text-(--color-navy) underline">Salvar como lista padrão</button>}
              {msg && <span className="text-(--color-text-dim)">{msg}</span>}
            </span>
          </label>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs text-(--color-text-weak)">Última submissão — de<input type="date" name="de" defaultValue={valores.de} className={`${campo} mt-1`} /></label>
          <label className="text-xs text-(--color-text-weak)">Última submissão — até<input type="date" name="ate" defaultValue={valores.ate} className={`${campo} mt-1`} /></label>
          <label className="text-xs text-(--color-text-weak)">Empresa / cessionário<input name="empresa" defaultValue={valores.empresa} className={`${campo} mt-1`} /></label>
          <label className="text-xs text-(--color-text-weak)">Obra / empreendimento / PEP<input name="obra" defaultValue={valores.obra} className={`${campo} mt-1`} /></label>
          <label className="text-xs text-(--color-text-weak)">Disciplina<input name="disciplina" defaultValue={valores.disciplina} className={`${campo} mt-1`} /></label>
          <label className="text-xs text-(--color-text-weak)">Situação
            <select name="situacao" defaultValue={valores.situacao} className={`${campo} mt-1`}>
              <option value="">Todas</option>
              <option value="LIBERADA">Liberada</option>
              <option value="LIBERADA COM RESTRIÇÃO">Liberada com restrição</option>
              <option value="NÃO LIBERADA">Não liberada</option>
              <option value="A CONFERIR">A conferir</option>
              <option value="SEM RESULTADO">Sem resultado</option>
            </select>
          </label>
          {usaCessionarios && (
            <label className="text-xs text-(--color-text-weak)">Tipo (cessionários)<input name="tipo" defaultValue={valores.tipo} placeholder="Loja, Quiosque, Externo…" className={`${campo} mt-1`} /></label>
          )}
        </div>
        <div className="flex gap-2">
          <button type="submit" className="rounded-full bg-(--color-navy) px-5 py-2 text-sm font-medium text-white hover:opacity-90">Gerar relatório</button>
          <Link href={`/relatorio-geral?modalidade=${valores.modalidade}`} className="rounded-full border border-(--color-border) px-5 py-2 text-sm text-(--color-text) hover:bg-(--color-surface-2)">Limpar filtros</Link>
        </div>
      </form>
    </div>
  );
}
