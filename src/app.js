import { distance, endpointAtLength, findRunAlignment, findRunJoin, gateEndPoint, gateLeaf, GATE_STROKE_WIDTH, GATE_WIDTHS, GRID_SIZE, inchesToFeetAndInches, MAX_RUN_INCHES, measureRun, meetsMinimumRunLength, MIN_RUN_INCHES, POST_MARKER_RADIUS, POST_STROKE_WIDTH, runLengthLabel, snapEndpoint, snapGatePost } from "./geometry.js";

import { calculateMaterials, DEFAULT_FENCE_HEIGHT, materialListRows, planPosts, pointKey } from "./materials.js";

import { gateSegments, restorePlanGeometry } from "./plan-geometry.js";
import { preparePrintLayout } from "./print-layout.js";

const canvas = document.querySelector("#canvas");
const drawing = document.querySelector("#drawing");
const gridSurface = document.querySelector("#grid-surface");
const dialog = document.querySelector("#length-dialog");
const form = document.querySelector("#length-form");
const feetInput = document.querySelector("#feet");
const inchesInput = document.querySelector("#inches");
const deleteRun = document.querySelector("#delete-run");

const runControls = document.querySelector("#run-controls");
const runHeight = document.querySelector("#run-height");
const materialsHeading = document.querySelector("#materials-heading");
const materialsEmpty = document.querySelector("#materials-empty");
const materialsTable = document.querySelector("#materials-table");
const materialRows = document.querySelector("#material-rows");
const addGate = document.querySelector("#add-gate");
const gateDialog = document.querySelector("#gate-dialog");
const gateWidth = document.querySelector("#gate-width");

const runs = [];
const gates = [];
let selectedPost = null;

runHeight.addEventListener("change", () => {
  if (!selectedRun) return;
  selectedRun.heightInches = Number(runHeight.value);
  renderRuns();
});

addGate.addEventListener("click", () => {
  if (selectedPost) gateDialog.showModal();
});
document.querySelector("#cancel-gate").addEventListener("click", () => gateDialog.close());
document.querySelector("#gate-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const widthInches = Number(gateWidth.value);
  if (!selectedPost || !GATE_WIDTHS.includes(widthInches)) return;
  const { run, side } = selectedPost;
  gates.push({ run, side, widthInches, end: gateEndPoint(run, side, widthInches) });
  selectedPost = null;
  selectedRun = null;
  gateDialog.close();
  renderRuns();
});

const view = { x: -200, y: -200, width: 400, height: 400 };
let canvasWidth = 0;
let selectedRun = null;
let gesture = null;

function resizeCanvas() {
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const unitsPerPixel = canvasWidth ? view.width / canvasWidth : 4 * GRID_SIZE / Math.min(bounds.width, bounds.height);
  const centerX = view.x + view.width / 2;
  const centerY = view.y + view.height / 2;
  canvasWidth = bounds.width;
  view.width = bounds.width * unitsPerPixel;
  view.height = bounds.height * unitsPerPixel;
  view.x = centerX - view.width / 2;
  view.y = centerY - view.height / 2;
  renderView();
}

function renderView() {
  canvas.setAttribute("viewBox", `${view.x} ${view.y} ${view.width} ${view.height}`);
  for (const [attribute, value] of Object.entries(view)) gridSurface.setAttribute(attribute, value);
}

function pointerPosition(event) {
  const bounds = canvas.getBoundingClientRect();
  return {
    x: view.x + (event.clientX - bounds.left) / bounds.width * view.width,
    y: view.y + (event.clientY - bounds.top) / bounds.height * view.height,
  };
}

function runMarkup(run, index) {
  const { start, end } = run;
  const coordinates = `x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}"`;
  const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const selected = run === selectedRun;
  const labelAttributes = selected
    ? 'data-edit-length role="button" tabindex="0" aria-label="Edit selected run length"' : "";
  return `<line class="run${selected ? " selected" : ""}" ${coordinates} />
    <line class="run-hit" data-run="${index}" ${coordinates} />
    <text class="run-label${selected ? " editable" : ""}" ${labelAttributes}
      x="${midpoint.x}" y="${midpoint.y - 12}">${runLengthLabel(run)}</text>`;
}

