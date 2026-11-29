import test from "node:test";
import assert from "node:assert/strict";

import { distance, endpointAtLength, findRunAlignment, findRunJoin, gateEndPoint, gateLeaf, GATE_STROKE_WIDTH, GRID_INCHES, GRID_SIZE, inchesToFeetAndInches, linePostPositions, MAX_RUN_INCHES, measureRun, meetsMinimumRunLength, POST_MARKER_RADIUS, POST_STROKE_WIDTH, snapEndpoint, snapGatePost } from "../src/geometry.js";

const origin = { x: 0, y: 0 };

test("a grid edge represents eight feet and distances round to the nearest inch", () => {
  assert.equal(measureRun(origin, { x: GRID_SIZE, y: 0 }), 96);
  assert.deepEqual(inchesToFeetAndInches(measureRun(origin, { x: GRID_SIZE, y: GRID_SIZE })), {
    feet: 11,
    inches: 4,
  });
});

test("a snapped run aligns through its start and stops at the maximum length", () => {
  const start = { x: 2, y: 3 };
  assert.deepEqual(snapEndpoint(start, { x: 102, y: 12 }), { x: 102, y: 3 });
  assert.deepEqual(snapEndpoint(start, { x: 8, y: 103 }), { x: 2, y: 103 });
  assert.deepEqual(snapEndpoint(start, { x: 102, y: 30 }), { x: 102, y: 30 });
  assert.equal(measureRun(start, snapEndpoint(start, { x: 8000, y: 3 })), MAX_RUN_INCHES);
});

test("editing a length keeps the fixed start and the original direction", () => {
  const start = { x: 22, y: 8 };
  const end = endpointAtLength(start, { x: 25, y: 12 }, 192);
  assert.equal(measureRun(start, end), 192);
  assert.ok(Math.abs((end.y - start.y) / (end.x - start.x) - 4 / 3) < 1e-9);
});


test("a run shorter than one foot is ignored even if its label rounds up", () => {
  assert.equal(measureRun(origin, { x: 12.49, y: 0 }), 12);
  assert.equal(meetsMinimumRunLength(origin, { x: 12.49, y: 0 }), false);
  assert.equal(meetsMinimumRunLength(origin, { x: 12.5, y: 0 }), true);
});


test("line-post spacing changes at 50 and 100 feet", () => {
  for (const [length, spacing] of [[599, 96], [600, 90], [1199, 90], [1200, 84], [1201, 84]]) {
    const end = endpointAtLength(origin, { x: 1, y: 0 }, length);
    const posts = linePostPositions(origin, end);
    const sections = Math.ceil(length / spacing);
    assert.equal(posts.length, sections - 1);
    for (const [index, point] of posts.entries()) {
      assert.ok(Math.abs(point.x - end.x * (index + 1) / sections) < 1e-9);
    }
  }
});

test("line posts are placed strictly between endpoints", () => {
  assert.deepEqual(linePostPositions(origin, { x: 100, y: 0 }), []);
  assert.deepEqual(linePostPositions(origin, { x: 200, y: 0 }), [{ x: 100, y: 0 }]);
  assert.deepEqual(linePostPositions(origin, { x: 200.25, y: 0 }), [{ x: 100.125, y: 0 }]);
  const end = endpointAtLength(origin, { x: 1, y: 0 }, 193);
  const posts = linePostPositions(origin, end);
  assert.equal(posts.length, 2);
  assert.ok(Math.abs(posts[0].x - end.x / 3) < 1e-9);
  assert.ok(Math.abs(posts[1].x - end.x * 2 / 3) < 1e-9);
});

test("joining prefers an existing endpoint and can split a run at its interior", () => {
  const run = { start: origin, end: { x: 200, y: 0 } };
  assert.equal(findRunJoin({ x: 0, y: 100 }, { x: 4, y: 2 }, [run], 12).point, origin);
  assert.deepEqual(findRunJoin({ x: 100, y: 100 }, { x: 100, y: 3 }, [run], 12), {
    point: { x: 100, y: 0 },
    splitRun: run,
  });
  assert.equal(findRunJoin({ x: 100, y: 100 }, { x: 100, y: 20 }, [run], 12), null);
});

