import JSZip from "jszip";

/** ExcelJS não cria gráficos. Este módulo injeta gráficos NATIVOS do Excel
 * (barras empilhadas/agrupadas e pizza/rosca, editáveis e ligados às
 * células) num .xlsx já gerado, escrevendo as partes DrawingML
 * (xl/drawings, xl/charts) e os vínculos do pacote. Os gráficos leem os
 * valores das próprias células, então refletem exatamente a tabela. */

export type SerieGrafico = {
  /** Referência da célula do nome da série, ex.: 'Resumo'!$C$5 */
  nomeRef: string;
  /** Intervalo dos valores, ex.: 'Resumo'!$C$6:$C$12 */
  valoresRef: string;
  cor: string; // RRGGBB
};

export type PontoPizza = { cor: string };

export type GraficoXlsx = {
  planilha: string;
  titulo: string;
  tipo: "barras-empilhadas" | "barras-agrupadas" | "rosca";
  /** barras: true = barras horizontais (rótulos longos). */
  horizontal?: boolean;
  categoriasRef: string;
  series: SerieGrafico[];
  /** Formato numérico dos valores (ex.: 0.0%). */
  formato?: string;
  /** rosca: cor de cada fatia, na ordem das categorias. */
  coresFatias?: string[];
  /** Posição (colunas/linhas começam em 0, fim exclusivo). */
  col: number; lin: number; colFim: number; linFim: number;
};

const NS_C = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function rotuloTexto(tamanho: number, cor = "334155", negrito = false) {
  return `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${tamanho}" b="${negrito ? 1 : 0}"><a:solidFill><a:srgbClr val="${cor}"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="pt-BR"/></a:p></c:txPr>`;
}

function tituloXml(titulo: string) {
  return `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1200" b="1"/></a:pPr><a:r><a:rPr lang="pt-BR" sz="1200" b="1"><a:solidFill><a:srgbClr val="1B3A8A"/></a:solidFill></a:rPr><a:t>${esc(titulo)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>`;
}