export function prepareCurrentPrintLayout() {
  return preparePrintLayout(runs, gateSegments(gates));
}

function moveRunEndpoint(run, side, point) {
  const dx = point.x - run[side].x;
  const dy = point.y - run[side].y;
  run[side] = point;
  for (const gate of gates) {
    if (gate.run !== run || gate.side !== side) continue;
    gate.end.x += dx;
    gate.end.y += dy;
  }
}

function postMarkup(segments) {
  const selectedKey = selectedPost && pointKey(selectedPost.run[selectedPost.side]);
  return planPosts(runs, segments).posts.map(({ point, terminal }) => {
    const { x, y } = point;
    if (!terminal) return `<circle class="post post-line" cx="${x}" cy="${y}" r="${POST_MARKER_RADIUS}" />`;
    const selected = selectedKey === pointKey(point) ? " selected-post" : "";
    return `<rect class="post post-terminal${selected}" stroke-width="${POST_STROKE_WIDTH}" x="${x - POST_MARKER_RADIUS}" y="${y - POST_MARKER_RADIUS}" width="${2 * POST_MARKER_RADIUS}" height="${2 * POST_MARKER_RADIUS}" />`;
  }).join("");
}

function gateMarkup(segment, index) {
  const { start, end } = gateLeaf(segment.start, segment.end);
  const coordinates = `x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}"`;
  return `<line class="gate" stroke-width="${GATE_STROKE_WIDTH}" ${coordinates} />
    <line class="gate-hit" data-gate="${index}" ${coordinates} />
    <text class="run-label" x="${(start.x + end.x) / 2}" y="${(start.y + end.y) / 2 - 12}">Gate ${segment.widthInches}″</text>`;
}

function renderMaterials(segments) {
  materialsHeading.textContent = selectedRun ? "Selected run materials" : "Plan materials";
  materialsEmpty.hidden = runs.length > 0;
  materialsTable.hidden = runs.length === 0;
  const quantities = calculateMaterials(runs, segments, selectedRun);
  materialRows.innerHTML = materialListRows(quantities)
    .map(([label, quantity]) => `<tr><th scope="row">${label}</th><td>${quantity}</td></tr>`).join("");
}

function renderRuns() {
  savePlanButton.disabled = runs.length === 0;
  runControls.hidden = !selectedRun;
  addGate.hidden = !selectedPost;
  if (selectedRun) runHeight.value = selectedRun.heightInches ?? DEFAULT_FENCE_HEIGHT;
  const segments = gateSegments(gates);
  drawing.innerHTML = runs.map(runMarkup).join("") + segments.map(gateMarkup).join("") + postMarkup(segments);
  renderMaterials(segments);
  if (gesture?.type === "draw") {
    const { start, end, cursor, join, alignment } = gesture;
    const offset = 16 * view.width / canvasWidth;
    const nearRight = cursor.x > view.x + view.width - offset * 7;
    const labelX = cursor.x + (nearRight ? -offset : offset);
    const labelY = cursor.y < view.y + offset * 2 ? cursor.y + offset * 2 : cursor.y - offset;
    const marker = join
      ? `<circle class="join-preview" cx="${end.x}" cy="${end.y}" r="${Math.max(POST_MARKER_RADIUS + 3, offset / 2)}" />`
      : "";
    const guide = alignment
      ? `<line class="alignment-guide" x1="${end.x}" y1="${end.y}" x2="${alignment.reference.x}" y2="${alignment.reference.y}" />`
      : "";
    drawing.insertAdjacentHTML("beforeend", `${guide}${marker}<line class="run preview" x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" />
      <text class="live-length" font-size="${offset}" stroke-width="${4 * view.width / canvasWidth}" text-anchor="${nearRight ? "end" : "start"}" x="${labelX}" y="${labelY}">${runLengthLabel(gesture)}</text>`);
  }
}