test("dragging onto the visible corner of a post snaps even at high zoom", () => {
  const run = { start: origin, end: { x: 200, y: 0 } };
  const join = findRunJoin({ x: 0, y: 100 }, { x: 7, y: 7 }, [run], 4);
  assert.equal(join.point, run.start);
  assert.equal(join.splitRun, undefined);
});

test("a gate extends outward from either end with the required post-face clearance", () => {
  const run = { start: origin, end: { x: GRID_SIZE, y: 0 } };
  for (const [width, opening] of [[40, 42], [46, 48], [58, 60]]) {
    const spacing = (opening + 2.375) * GRID_SIZE / GRID_INCHES;
    assert.ok(Math.abs(gateEndPoint(run, "start", width).x + spacing) < 1e-9);
    assert.ok(Math.abs(gateEndPoint(run, "end", width).x - GRID_SIZE - spacing) < 1e-9);
  }
});

test("gates snap outward or perpendicular to either end of a diagonal fence run", () => {
  const run = { start: { x: 10, y: 20 }, end: { x: 110, y: 70 } };
  const clearance = POST_MARKER_RADIUS + (POST_STROKE_WIDTH + GATE_STROKE_WIDTH) / 2;

  for (const side of ["start", "end"]) {
    const hinge = run[side];
    const straight = gateEndPoint(run, side, 40);
    const dx = straight.x - hinge.x;
    const dy = straight.y - hinge.y;
    const clockwise = { x: hinge.x - dy, y: hinge.y + dx };
    const counterclockwise = { x: hinge.x + dy, y: hinge.y - dx };

    for (const [angle, expected] of [[0.3, straight], [1, clockwise], [3, clockwise],
      [3.3, counterclockwise], [-1, counterclockwise]]) {
      const post = snapGatePost(run, side, 40, straight, angle);
      assert.deepEqual(post, expected);
      assert.deepEqual(snapGatePost(run, side, 40, post), post);
      assert.ok(Math.abs(distance(hinge, post) - distance(hinge, straight)) < 1e-9);
      const leaf = gateLeaf(hinge, post);
      for (const [point, center] of [[leaf.start, hinge], [leaf.end, post]]) {
        const faceGap = Math.max(Math.abs(point.x - center.x), Math.abs(point.y - center.y));
        assert.ok(Math.abs(faceGap - clearance) < 1e-9);
      }
    }
  }
});

test("alignment uses existing endpoints and screen-space limits on both axes", () => {
  const reference = { x: 109, y: 100 };
  const runs = [{ start: reference, end: { x: 160, y: 100 } }];
  assert.deepEqual(findRunAlignment(origin, { x: 100, y: 0 }, runs, 1), {
    point: { x: 109, y: 0 },
    reference,
  });
  assert.equal(findRunAlignment(origin, { x: 98, y: 0 }, runs, 1), null);
  assert.equal(findRunAlignment(origin, { x: 100, y: 0 }, runs, 0.5), null);
  assert.equal(findRunAlignment(origin, { x: 130, y: 0 }, runs, 1), null);
  assert.equal(findRunAlignment(origin, { x: 100, y: 4 }, runs, 1), null);
  const distant = { x: 102, y: 513 };
  assert.equal(findRunAlignment(origin, { x: 100, y: 0 }, [{start: distant, end: runs[0].end}], 1), null);

  const verticalReference = { x: 50, y: 110 };
  assert.deepEqual(findRunAlignment(origin, { x: 0, y: 100 },
    [{ start: verticalReference, end: { x: 50, y: 200 } }], 1), {
    point: { x: 0, y: 110 },
    reference: verticalReference,
  });
});

test("a run can align across a layout made of separate runs and a gate", () => {
  const opposite = { x: 0, y: 0 };
  const corner = { x: 400, y: 0 };
  const start = { x: 400, y: 512 };
  const runs = [
    { start: opposite, end: { x: 240, y: 0 } },
    { start: { x: 304, y: 0 }, end: corner },
    { start: corner, end: start },
  ];

  assert.deepEqual(findRunAlignment(start, { x: 6, y: 512 }, runs, 1), {
    point: { x: 0, y: 512 },
    reference: opposite,
  });
});
