import { endpointAtLength, MAX_RUN_INCHES, measureRun, snapGatePost } from "./geometry.js";
import { DEFAULT_FENCE_HEIGHT } from "./materials.js";

export function gateSegments(gates) {
  return gates.map(({ run, side, end, widthInches }) => ({
    start: run[side], end, widthInches, heightInches: run.heightInches,
  }));
}

export function restorePlanGeometry(plan) {
  const points = new Map(plan.points.map(({ id, x, y }) => [id, { x, y }]));
  const restoredRuns = plan.edges.map((edge) => {
    const start = points.get(edge.startPointId);
    let end = points.get(edge.endPointId);
    const drawnLength = measureRun(start, end);
    // Older plans stored entered dimensions independently of their drawing.
    const length = edge.lengthInches || Math.max(1, Math.min(MAX_RUN_INCHES, drawnLength));
    if (drawnLength !== length) end = endpointAtLength(start, end, length);
    return { start, end, heightInches: edge.heightInches ?? DEFAULT_FENCE_HEIGHT };
  });

  const runsById = new Map(plan.edges.map(({ id }, index) => [id, restoredRuns[index]]));
  // Older plans can store a free angle in the post position or in swingAngle.
  const restoredGates = plan.gates.map(({ edgeId, side, widthInches, endPointId, swingAngle }) => {
    const run = runsById.get(edgeId);
    const end = points.get(endPointId);
    return { gate: { run, side, widthInches, end }, position: snapGatePost(run, side, widthInches, end, swingAngle) };
  });
  for (const { gate, position } of restoredGates) Object.assign(gate.end, position);
  return { runs: restoredRuns, gates: restoredGates.map(({ gate }) => gate) };
}