function findDrawStart(cursor) {
  let nearest = null;
  let gap = 12 * view.width / canvasWidth;
  for (const run of runs) {
    // Leave a selectable middle even when a run appears very short on screen.
    const endpointRadius = distance(run.start, run.end) / 4;
    for (const side of ["start", "end"]) {
      const point = run[side];
      const separation = distance(cursor, point);
      const onMarker = Math.abs(cursor.x - point.x) <= POST_MARKER_RADIUS &&
        Math.abs(cursor.y - point.y) <= POST_MARKER_RADIUS;
      if ((separation <= gap || onMarker) && separation <= endpointRadius &&
          (!nearest || separation < gap)) {
        nearest = { point, run, side };
        gap = separation;
      }
    }
  }
  for (const { end: point } of gates) {
    const separation = distance(cursor, point);
    if (separation <= gap || (!nearest && Math.abs(cursor.x - point.x) <= POST_MARKER_RADIUS &&
        Math.abs(cursor.y - point.y) <= POST_MARKER_RADIUS)) {
      nearest = { point, run: runs.find((run) => run.start === point || run.end === point) };
      gap = separation;
    }
  }
  return nearest;
}

canvas.addEventListener("contextmenu", (event) => event.preventDefault());

canvas.addEventListener("pointerdown", (event) => {
  if (gesture || (event.button !== 0 && event.button !== 2)) return;
  const cursor = pointerPosition(event);
  const origin = event.button === 0 ? findDrawStart(cursor) : null;
  const index = event.target.closest("[data-run]")?.dataset.run;
  const gateIndex = event.target.closest("[data-gate]")?.dataset.gate;

  if (event.button === 2) {
    gesture = { type: "pan", clientX: event.clientX, clientY: event.clientY, x: view.x, y: view.y };
    canvas.classList.add("panning");
  } else if (event.target.closest("[data-edit-length]")) {
    return;
  } else if (gateIndex !== undefined && (!origin ||
      Math.max(Math.abs(cursor.x - origin.point.x), Math.abs(cursor.y - origin.point.y)) >
        POST_MARKER_RADIUS + POST_STROKE_WIDTH / 2)) {
    const gate = gates[Number(gateIndex)];
    const hinge = gate.run[gate.side];
    selectedPost = null;
    selectedRun = null;
    gesture = {
      type: "swing", gate, hinge, originalEnd: { ...gate.end },
      pointerAngle: Math.atan2(cursor.y - hinge.y, cursor.x - hinge.x),
    };
  } else if (index !== undefined && !origin) {
    selectedPost = null;
    selectedRun = runs[Number(index)];
    gesture = { type: "move", start: cursor, originalStart: selectedRun.start, originalEnd: selectedRun.end };
  } else {
    selectedRun = null;
    selectedPost = null;
    const start = origin?.point ?? cursor;
    gesture = { type: "draw", start, end: start, cursor, origin, pressPoint: cursor };
  }
  gesture.pointerId = event.pointerId;
  gesture.button = event.button;
  canvas.setPointerCapture(event.pointerId);
  if (gesture.type !== "pan") renderRuns();
});

