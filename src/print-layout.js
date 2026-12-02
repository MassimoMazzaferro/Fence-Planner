import { gateLeaf, runLengthLabel } from "./geometry.js";
import { planPosts } from "./materials.js";

const MARGIN = 36;
export const PRINT_LABEL_SIZE = 10;
const LABEL_FONT = `bold ${PRINT_LABEL_SIZE}px Georgia, 'Times New Roman', serif`;
const POST_RADIUS = 1.5;
const POST_STROKE = 0.6;
const POST_EXTENT = POST_RADIUS + POST_STROKE / 2;
const RUN_STROKE = 1;
const GATE_STROKE = 1;
const DENSITY_WARNING = "This plan is too large or dense to export readably on one Letter page.";

function box(start, end = start, padding = 0) {
  return {
    left: Math.min(start.x, end.x) - padding,
    top: Math.min(start.y, end.y) - padding,
    right: Math.max(start.x, end.x) + padding,
    bottom: Math.max(start.y, end.y) + padding,
  };
}

function union(bounds) {
  return bounds.reduce((a, b) => ({
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  }));
}

function overlaps(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function postsOverlap(bounds) {
  const byLeft = [...bounds].sort((a, b) => a.left - b.left);
  for (const [index, post] of byLeft.entries()) {
    for (let next = index + 1; next < byLeft.length && byLeft[next].left < post.right; next++) {
      if (overlaps(post, byLeft[next])) return true;
    }
  }
  return false;
}

function intersectsLine(bounds, { start, end, strokeWidth }) {
  const padded = box({ x: bounds.left, y: bounds.top },
    { x: bounds.right, y: bounds.bottom }, strokeWidth / 2);
  let enter = 0;
  let exit = 1;
  for (const [axis, low, high] of [["x", padded.left, padded.right], ["y", padded.top, padded.bottom]]) {
    const delta = end[axis] - start[axis];
    if (!delta) {
      if (start[axis] < low || start[axis] > high) return false;
      continue;
    }
    const a = (low - start[axis]) / delta;
    const b = (high - start[axis]) / delta;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (enter > exit) return false;
  }
  return true;
}

function measureLabels(texts) {
  const context = document.createElement("canvas").getContext("2d");
  // One canvas unit maps to one page point in the returned layout.
  context.font = LABEL_FONT;
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  return texts.map((text) => context.measureText(text));
}

function placeLabels(anchors, texts, metrics, lines, postBounds, fits, geometryBounds) {
  const labels = [];
  let bounds = geometryBounds;
  for (const { x, y } of anchors) {
    const index = labels.length;
    const {
      actualBoundingBoxLeft: left, actualBoundingBoxRight: right,
      actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: descent,
    } = metrics[index];
    // Try the editor's left-aligned midpoint first, then nearby alternatives.
    const offsets = [[0, -12], [6, -12], [-right - 6, -12], [0, 14], [6, 14], [-right - 6, 14]];
    const label = offsets.map(([dx, dy]) => {
      const anchor = { x: x + dx, y: y + dy };
      return {
        text: texts[index], anchor,
        bounds: box({ x: anchor.x - left, y: anchor.y - ascent },
          { x: anchor.x + right, y: anchor.y + descent }),
      };
    }).find((candidate) => {
      const { left, top, right, bottom } = candidate.bounds;
      const clearance = box({ x: left, y: top }, { x: right, y: bottom }, 1);
      return fits(union([bounds, clearance])) &&
        !labels.some((label) => overlaps(clearance, label.bounds)) &&
        !postBounds.some((post) => overlaps(clearance, post)) &&
        !lines.some((line) => intersectsLine(clearance, line));
    });
    if (!label) return null;
    labels.push(label);
    bounds = union([bounds, label.bounds]);
  }
  return { labels, bounds };
}

// Accepts editor runs and resolved gate segments. Output uses page points,
// with the origin at the top left. The PDF renderer can use the same text metrics.
export function preparePrintLayout(runs, gates, measureText = measureLabels) {
  const segments = [
    ...runs.map((run) => ({ ...run, type: "run", text: runLengthLabel(run) })),
    ...gates.map((gate) => ({ ...gate, type: "gate", text: `Gate ${gate.widthInches}″` })),
  ];
  if (!segments.length) return { warning: "Add a fence run before preparing a printable plan." };

  const { posts } = planPosts(runs, gates);
  const extent = union(segments.map(({ start, end }) => box(start, end)));
  const texts = segments.map(({ text }) => text);
  const metrics = measureText(texts);
  let best = null;

  for (const [orientation, width, height] of [["portrait", 612, 792], ["landscape", 792, 612]]) {
    const fits = (bounds) => bounds.right - bounds.left <= width - 2 * MARGIN &&
      bounds.bottom - bounds.top <= height - 2 * MARGIN;
    const maxScale = Math.min((width - 2 * MARGIN) / (extent.right - extent.left),
      (height - 2 * MARGIN) / (extent.bottom - extent.top));

    for (let step = 0; step <= 20; step++) {
      const scale = maxScale * 0.98 ** step;
      if (!Number.isFinite(scale) || scale <= (best?.scale ?? 0)) break;
      const project = ({ x, y }) => ({ x: (x - extent.left) * scale, y: (y - extent.top) * scale });
      const markers = posts.map(({ point, terminal }) => ({
        center: project(point), terminal, radius: POST_RADIUS, strokeWidth: POST_STROKE,
      }));
      const postBounds = markers.map(({ center }) => box(center, center, POST_EXTENT));
      if (postsOverlap(postBounds)) break;

      const lines = segments.map((segment) => {
        const start = project(segment.start);
        const end = project(segment.end);
        if (segment.type === "gate") {
          return { ...gateLeaf(start, end, POST_EXTENT + GATE_STROKE / 2),
            type: "gate", strokeWidth: GATE_STROKE, dash: [2, 1.5] };
        }
        return { start, end, type: "run", strokeWidth: RUN_STROKE };
      });
      if (lines.some(({ start, end }) => Math.hypot(end.x - start.x, end.y - start.y) < 1)) break;

      const geometryBounds = union([
        ...postBounds,
        ...lines.map(({ start, end, strokeWidth }) => box(start, end, strokeWidth / 2)),
      ]);
      if (!fits(geometryBounds)) continue;
      const anchors = lines.map(({ start, end }) => ({ x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }));
      const placement = placeLabels(anchors, texts, metrics, lines, postBounds, fits, geometryBounds);
      if (!placement) continue;

      const { bounds, labels } = placement;
      const offset = { x: (width - bounds.left - bounds.right) / 2, y: (height - bounds.top - bounds.bottom) / 2 };
      best = {
        page: { orientation, width, height, margin: MARGIN },
        scale, offset, bounds,
        drawing: {
          lines, posts: markers, labels,
          lineCap: "round",
          labelStyle: { font: LABEL_FONT, size: PRINT_LABEL_SIZE, align: "left", baseline: "alphabetic" },
        },
      };
      break;
    }
  }

  return best ?? { warning: DENSITY_WARNING };
}
