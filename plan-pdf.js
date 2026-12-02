import { readFileSync } from "node:fs";
import { buffer } from "node:stream/consumers";
import PDFDocument from "pdfkit";

import { calculateMaterials, materialListRows } from "./src/materials.js";
import { gateSegments, restorePlanGeometry } from "./src/plan-geometry.js";
import { preparePrintLayout, PRINT_LABEL_SIZE } from "./src/print-layout.js";

const font = (weight) => readFileSync(new URL(
  import.meta.resolve(`@fontsource/noto-sans/files/noto-sans-latin-${weight}-normal.woff`)
));
const regular = font(400);
const bold = font(700);
const ink = "#17211b";
const muted = "#4c5b53";

function drawPlan(doc, { drawing, offset }) {
  doc.save().translate(offset.x, offset.y).lineCap(drawing.lineCap);
  for (const { start, end, type, strokeWidth, dash } of drawing.lines) {
    if (dash) doc.dash(dash[0], { space: dash[1] });
    doc.lineWidth(strokeWidth).moveTo(start.x, start.y).lineTo(end.x, end.y)
      .stroke(type === "gate" ? "#285c65" : ink);
    if (dash) doc.undash();
  }
  for (const { center: { x, y }, terminal, radius, strokeWidth } of drawing.posts) {
    if (terminal) doc.rect(x - radius, y - radius, 2 * radius, 2 * radius);
    else doc.circle(x, y, radius);
    doc.lineWidth(strokeWidth).fillAndStroke(terminal ? ink : "#ffffff", ink);
  }
  doc.font("Plan Bold").fontSize(drawing.labelStyle.size).fillColor(ink);
  for (const { text, anchor } of drawing.labels) {
    doc.text(text, anchor.x, anchor.y, { lineBreak: false, baseline: drawing.labelStyle.baseline });
  }
  doc.restore();
}

function drawMaterials(doc, name, runs, gates, { width, margin }) {
  const tableWidth = width - 2 * margin;
  const right = width - margin - 10;
  const rows = materialListRows(calculateMaterials(runs, gates));
  const heights = [...new Set(runs.map(({ heightInches }) => heightInches / 12))].sort((a, b) => a - b);

  doc.font("Plan Bold").fontSize(11).fillColor(muted).text("Material list", margin, margin);
  doc.fontSize(18).fillColor(ink).text(name, margin, doc.y + 3, { width: tableWidth });
  doc.font("Plan Regular").fontSize(10).fillColor(muted).text(
    `Chain-link  ·  Heights: ${heights.join(", ")} ft  ·  Runs: ${runs.length}  ·  Gates: ${gates.length}`,
    margin, doc.y + 3, { width: tableWidth }
  );

  let y = doc.y + 14;
  const rowHeight = 14.5;
  const drawRow = (label, quantity, background, color, fontName) => {
    doc.rect(margin, y, tableWidth, rowHeight).fill(background);
    doc.font(fontName).fontSize(10).fillColor(color);
    doc.text(label, margin + 10, y + 11, { lineBreak: false, baseline: "alphabetic" });
    const value = String(quantity);
    doc.text(value, right - doc.widthOfString(value), y + 11, { lineBreak: false, baseline: "alphabetic" });
    y += rowHeight;
  };
  drawRow("Material", "Quantity", "#25372e", "#ffffff", "Plan Bold");
  rows.forEach(([label, quantity], index) => {
    drawRow(label, quantity, index % 2 ? "#ffffff" : "#f0f4f1", ink, "Plan Regular");
  });
  doc.lineWidth(0.5).moveTo(margin, y).lineTo(width - margin, y).stroke("#c5d0c9");
}

export async function generatePlanPdf({ name, plan }) {
  const { runs, gates: restoredGates } = restorePlanGeometry(plan);
  const gates = gateSegments(restoredGates);
  const doc = new PDFDocument({ autoFirstPage: false, info: { Title: name } });
  doc.registerFont("Plan Regular", regular).registerFont("Plan Bold", bold);
  doc.font("Plan Bold").fontSize(PRINT_LABEL_SIZE);
  const layout = preparePrintLayout(runs, gates, (texts) => texts.map((text) => ({
    // Use the renderer's advance width and a conservative ink box around the baseline.
    actualBoundingBoxLeft: 1,
    actualBoundingBoxRight: doc.widthOfString(text) + 1,
    actualBoundingBoxAscent: PRINT_LABEL_SIZE,
    actualBoundingBoxDescent: 2,
  })));
  if (layout.warning) {
    doc.destroy();
    return { warning: layout.warning };
  }

  const { width, height, margin } = layout.page;
  const page = { size: [width, height], margin };
  doc.addPage(page);
  drawPlan(doc, layout);
  doc.addPage(page);
  drawMaterials(doc, name.replace(/\s+/g, " "), runs, gates, layout.page);
  const pdf = buffer(doc);
  doc.end();
  return { bytes: await pdf };
}
