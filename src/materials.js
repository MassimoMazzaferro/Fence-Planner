import { distance, inchesToFeetAndInches, linePostPositions, measureRun } from "./geometry.js";

export const FENCE_HEIGHTS = [48, 60, 72];
export const DEFAULT_FENCE_HEIGHT = 72;
const TENSION_BANDS_PER_TERMINAL = { 48: 3, 60: 4, 72: 5 };

export function pointKey({ x, y }) {
  return `${x.toFixed(6)},${y.toFixed(6)}`;
}

export function planPosts(runs, gates = []) {
  const endpoints = new Map();
  const linePosts = [];

  function addEndpoint(point, height, direction) {
    const key = pointKey(point);
    const endpoint = endpoints.get(key) ?? { point, height, directions: [], gate: false };
    endpoint.height = Math.max(endpoint.height, height);
    if (direction) endpoint.directions.push(direction);
    else endpoint.gate = true;
    endpoints.set(key, endpoint);
  }

  const segments = [];
  for (const run of runs) {
    const { start, end, heightInches = DEFAULT_FENCE_HEIGHT } = run;
    const length = distance(start, end);
    if (!length) continue;
    const direction = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
    addEndpoint(start, heightInches, direction);
    addEndpoint(end, heightInches, { x: -direction.x, y: -direction.y });
    const interior = linePostPositions(start, end);
    linePosts.push(...interior.map((point) => ({ point, height: heightInches, terminal: false })));
    segments.push({ run, start, end, interior, height: heightInches });
  }

  for (const { start, end, heightInches = DEFAULT_FENCE_HEIGHT } of gates) {
    addEndpoint(start, heightInches);
    addEndpoint(end, heightInches);
  }

  for (const endpoint of endpoints.values()) {
    const [a, b] = endpoint.directions;
    endpoint.terminal = endpoint.gate || endpoint.directions.length !== 2 ||
      a.x * b.x + a.y * b.y >= -0.999999;
  }

  return { segments, endpoints, posts: [...endpoints.values(), ...linePosts] };
}

export function calculateMaterials(runs, gates = [], selectedRun = null) {
  const plan = planPosts(runs, gates);
  const { endpoints } = plan;
  const segments = selectedRun ? plan.segments.filter(({ run }) => run === selectedRun) : plan.segments;
  const posts = selectedRun ? segments.flatMap(({ start, end, interior, height }) => [
    endpoints.get(pointKey(start)), endpoints.get(pointKey(end)),
    ...interior.map((point) => ({ point, height, terminal: false })),
  ]) : plan.posts;
  const countedGates = selectedRun ? [] : gates;
  const materials = {
    posts: {}, chainLink: {}, tensionBars: {}, bottomWire: 0, topRails: 0,
    domeCaps: 0, loopCaps: 0, tensionBands: 0, braceBands: 0, sockets: 0,
    ties: countedGates.length * 8, gateKits: countedGates.length, gates: {},
  };

  for (const { widthInches, heightInches = DEFAULT_FENCE_HEIGHT } of countedGates) {
    materials.tensionBars[heightInches] = (materials.tensionBars[heightInches] ?? 0) + 2;
    if (!widthInches) continue;
    const size = `${widthInches}x${heightInches}`;
    materials.gates[size] = (materials.gates[size] ?? 0) + 1;
  }

  for (const { height, terminal } of posts) {
    const length = height + 30;
    materials.posts[length] = (materials.posts[length] ?? 0) + 1;
    if (terminal) materials.domeCaps++;
    else {
      materials.loopCaps++;
      materials.ties += 5;
    }
  }

  for (const { start, end, interior, height } of segments) {
    const length = measureRun(start, end);
    materials.chainLink[height] = (materials.chainLink[height] ?? 0) + length;
    materials.bottomWire += length;
    materials.topRails += Math.ceil(length / 120);

    for (const point of [start, end]) {
      if (!endpoints.get(pointKey(point)).terminal) continue;
      materials.tensionBars[height] = (materials.tensionBars[height] ?? 0) + 1;
      materials.tensionBands += TENSION_BANDS_PER_TERMINAL[height];
      materials.braceBands++;
      materials.sockets++;
    }

    const sections = interior.length + 1;
    materials.ties += sections * Math.ceil(length / sections / 24);
  }

  return materials;
}

function formatLength(totalInches) {
  const { feet, inches } = inchesToFeetAndInches(totalInches);
  return `${feet} ft${inches ? ` ${inches} in` : ""}`;
}

export function materialListRows(quantities) {
  return [
    ...Object.entries(quantities.posts).map(([size, count]) => [`Post · ${formatLength(Number(size))}`, count]),
    ...Object.entries(quantities.chainLink).map(([height, length]) => [`Chain link · ${formatLength(Number(height))} high`, formatLength(length)]),
    ...Object.entries(quantities.tensionBars).map(([height, count]) => [`Tension bar · ${formatLength(Number(height))}`, count]),
    ["Bottom wire", quantities.bottomWire && formatLength(quantities.bottomWire)],
    ["Top rail · 10 ft", quantities.topRails],
    ["Dome cap", quantities.domeCaps],
    ["Loop cap", quantities.loopCaps],
    ["Tension band", quantities.tensionBands],
    ["Brace band", quantities.braceBands],
    ["Socket", quantities.sockets],
    ["Ties", quantities.ties],
    ...Object.entries(quantities.gates).map(([size, count]) => {
      const [width, height] = size.split("x").map(Number);
      return [`Gate · ${width} in × ${formatLength(height)}`, count];
    }),
    ["Gate kit", quantities.gateKits],
  ].filter(([, quantity]) => quantity);
}
