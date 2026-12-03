/** Gráficos vetoriais desenhados diretamente com pdfkit, para o One Page
 * Report (infográfico) em PDF — gat/opr_cessionarios_infografico.py usa
 * Plotly rasterizado via Kaleido (imagem PNG embutida no PDF); não há
 * equivalente Node para isso sem adicionar um navegador/canvas ao
 * ambiente de produção (serverless), então aqui os mesmos gráficos
 * (donut, barras agrupadas, barras empilhadas) são desenhados como
 * vetores nativos do PDF — mais leve e sem dependências novas. */

const RADIAN = Math.PI / 180;

export type FatiaDonut = { rotulo: string; valor: number; cor: string };

function pontoArco(cx: number, cy: number, raio: number, anguloGraus: number): [number, number] {
  const rad = (anguloGraus - 90) * RADIAN;
  return [cx + raio * Math.cos(rad), cy + raio * Math.sin(rad)];
}

/** Desenha um donut chart (anel) com rótulos de percentual dentro de cada
 * fatia e legenda abaixo — equivalente visual de GraficoDisciplinas/
 * GraficoLiberadoDonut em opr-cessionarios-charts.tsx. */
export function desenharDonut(
  doc: PDFKit.PDFDocument,
  opts: { x: number; y: number; largura: number; altura: number; titulo?: string; fatias: FatiaDonut[]; valorAbsoluto?: boolean; legendaLateral?: boolean },
): void {
  const { x, y, largura, altura } = opts;
  const lateral = !!opts.legendaLateral;
  const NAVY = "#1B3A8A";
  let topo = y;
  if (opts.titulo) {
    doc.font("Helvetica-Bold").fontSize(12).fillColor(NAVY).text(opts.titulo, x, topo, { width: largura });
    topo += 20;
  }

  const total = opts.fatias.reduce((s, f) => s + f.valor, 0);
  const alturaLegenda = lateral ? 0 : 10 * opts.fatias.length + 4;
  const alturaDonut = altura - (topo - y) - alturaLegenda;
  const larguraAnel = lateral ? largura * 0.5 : largura;
  const cx = x + larguraAnel / 2;
  const cy = topo + alturaDonut / 2;
  const raioExterno = Math.min(larguraAnel, alturaDonut) / 2 - 4;
  const raioInterno = raioExterno * 0.52;

  if (total <= 0) {
    doc.font("Helvetica").fontSize(9).fillColor("#64748B")
      .text("Sem dados no período.", x, cy - 5, { width: largura, align: "center" });
    return;
  }

  let anguloAtual = 0;
  const PASSOS = 48;
  for (const fatia of opts.fatias) {
    if (fatia.valor <= 0) continue;
    const anguloFatia = (fatia.valor / total) * 360;
    const inicio = anguloAtual;
    const fim = anguloAtual + anguloFatia;
    anguloAtual = fim;

    const passos = Math.max(2, Math.round((anguloFatia / 360) * PASSOS));
    doc.save();
    const [ox0, oy0] = pontoArco(cx, cy, raioExterno, inicio);
    doc.moveTo(ox0, oy0);
    for (let i = 1; i <= passos; i++) {
      const ang = inicio + (anguloFatia * i) / passos;
      const [ox, oy] = pontoArco(cx, cy, raioExterno, ang);
      doc.lineTo(ox, oy);
    }
    for (let i = 0; i <= passos; i++) {
      const ang = fim - (anguloFatia * i) / passos;
      const [ix, iy] = pontoArco(cx, cy, raioInterno, ang);
      doc.lineTo(ix, iy);
    }
    doc.closePath().fillColor(fatia.cor).fill();
    doc.restore();

    const meio = (inicio + fim) / 2;
    const percentual = Math.round((1000 * fatia.valor) / total) / 10;
    const rotulo = opts.valorAbsoluto ? String(fatia.valor) : percentual >= 5 ? `${percentual}%` : null;
    if (rotulo) {
      const [lx, ly] = pontoArco(cx, cy, (raioExterno + raioInterno) / 2, meio);
      doc.font("Helvetica-Bold").fontSize(9).fillColor("#FFFFFF")
        .text(rotulo, lx - 14, ly - 4, { width: 28, align: "center" });
    }
  }

  if (lateral) {
    const passo = 18;
    let lyL = cy - (opts.fatias.length * passo) / 2;
    const xL = x + larguraAnel + 10;
    for (const fatia of opts.fatias) {
      const pct = Math.round((1000 * fatia.valor) / total) / 10;
      doc.fillColor(fatia.cor).rect(xL, lyL + 2, 10, 10).fill();
      doc.font("Helvetica").fontSize(10).fillColor("#334155")
        .text(`${fatia.rotulo} — ${pct}% (${fatia.valor})`, xL + 15, lyL, { width: x + largura - xL - 15, lineBreak: false });
      lyL += passo;
    }
    return;
  }
  let ly = cy + alturaDonut / 2 + 6;
  for (const fatia of opts.fatias) {
    doc.fillColor(fatia.cor).rect(x + 2, ly + 1, 7, 7).fill();
    doc.font("Helvetica").fontSize(7.5).fillColor("#334155").text(fatia.rotulo, x + 13, ly, { width: largura - 15 });
    ly += 10;
  }
}

