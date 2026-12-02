export const GRID_SIZE = 100;
export const GRID_INCHES = 96;
export const POST_MARKER_RADIUS = 7;
export const POST_STROKE_WIDTH = 3;
export const GATE_STROKE_WIDTH = 5;
export const MIN_RUN_INCHES = 12;
export const MAX_RUN_INCHES = 250 * 12;

export function distance(start, end) {
  return Math.hypot(end.x - start.x, end.y - start.y);
}

export function meetsMinimumRunLength(start, end) {
  return distance(start, end) >= MIN_RUN_INCHES * GRID_SIZE / GRID_INCHES;
}

export function measureRun(start, end) {
  return Math.round(distance(start, end) * GRID_INCHES / GRID_SIZE);
}

export function inchesToFeetAndInches(totalInches) {
  return { feet: Math.floor(totalInches / 12), inches: totalInches % 12 };
}

export function runLengthLabel({ start, end }) {
  const { feet, inches } = inchesToFeetAndInches(measureRun(start, end));
  return `${feet}′ ${inches}″`;
}

export function endpointAtLength(start, end, inches) {
  const drawnDistance = distance(start, end);
  const targetDistance = inches * GRID_SIZE / GRID_INCHES;
  if (!drawnDistance) return { x: start.x + targetDistance, y: start.y };
  const scale = targetDistance / drawnDistance;
  return {
    x: start.x + (end.x - start.x) * scale,
    y: start.y + (end.y - start.y) * scale,
  };
}

export function linePostPositions(start, end) {
  const lengthInches = measureRun(start, end);
  const maxSpacing = lengthInches < 600 ? 96 : lengthInches < 1200 ? 90 : 84;
  const sections = Math.ceil(lengthInches / maxSpacing);
  const posts = [];
  for (let index = 1; index < sections; index++) {
    const fraction = index / sections;
    posts.push({
      x: start.x + (end.x - start.x) * fraction,
      y: start.y + (end.y - start.y) * fraction,
    });
  }
  return posts;
}

export function snapEndpoint(start, end) {
  const angle = Math.atan2(Math.abs(end.y - start.y), Math.abs(end.x - start.x)) * 180 / Math.PI;
  const snapped = angle < 10 ? { x: end.x, y: start.y }
    : angle > 80 ? { x: start.x, y: end.y } : end;
  if (distance(start, snapped) > MAX_RUN_INCHES * GRID_SIZE / GRID_INCHES) {
    return endpointAtLength(start, snapped, MAX_RUN_INCHES);
  }
  return snapped;
}

export function findRunJoin(start, cursor, runs, tolerance, extraEndpoints = []) {
  const maxDistance = MAX_RUN_INCHES * GRID_SIZE / GRID_INCHES;
  let nearest = null;
  let nearestDistance = Infinity;

  const endpoints = [...runs.flatMap(({ start, end }) => [start, end]), ...extraEndpoints];
  for (const point of endpoints) {
    const gap = distance(cursor, point);
    const onMarker = Math.abs(cursor.x - point.x) <= POST_MARKER_RADIUS + 1.5 &&
      Math.abs(cursor.y - point.y) <= POST_MARKER_RADIUS + 1.5;
    if ((gap <= tolerance || onMarker) && gap < nearestDistance && distance(start, point) <= maxDistance &&
        meetsMinimumRunLength(start, point)) {
      nearest = { point };
      nearestDistance = gap;
    }
  }
  if (nearest) return nearest;

  for (const run of runs) {
    const dx = run.end.x - run.start.x;
    const dy = run.end.y - run.start.y;
    const fraction = ((cursor.x - run.start.x) * dx + (cursor.y - run.start.y) * dy) / (dx * dx + dy * dy);
    if (!(fraction > 0 && fraction < 1)) continue;
    const point = { x: run.start.x + fraction * dx, y: run.start.y + fraction * dy };
    const gap = distance(cursor, point);
    if (gap <= tolerance && gap < nearestDistance && distance(start, point) <= maxDistance &&
        meetsMinimumRunLength(start, point) && meetsMinimumRunLength(run.start, point) &&
        meetsMinimumRunLength(point, run.end)) {
      nearest = { point, splitRun: run };
      nearestDistance = gap;
    }
  }
  return nearest;
}

export const GATE_WIDTHS = [40, 46, 58];

export function gateEndPoint(run, side, widthInches) {
  const post = run[side];
  const other = run[side === "start" ? "end" : "start"];
  const direction = { x: 2 * post.x - other.x, y: 2 * post.y - other.y };
  // Two 1-inch gaps plus the diameter of the two half-posts.
  return endpointAtLength(post, direction, widthInches + 2 + 2.375);
}

export function snapGatePost(run, side, widthInches, target, rotation = 0) {
  const hinge = run[side];
  const straight = gateEndPoint(run, side, widthInches);
  const dx = straight.x - hinge.x;
  const dy = straight.y - hinge.y;
  const tx = target.x - hinge.x;
  const ty = target.y - hinge.y;
  const angle = Math.atan2(dx * ty - dy * tx, dx * tx + dy * ty) + rotation;
  const forward = Math.cos(angle);
  const across = Math.sin(angle);
  if (forward >= Math.abs(across)) return straight;
  const turn = across < 0 ? -1 : 1;
  return { x: hinge.x - turn * dy, y: hinge.y + turn * dx };
}

export function gateLeaf(start, end, clearance = POST_MARKER_RADIUS + (POST_STROKE_WIDTH + GATE_STROKE_WIDTH) / 2) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  // Trim the leaf against the square post markers in its current direction,
  // allowing for both the post outline and the gate stroke.
  const fraction = Math.min(0.5, clearance / Math.max(Math.abs(dx), Math.abs(dy)));
  return {
    start: { x: start.x + dx * fraction, y: start.y + dy * fraction },
    end: { x: end.x - dx * fraction, y: end.y - dy * fraction },
  };
}

export function findRunAlignment(start, end, runs, unitsPerPixel) {
  const axis = start.y === end.y ? "x" : start.x === end.x ? "y" : null;
  if (!axis || start[axis] === end[axis]) return null;
  const across = axis === "x" ? "y" : "x";
  const direction = Math.sign(end[axis] - start[axis]);
  let nearest = null;
  let nearestGap = Infinity;
  let nearestCrossGap = Infinity;

  for (const run of runs) {
    for (const reference of [run.start, run.end]) {
      const gap = Math.abs(reference[axis] - end[axis]) / unitsPerPixel;
      const crossGap = Math.abs(reference[across] - end[across]) / unitsPerPixel;
      if (gap > 10 || crossGap > 512 ||
          gap > nearestGap || (gap === nearestGap && crossGap >= nearestCrossGap)) continue;

      const point = { ...end, [axis]: reference[axis] };
      const length = (point[axis] - start[axis]) * direction * GRID_INCHES / GRID_SIZE;
      if (length < MIN_RUN_INCHES || length > MAX_RUN_INCHES) continue;

      nearest = { point, reference };
      nearestGap = gap;
      nearestCrossGap = crossGap;
    }
  }
  return nearest;
}