function serieBarra(g: GraficoXlsx, s: SerieGrafico, i: number): string {
  return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:strRef><c:f>${esc(s.nomeRef)}</c:f></c:strRef></c:tx>`
    + `<c:spPr><a:solidFill><a:srgbClr val="${s.cor}"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/>`
    + `<c:dLbls>${g.formato ? `<c:numFmt formatCode="${esc(g.formato)}" sourceLinked="0"/>` : ""}<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${rotuloTexto(800, g.tipo === "barras-agrupadas" || i === 1 ? "1F2937" : "FFFFFF", true)}${g.tipo === "barras-agrupadas" ? '<c:dLblPos val="outEnd"/>' : ""}<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>`
    + `<c:cat><c:strRef><c:f>${esc(g.categoriasRef)}</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>${esc(s.valoresRef)}</c:f></c:numRef></c:val></c:ser>`;
}

export function xmlGrafico(g: GraficoXlsx): string {
  let corpo: string;
  if (g.tipo === "rosca") {
    const s = g.series[0];
    const dpts = (g.coresFatias ?? []).map((cor, i) => `<c:dPt><c:idx val="${i}"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="${cor}"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln></c:spPr></c:dPt>`).join("");
    corpo = `<c:doughnutChart><c:varyColors val="1"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:strRef><c:f>${esc(s.nomeRef)}</c:f></c:strRef></c:tx>${dpts}`
      + `<c:dLbls><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${rotuloTexto(1000, "FFFFFF", true)}<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="1"/><c:showBubbleSize val="0"/><c:separator>; </c:separator><c:showLeaderLines val="0"/></c:dLbls>`
      + `<c:cat><c:strRef><c:f>${esc(g.categoriasRef)}</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>${esc(s.valoresRef)}</c:f></c:numRef></c:val></c:ser><c:firstSliceAng val="0"/><c:holeSize val="55"/></c:doughnutChart>`;
  } else {
    const empilhado = g.tipo === "barras-empilhadas";
    const dir = g.horizontal ? "bar" : "col";
    corpo = `<c:barChart><c:barDir val="${dir}"/><c:grouping val="${empilhado ? "stacked" : "clustered"}"/><c:varyColors val="0"/>`
      + g.series.map((s, i) => serieBarra(g, s, i)).join("")
      + `<c:gapWidth val="60"/>${empilhado ? '<c:overlap val="100"/>' : ""}<c:axId val="50010"/><c:axId val="50020"/></c:barChart>`
      + `<c:catAx><c:axId val="50010"/><c:scaling><c:orientation val="${g.horizontal ? "maxMin" : "minMax"}"/></c:scaling><c:delete val="0"/><c:axPos val="${g.horizontal ? "l" : "b"}"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${rotuloTexto(900)}<c:crossAx val="50020"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`
      + `<c:valAx><c:axId val="50020"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${g.horizontal ? "t" : "l"}"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E2E8F0"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="${esc(g.formato ?? "General")}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${rotuloTexto(900)}<c:crossAx val="50010"/><c:crosses val="${g.horizontal ? "max" : "autoZero"}"/><c:crossBetween val="between"/></c:valAx>`;
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<c:chartSpace xmlns:c="${NS_C}" xmlns:a="${NS_A}" xmlns:r="${NS_R}"><c:roundedCorners val="0"/>`
    + `<c:chart>${tituloXml(g.titulo)}<c:plotArea><c:layout/>${corpo}</c:plotArea>`
    + `<c:legend><c:legendPos val="b"/><c:overlay val="0"/>${rotuloTexto(900)}</c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>`
    + `<c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:ln></c:spPr></c:chartSpace>`;
}

function xmlDesenho(graficos: { g: GraficoXlsx; rId: string; nome: string; id: number }[]): string {
  const ancoras = graficos.map(({ g, rId, nome, id }) =>
    `<xdr:twoCellAnchor><xdr:from><xdr:col>${g.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${g.lin}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>`
    + `<xdr:to><xdr:col>${g.colFim}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${g.linFim}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>`
    + `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${id}" name="${esc(nome)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>`
    + `<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${NS_C}"><c:chart xmlns:c="${NS_C}" xmlns:r="${NS_R}" r:id="${rId}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="${NS_A}">${ancoras}</xdr:wsDr>`;
}

async function caminhoDasPlanilhas(zip: JSZip): Promise<Map<string, string>> {
  const wb = await zip.file("xl/workbook.xml")!.async("string");
  const rels = await zip.file("xl/_rels/workbook.xml.rels")!.async("string");
  const alvoPorId = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1];
    const alvo = /\bTarget="([^"]+)"/.exec(m[0])?.[1];
    if (id && alvo) alvoPorId.set(id, alvo.replace(/^\/?(xl\/)?/, "xl/"));
  }
  const mapa = new Map<string, string>();
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const nome = /\bname="([^"]+)"/.exec(m[0])?.[1];
    const id = /\br:id="([^"]+)"/.exec(m[0])?.[1];
    if (nome && id && alvoPorId.has(id)) mapa.set(nome.replace(/&amp;/g, "&").replace(/&apos;/g, "'"), alvoPorId.get(id)!);
  }
  return mapa;
}

export async function injetarGraficos(xlsx: Buffer, graficos: GraficoXlsx[]): Promise<Buffer> {
  if (!graficos.length) return xlsx;
  const zip = await JSZip.loadAsync(xlsx);
  const caminhos = await caminhoDasPlanilhas(zip);
  let contentTypes = await zip.file("[Content_Types].xml")!.async("string");
  const adicionarOverride = (parte: string, tipo: string) => {
    if (!contentTypes.includes(`PartName="${parte}"`)) {
      contentTypes = contentTypes.replace("</Types>", `<Override PartName="${parte}" ContentType="${tipo}"/></Types>`);
    }
  };

  const porPlanilha = new Map<string, GraficoXlsx[]>();
  for (const g of graficos) (porPlanilha.get(g.planilha) ?? porPlanilha.set(g.planilha, []).get(g.planilha)!).push(g);

  let numChart = 0;
  let numDrawing = 0;
  for (const [nomePlanilha, lista] of porPlanilha) {
    const caminho = caminhos.get(nomePlanilha);
    if (!caminho) throw new Error(`Planilha "${nomePlanilha}" não encontrada para inserir gráficos.`);
    numDrawing++;
    const drawingPath = `xl/drawings/drawing${numDrawing}.xml`;
    const itens: { g: GraficoXlsx; rId: string; nome: string; id: number }[] = [];
    let relsDrawing = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`;
    lista.forEach((g, i) => {
      numChart++;
      const chartPath = `xl/charts/chart${numChart}.xml`;
      zip.file(chartPath, xmlGrafico(g));
      adicionarOverride(`/${chartPath}`, "application/vnd.openxmlformats-officedocument.drawingml.chart+xml");
      relsDrawing += `<Relationship Id="rId${i + 1}" Type="${NS_R}/chart" Target="../charts/chart${numChart}.xml"/>`;
      itens.push({ g, rId: `rId${i + 1}`, nome: `Gráfico ${numChart}`, id: i + 2 });
    });
    relsDrawing += "</Relationships>";
    zip.file(drawingPath, xmlDesenho(itens));
    zip.file(`xl/drawings/_rels/drawing${numDrawing}.xml.rels`, relsDrawing);
    adicionarOverride(`/${drawingPath}`, "application/vnd.openxmlformats-officedocument.drawing+xml");

    // vínculo planilha → desenho
    const nomeArquivo = caminho.split("/").pop()!;
    const relsPath = `xl/worksheets/_rels/${nomeArquivo}.rels`;
    let rels = zip.file(relsPath) ? await zip.file(relsPath)!.async("string")
      : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
    const idsUsados = [...rels.matchAll(/\bId="rId(\d+)"/g)].map((m) => Number(m[1]));
    const rIdDesenho = `rId${(idsUsados.length ? Math.max(...idsUsados) : 0) + 1}`;
    rels = rels.replace("</Relationships>", `<Relationship Id="${rIdDesenho}" Type="${NS_R}/drawing" Target="../drawings/drawing${numDrawing}.xml"/></Relationships>`);
    zip.file(relsPath, rels);

    let xml = await zip.file(caminho)!.async("string");
    if (!/xmlns:r=/.test(xml.slice(0, 600))) xml = xml.replace(/<worksheet\b/, `<worksheet xmlns:r="${NS_R}"`);
    const tag = `<drawing r:id="${rIdDesenho}"/>`;
    // <drawing> vem antes de legacyDrawing/tableParts/extLst e depois de pageSetup/headerFooter
    const posicao = ["<legacyDrawing", "<legacyDrawingHF", "<picture", "<oleObjects", "<controls", "<webPublishItems", "<tableParts", "<extLst"]
      .map((t) => xml.indexOf(t)).filter((p) => p >= 0).sort((a, b) => a - b)[0];
    xml = posicao !== undefined ? xml.slice(0, posicao) + tag + xml.slice(posicao) : xml.replace("</worksheet>", `${tag}</worksheet>`);
    zip.file(caminho, xml);
  }
  zip.file("[Content_Types].xml", contentTypes);
  return Buffer.from(await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}