export type SerieBarra = { rotulo: string; cor: string };
export type GrupoBarras = { rotulo: string; valores: number[] };

/** Barras agrupadas (uma barra por série, lado a lado, dentro de cada
 * categoria do eixo X) — equivalente visual de GraficoRevisao. */
export function desenharBarrasAgrupadas(
  doc: PDFKit.PDFDocument,
  opts: { x: number; y: number; largura: number; altura: number; titulo?: string; series: SerieBarra[]; grupos: GrupoBarras[] },
): void {
  const { x, y, largura, altura, series, grupos } = opts;
  const NAVY = "#1B3A8A";
  let topo = y;
  if (opts.titulo) {
    doc.font("Helvetica-Bold").fontSize(12).fillColor(NAVY).text(opts.titulo, x, topo, { width: largura });
    topo += 20;
  }
  const alturaLegenda = 14;
  const alturaEixo = 16;
  const alturaGrafico = altura - (topo - y) - alturaLegenda - alturaEixo;
  const baseY = topo + alturaGrafico;

  const maiorValor = Math.max(1, ...grupos.flatMap((g) => g.valores));
  const escala = (alturaGrafico - 14) / maiorValor;

  doc.strokeColor("#CBD5E1").lineWidth(0.6).moveTo(x, baseY).lineTo(x + largura, baseY).stroke();

  if (grupos.length === 0) {
    doc.font("Helvetica").fontSize(9).fillColor("#64748B").text("Sem dados no período.", x, baseY - 20, { width: largura, align: "center" });
  } else {
    const larguraGrupo = largura / grupos.length;
    const larguraBarra = Math.min(40, (larguraGrupo * 0.6) / series.length);
    const espacoEntreBarras = 3;

    grupos.forEach((grupo, i) => {
      const centroGrupo = x + larguraGrupo * i + larguraGrupo / 2;
      const larguraTotalBarras = series.length * larguraBarra + (series.length - 1) * espacoEntreBarras;
      let bx = centroGrupo - larguraTotalBarras / 2;
      grupo.valores.forEach((valor, s) => {
        const h = Math.max(0, valor * escala);
        const by = baseY - h;
        doc.fillColor(series[s].cor).rect(bx, by, larguraBarra, h).fill();
        if (valor > 0) {
          doc.font("Helvetica").fontSize(10).fillColor("#0F172A").text(String(valor), bx - 2, by - 13, { width: larguraBarra + 4, align: "center" });
        }
        bx += larguraBarra + espacoEntreBarras;
      });
      doc.font("Helvetica").fontSize(10).fillColor("#334155").text(grupo.rotulo, x + larguraGrupo * i, baseY + 2, { width: larguraGrupo, align: "center" });
    });
  }

  let lx = x;
  const ly = topo + alturaGrafico + alturaEixo;
  for (const serie of series) {
    doc.fillColor(serie.cor).rect(lx, ly + 1, 7, 7).fill();
    doc.font("Helvetica").fontSize(7.5).fillColor("#334155").text(serie.rotulo, lx + 10, ly, { width: 90 });
    lx += 10 + doc.widthOfString(serie.rotulo) + 18;
  }
}

export type PontoEmpilhado = { rotulo: string; segmentos: number[]; total: number };

/** Barras empilhadas (uma barra por categoria, dividida em segmentos
 * coloridos) com rótulo do total no topo — equivalente visual de
 * GraficoAcumulado. */