function updateGesture(event) {
  if (gesture.type === "pan") {
    const scale = view.width / canvasWidth;
    view.x = gesture.x - (event.clientX - gesture.clientX) * scale;
    view.y = gesture.y - (event.clientY - gesture.clientY) * scale;
    renderView();
    return;
  }

  const point = pointerPosition(event);
  if (gesture.type === "draw") {
    gesture.cursor = point;
    const unitsPerPixel = view.width / canvasWidth;
    const endpoint = snapEndpoint(gesture.start, point);
    gesture.join = findRunJoin(gesture.start, point, runs, 12 * unitsPerPixel, gates.map(({ end }) => end));
    gesture.alignment = gesture.join ? null : findRunAlignment(gesture.start, endpoint, runs, unitsPerPixel);
    gesture.end = gesture.join?.point ?? gesture.alignment?.point ?? endpoint;
  } else if (gesture.type === "swing") {
    const { gate, hinge } = gesture;
    if (distance(point, hinge) < 1) return;
    const pointerAngle = Math.atan2(point.y - hinge.y, point.x - hinge.x);
    const position = snapGatePost(gate.run, gate.side, gate.widthInches,
      gesture.originalEnd, pointerAngle - gesture.pointerAngle);
    Object.assign(gate.end, position);
  } else {
    const dx = point.x - gesture.start.x;
    const dy = point.y - gesture.start.y;
    moveRunEndpoint(selectedRun, "start", dx || dy
      ? { x: gesture.originalStart.x + dx, y: gesture.originalStart.y + dy }
      : gesture.originalStart);
    moveRunEndpoint(selectedRun, "end", dx || dy
      ? { x: gesture.originalEnd.x + dx, y: gesture.originalEnd.y + dy }
      : gesture.originalEnd);
  }
}

canvas.addEventListener("pointermove", (event) => {
  if (gesture?.pointerId !== event.pointerId) return;
  updateGesture(event);
  if (gesture.type !== "pan") renderRuns();
});

canvas.addEventListener("pointerup", (event) => {
  if (gesture?.pointerId !== event.pointerId || gesture.button !== event.button) return;
  updateGesture(event);
  if (gesture.type === "draw" && gesture.origin &&
      distance(gesture.pressPoint, gesture.cursor) < 3 * view.width / canvasWidth) {
    const { point, run, side } = gesture.origin;
    selectedRun = run ?? null;
    const endpoint = planPosts(runs, gateSegments(gates)).endpoints.get(pointKey(point));
    if (side && endpoint?.directions.length === 1 && !endpoint.gate) selectedPost = { run, side };
  } else if (gesture.type === "draw" && meetsMinimumRunLength(gesture.start, gesture.end)) {
    const { start, end, join } = gesture;
    if (join?.splitRun) {
      const run = join.splitRun;
      const first = { ...run, end };
      const second = { ...run, start: end };
      runs.splice(runs.indexOf(run), 1, first, second);
      for (const gate of gates) {
        if (gate.run === run) gate.run = gate.side === "start" ? first : second;
      }
    }
    runs.push({ start, end, heightInches: DEFAULT_FENCE_HEIGHT });
  }
  gesture = null;
  canvas.classList.remove("panning");
  renderRuns();
});

canvas.addEventListener("lostpointercapture", (event) => {
  if (gesture?.pointerId !== event.pointerId) return;
  if (gesture.type === "move") {
    moveRunEndpoint(selectedRun, "start", gesture.originalStart);
    moveRunEndpoint(selectedRun, "end", gesture.originalEnd);
  }
  if (gesture.type === "swing") Object.assign(gesture.gate.end, gesture.originalEnd);
  gesture = null;
  canvas.classList.remove("panning");
  renderRuns();
});

canvas.addEventListener("wheel", (event) => {
  event.preventDefault();
  if (gesture || !event.deltaY) return;
  const cursor = pointerPosition(event);
  const factor = event.deltaY < 0 ? 0.85 : 1 / 0.85;
  // Allow a loaded plan or a very wide window to zoom in from beyond the normal limit.
  const width = factor < 1 ? Math.min(view.width, Math.max(160, view.width * factor))
    : Math.max(view.width, Math.min(4000, view.width * factor));
  const scale = width / view.width;
  view.x = cursor.x - (cursor.x - view.x) * scale;
  view.y = cursor.y - (cursor.y - view.y) * scale;
  view.width = width;
  view.height *= scale;
  renderView();
}, { passive: false });

function openLengthEditor() {
  const { feet, inches } = inchesToFeetAndInches(measureRun(selectedRun.start, selectedRun.end));
  feetInput.value = feet;
  inchesInput.value = inches;
  inchesInput.setCustomValidity("");
  dialog.showModal();
  feetInput.select();
}

