import test from "node:test";
import assert from "node:assert/strict";
import { calculateMaterials } from "../src/materials.js";

test("a run displayed as 16 feet has one line post at 8 feet", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 200.25, y: 0 };
  const result = calculateMaterials([{ start, end }]);
  assert.equal(result.bottomWire, 192);
  assert.deepEqual(result.posts, { 102: 3 });
  assert.equal(result.domeCaps, 2);
  assert.equal(result.loopCaps, 1);
  assert.equal(result.ties, 13);
});

test("chain-link materials use run heights, per-run stock rounding and shared terminal posts", () => {
  const corner = { x: 150, y: 0 };
  const runs = [
    { start: { x: 0, y: 0 }, end: corner, heightInches: 48 },
    { start: corner, end: { x: 150, y: 75 }, heightInches: 72 },
  ];

  assert.deepEqual(calculateMaterials(runs), {
    posts: { 78: 2, 102: 2 },
    chainLink: { 48: 144, 72: 72 },
    tensionBars: { 48: 2, 72: 2 },
    bottomWire: 216, topRails: 3, domeCaps: 3, loopCaps: 1,
    tensionBands: 16, braceBands: 4, sockets: 4, ties: 14, gateKits: 0, gates: {},
  });
});

test("ties round up independently for every span", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 1250, y: 0 };
  const { ties, loopCaps } = calculateMaterials([{ start, end }]);
  // 100 ft uses fifteen equal 6-ft-8-in spans.
  assert.equal(loopCaps, 14);
  assert.equal(ties, 14 * 5 + 15 * 4);
});

test("a gate shares its adjacent post, adds a kit and eight ties, and has no fence footage", () => {
  const start = { x: 0, y: 0 };
  const gateStart = { x: 75, y: 0 };
  const end = { x: 125, y: 0 };
  const result = calculateMaterials(
    [{ start, end: gateStart, heightInches: 60 }],
    [{ start: gateStart, end, widthInches: 40, heightInches: 72 }],
  );
  assert.deepEqual(result.posts, { 90: 1, 102: 2 });
  assert.deepEqual(result.chainLink, { 60: 72 });
  assert.equal(result.domeCaps, 3);
  assert.equal(result.tensionBands, 8);
  assert.deepEqual(result.tensionBars, { 60: 2, 72: 2 });
  assert.equal(calculateMaterials([], [{ start: gateStart, end, widthInches: 40 }]).tensionBands, 0);
  assert.equal(result.bottomWire, 72);
  assert.equal(result.gateKits, 1);
  assert.deepEqual(result.gates, { "40x72": 1 });
  assert.equal(result.ties, 11);
});

test("three runs meeting at a T share one terminal post and dome cap", () => {
  const junction = { x: 100, y: 0 };
  const result = calculateMaterials([
    { start: { x: 0, y: 0 }, end: junction },
    { start: junction, end: { x: 200, y: 0 } },
    { start: { x: 100, y: 100 }, end: junction },
  ]);
  assert.deepEqual(result.posts, { 102: 4 });
  assert.equal(result.domeCaps, 4);
  assert.equal(result.tensionBands, 30);
});


test("the selected-run view includes its shared terminal and its own fittings", () => {
  const junction = { x: 100, y: 0 };
  const first = { start: { x: 0, y: 0 }, end: junction, heightInches: 48 };
  const second = { start: junction, end: { x: 100, y: 100 }, heightInches: 72 };
  const selected = calculateMaterials([first, second], [], first);
  assert.deepEqual(selected.posts, { 78: 1, 102: 1 });
  assert.equal(selected.domeCaps, 2);
  assert.equal(selected.bottomWire, 96);
  assert.equal(selected.tensionBands, 6);
});
