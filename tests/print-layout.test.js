import assert from "node:assert/strict";
import test from "node:test";
import { preparePrintLayout } from "../src/print-layout.js";

const run = (x1, y1, x2, y2) => ({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 } });
const measure = (texts) => texts.map((text) => ({
  actualBoundingBoxLeft: 1,
  actualBoundingBoxRight: text.length * 5,
  actualBoundingBoxAscent: 8,
  actualBoundingBoxDescent: 2,
}));

test("fits all ink inside landscape Letter and preserves geometry proportions", () => {
  const runs = [run(-400, -30, 200, 170)];
  const gates = [{ ...run(200, 170, 201, 216), widthInches: 40 }];
  const layout = preparePrintLayout(runs, gates, measure);
  assert.equal(layout.page.orientation, "landscape");
  assert.equal(layout.drawing.labelStyle.size, 10);
  assert.equal(layout.drawing.labels[1].text, "Gate 40″");
  assert.deepEqual(preparePrintLayout(runs, gates, measure), layout);

  const { start, end } = layout.drawing.lines[0];
  assert.ok(Math.abs((end.x - start.x) / (end.y - start.y) - 3) < 1e-9);
  const { page, offset, bounds } = layout;
  assert.ok(bounds.left + offset.x >= page.margin);
  assert.ok(bounds.top + offset.y >= page.margin);
  assert.ok(bounds.right + offset.x <= page.width - page.margin);
  assert.ok(bounds.bottom + offset.y <= page.height - page.margin);
  for (const { bounds: ink } of layout.drawing.labels) {
    assert.ok(ink.left >= bounds.left && ink.right <= bounds.right);
    assert.ok(ink.top >= bounds.top && ink.bottom <= bounds.bottom);
  }
  for (const { center, radius, strokeWidth } of layout.drawing.posts) {
    const extent = radius + strokeWidth / 2;
    assert.ok(center.x - extent >= bounds.left && center.x + extent <= bounds.right);
    assert.ok(center.y - extent >= bounds.top && center.y + extent <= bounds.bottom);
  }
});

test("uses portrait for a tall plan and offsets a label clear of its run", () => {
  const layout = preparePrintLayout([run(0, -300, 0, 300)], [], measure);
  assert.equal(layout.page.orientation, "portrait");
  assert.equal(layout.drawing.labels[0].anchor.x, 6);
});

test("warns when labels cannot fit without overlapping", () => {
  const runs = Array.from({ length: 8 }, () => run(0, 0, 25, 0));
  assert.deepEqual(preparePrintLayout(runs, [], measure), {
    warning: "This plan is too large or dense to export readably on one Letter page.",
  });
});