canvas.addEventListener("click", (event) => {
  if (event.target.closest("[data-edit-length]") && selectedRun) openLengthEditor();
});
canvas.addEventListener("keydown", (event) => {
  if ((event.key === "Enter" || event.key === " ") && event.target.closest("[data-edit-length]") && selectedRun) {
    event.preventDefault();
    openLengthEditor();
  }
});

deleteRun.addEventListener("click", () => {
  if (!selectedRun || gesture) return;
  runs.splice(runs.indexOf(selectedRun), 1);
  for (let i = gates.length - 1; i >= 0; i--) {
    if (gates[i].run === selectedRun) gates.splice(i, 1);
  }
  selectedRun = null;
  selectedPost = null;
  renderRuns();
});

form.addEventListener("input", () => {
  if (Number(inchesInput.value) > 11) inchesInput.value = 11;
  inchesInput.setCustomValidity("");
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!selectedRun) return;
  const inches = Number(feetInput.value) * 12 + Number(inchesInput.value);
  if (inches < MIN_RUN_INCHES || inches > MAX_RUN_INCHES) {
    inchesInput.setCustomValidity("Enter a length from 1 to 250 feet.");
    inchesInput.reportValidity();
    return;
  }
  moveRunEndpoint(selectedRun, "end", endpointAtLength(selectedRun.start, selectedRun.end, inches));
  dialog.close();
  renderRuns();
  drawing.querySelector("[data-edit-length]")?.focus();
});

document.querySelector("#cancel-length").addEventListener("click", () => dialog.close());
const savePlanButton = document.querySelector("#save-plan");
const plansDialog = document.querySelector("#plans-dialog");
const plansHeading = document.querySelector("#plans-heading");
const plansStatus = document.querySelector("#plans-status");
const savePlanForm = document.querySelector("#save-plan-form");
const planName = document.querySelector("#plan-name");
const confirmSave = document.querySelector("#confirm-save");
const savedPlans = document.querySelector("#saved-plans");
const closePlans = document.querySelector("#close-plans");
const planNotice = document.querySelector("#plan-notice");
let planRequestPending = false;

function serializePlan() {
  const pointIds = new Map();
  function pointId(point) {
    if (!pointIds.has(point)) pointIds.set(point, `p${pointIds.size + 1}`);
    return pointIds.get(point);
  }

  const edges = runs.map((run, index) => ({
    id: `e${index + 1}`,
    startPointId: pointId(run.start),
    endPointId: pointId(run.end),
    lengthInches: measureRun(run.start, run.end),
    heightInches: run.heightInches ?? DEFAULT_FENCE_HEIGHT,
    fenceType: "chain-link",
  }));
  const savedGates = gates.map(({ run, side, widthInches, end }) => ({
    edgeId: edges[runs.indexOf(run)].id,
    side,
    widthInches,
    endPointId: pointId(end),
  }));
  const points = Array.from(pointIds, ([{ x, y }, id]) => ({ id, x, y }));
  return { schemaVersion: 1, points, edges, gates: savedGates, calculatedMaterials: null };
}

function restorePlan(plan) {
  const restored = restorePlanGeometry(plan);
  runs.splice(0, runs.length, ...restored.runs);
  gates.splice(0, gates.length, ...restored.gates);
  selectedRun = null;
  selectedPost = null;
  const coordinates = [...runs.flatMap(({ start, end }) => [start, end]), ...gates.map(({ end }) => end)];
  const xs = coordinates.map((point) => point.x);
  const ys = coordinates.map((point) => point.y);
  const left = Math.min(...xs) - 28;
  const top = Math.min(...ys) - 28;
  const width = Math.max(...xs) + 28 - left;
  const height = Math.max(...ys) + 28 - top;
  const aspect = view.width / view.height;
  view.width = Math.max(160, width, height * aspect);
  view.height = view.width / aspect;
  view.x = left + (width - view.width) / 2;
  view.y = top + (height - view.height) / 2;
  renderView();
  renderRuns();
}