export function desenharBarrasEmpilhadas(
  doc: PDFKit.PDFDocument,
  opts: { x: number; y: number; largura: number; altura: number; titulo?: string; cores: string[]; pontos: PontoEmpilhado[] },
): void {
  const { x, y, largura, altura, cores, pontos } = opts;
  const NAVY = "#1B3A8A";
  let topo = y;
  if (opts.titulo) {
    doc.font("Helvetica-Bold").fontSize(12).fillColor(NAVY).text(opts.titulo, x, topo, { width: largura });
    topo += 20;
  }
  const alturaEixo = 16;
  const alturaRotuloTotal = 16;
  const alturaGrafico = altura - (topo - y) - alturaEixo - alturaRotuloTotal;
  const baseY = topo + alturaRotuloTotal + alturaGrafico;

  const maiorTotal = Math.max(1, ...pontos.map((p) => p.total));
  const escala = (alturaGrafico - 4) / maiorTotal;

  doc.strokeColor("#CBD5E1").lineWidth(0.6).moveTo(x, baseY).lineTo(x + largura, baseY).stroke();

  const larguraGrupo = largura / Math.max(1, pontos.length);
  const larguraBarra = Math.min(48, larguraGrupo * 0.6);

  pontos.forEach((ponto, i) => {
    const centroGrupo = x + larguraGrupo * i + larguraGrupo / 2;
    const bx = centroGrupo - larguraBarra / 2;
    let by = baseY;
    ponto.segmentos.forEach((valor, s) => {
      const h = valor * escala;
      if (h > 0) {
        doc.fillColor(cores[s]).rect(bx, by - h, larguraBarra, h).fill();
        const percentual = ponto.total ? Math.round((100 * valor) / ponto.total) : 0;
        if (h > 26) {
          doc.font("Helvetica-Bold").fontSize(9).fillColor("#FFFFFF").text(String(valor), bx - 2, by - h / 2 - 9, { width: larguraBarra + 4, align: "center" });
          doc.font("Helvetica").fontSize(7.5).fillColor("#FFFFFF").text(`${percentual}%`, bx - 2, by - h / 2 + 2, { width: larguraBarra + 4, align: "center" });
        } else if (h > 9) {
          doc.font("Helvetica").fontSize(8).fillColor("#FFFFFF").text(String(valor), bx - 2, by - h / 2 - 4, { width: larguraBarra + 4, align: "center" });
        }
      }
      by -= h;
    });
    if (ponto.total > 0) {
      doc.font("Helvetica-Bold").fontSize(10).fillColor(NAVY).text(String(ponto.total), bx - 6, by - 13, { width: larguraBarra + 12, align: "center" });
    }
    doc.font("Helvetica").fontSize(10).fillColor("#334155").text(ponto.rotulo, x + larguraGrupo * i, baseY + 2, { width: larguraGrupo, align: "center" });
  });
}

export type LinhaHorizontal = { rotulo: string; segmentos: number[]; total: number };

/** Barras horizontais empilhadas (rótulo à esquerda, segmentos coloridos,
 * total no fim) — usadas no Relatório Geral para comparar empresas/
 * disciplinas por situação. Devolve a altura ocupada. */
export function desenharBarrasHorizontaisEmpilhadas(
  doc: PDFKit.PDFDocument,
  opts: { x: number; y: number; largura: number; titulo?: string; cores: string[]; legenda: string[]; linhas: LinhaHorizontal[]; alturaLinha?: number },
): number {
  const NAVY = "#1B3A8A";
  const { x, y, largura, cores, linhas } = opts;
  const alturaLinha = opts.alturaLinha ?? 15;
  let topo = y;
  if (opts.titulo) {
    doc.font("Helvetica-Bold").fontSize(11).fillColor(NAVY).text(opts.titulo, x, topo, { width: largura });
    topo += 17;
  }
  // legenda
  let lx = x;
  opts.legenda.forEach((nome, i) => {
    doc.fillColor(cores[i]).rect(lx, topo + 1, 8, 8).fill();
    doc.font("Helvetica").fontSize(8).fillColor("#334155").text(nome, lx + 11, topo, { lineBreak: false });
    lx += 11 + doc.widthOfString(nome) + 16;
  });
  topo += 16;

  const larguraRotulo = Math.min(210, largura * 0.38);
  const larguraBarras = largura - larguraRotulo - 34;
  const maior = Math.max(1, ...linhas.map((l) => l.total));
  linhas.forEach((linha, i) => {
    const ly = topo + i * alturaLinha;
    doc.font("Helvetica").fontSize(8).fillColor("#0F172A")
      .text(linha.rotulo, x, ly + 2, { width: larguraRotulo - 6, height: alturaLinha, ellipsis: true, lineBreak: false });
    let bx = x + larguraRotulo;
    linha.segmentos.forEach((valor, s) => {
      const w = (valor / maior) * larguraBarras;
      if (w > 0) {
        doc.fillColor(cores[s]).rect(bx, ly + 1, w, alturaLinha - 3).fill();
        if (w > 11) doc.font("Helvetica-Bold").fontSize(7).fillColor(s === 1 ? "#1F2937" : "#FFFFFF").text(String(valor), bx, ly + 3, { width: w, align: "center", lineBreak: false });
      }
      bx += w;
    });
    doc.font("Helvetica-Bold").fontSize(8).fillColor(NAVY).text(String(linha.total), bx + 4, ly + 3, { lineBreak: false });
  });
  return topo + linhas.length * alturaLinha - y;
}