async function requestPlan(path, options) {
  const response = await fetch(path, options);
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error ?? "The plan request failed. Please try again.");
  return result;
}

async function runPlanRequest(action) {
  if (planRequestPending) return;
  planRequestPending = true;
  confirmSave.disabled = true;
  closePlans.disabled = true;
  try {
    await action();
  } catch (error) {
    plansStatus.textContent = error.message;
  } finally {
    planRequestPending = false;
    confirmSave.disabled = false;
    closePlans.disabled = false;
  }
}

function showPlansDialog(heading, saving = false) {
  planNotice.textContent = "";
  plansHeading.textContent = heading;
  plansStatus.textContent = saving ? "" : "Loading saved plans…";
  savePlanForm.hidden = !saving;
  savedPlans.hidden = saving;
  savedPlans.replaceChildren();
  plansDialog.showModal();
}

savePlanButton.addEventListener("click", () => {
  showPlansDialog("Save plan", true);
  planName.focus();
  planName.select();
});

savePlanForm.addEventListener("submit", (event) => {
  event.preventDefault();
  runPlanRequest(async () => {
    plansStatus.textContent = "Saving…";
    const record = await requestPlan("/api/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: planName.value, plan: serializePlan() }),
    });
    plansDialog.close();
    planNotice.textContent = `Saved “${record.name}”.`;
  });
});

async function openSavedPlan(plan) {
  plansStatus.textContent = "Opening plan…";
  const record = await requestPlan(`/api/plans/${encodeURIComponent(plan.id)}`);
  restorePlan(record.plan);
  planName.value = record.name;
  plansDialog.close();
  planNotice.textContent = `Opened “${record.name}”.`;
}

async function downloadSavedPlan(plan) {
  plansStatus.textContent = "Creating PDF…";
  const response = await fetch(`/api/plans/${encodeURIComponent(plan.id)}/pdf`);
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error ?? "The PDF download failed. Please try again.");
  }

  const filename = response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/i)?.[1];
  const blobUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = filename ?? "fence-plan.pdf";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  plansDialog.close();
  planNotice.textContent = `PDF download started for “${plan.name}”.`;
}

async function emailSavedPlan(plan) {
  plansStatus.textContent = "Sending PDF to supplier…";
  const result = await requestPlan(`/api/plans/${encodeURIComponent(plan.id)}/email`, { method: "POST" });
  plansDialog.close();
  planNotice.textContent = result.message;
}

function chooseSavedPlan(heading, prompt, action) {
  showPlansDialog(heading);
  runPlanRequest(async () => {
    const plans = await requestPlan("/api/plans");
    plansStatus.textContent = plans.length ? prompt : "You have no saved plans yet. Save a plan first.";
    for (const plan of plans) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button secondary";
      button.textContent = `${plan.name} · ${new Date(plan.createdAt).toLocaleString()}`;
      button.addEventListener("click", () => runPlanRequest(() => action(plan)));
      item.append(button);
      savedPlans.append(item);
    }
  });
}

document.querySelector("#open-plans").addEventListener("click", () => {
  chooseSavedPlan("Open saved plan", "Opening a saved plan replaces the current canvas.", openSavedPlan);
});

document.querySelector("#download-plans").addEventListener("click", () => {
  chooseSavedPlan("Download PDF", "Choose a saved plan to download.", downloadSavedPlan);
});

document.querySelector("#email-plans").addEventListener("click", () => {
  chooseSavedPlan("Email PDF to supplier", "Choose a saved plan to send to the supplier.", emailSavedPlan);
});

closePlans.addEventListener("click", () => plansDialog.close());
plansDialog.addEventListener("cancel", (event) => {
  if (planRequestPending) event.preventDefault();
});

window.addEventListener("resize", resizeCanvas);
resizeCanvas();
