import { randomUUID } from "node:crypto";
import { link, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { sendSupplierPlan, supplierEmailConfig } from "./plan-email.js";
import { generatePlanPdf } from "./plan-pdf.js";
import { GATE_WIDTHS } from "./src/geometry.js";
import { FENCE_HEIGHTS } from "./src/materials.js";

const planId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const documentId = /^[a-zA-Z0-9_-]{1,32}$/;

export async function bindPlanDirectory(directory, databaseId, bindLegacy) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const marker = join(directory, ".database-id");
  const expected = `${databaseId}\n`;
  let binding;
  try {
    binding = await readFile(marker, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  if (binding === undefined) {
    if (!bindLegacy && (await readdir(directory)).length) {
      throw new Error("Plans directory is populated and unbound. Verify the account database and see FENCE_BIND_LEGACY_PLANS in README.md.");
    }
    const temporary = join(directory, `.database-id-${randomUUID()}.tmp`);
    await writeFile(temporary, expected, { flag: "wx", mode: 0o600 });
    try {
      // Publish the complete marker atomically without replacing an existing binding.
      await link(temporary, marker);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    } finally {
      await rm(temporary, { force: true });
    }
    binding = await readFile(marker, "utf8");
  }

  if (binding !== expected) throw new Error("Plans directory is bound to a different account database.");
}

function validPlan(plan) {
  if (plan?.schemaVersion !== 1 || !Array.isArray(plan.points) ||
      !Array.isArray(plan.edges) || plan.edges.length === 0 || plan.edges.length > 1000 ||
      !Array.isArray(plan.gates) || plan.gates.length > plan.edges.length * 2 ||
      plan.points.length > plan.edges.length * 2 + plan.gates.length ||
      plan.calculatedMaterials !== null) return false;

  const points = new Set();
  for (const point of plan.points) {
    if (typeof point?.id !== "string" || !documentId.test(point.id) || points.has(point.id) ||
        !Number.isFinite(point.x) || !Number.isFinite(point.y) ||
        Math.abs(point.x) > 1e9 || Math.abs(point.y) > 1e9) return false;
    points.add(point.id);
  }

  const edges = new Map();
  for (const edge of plan.edges) {
    if (typeof edge?.id !== "string" || !documentId.test(edge.id) || edges.has(edge.id) ||
        !points.has(edge.startPointId) || !points.has(edge.endPointId) ||
        edge.startPointId === edge.endPointId ||
        !Number.isInteger(edge.lengthInches) || edge.lengthInches < 0 || edge.lengthInches > 3000 ||
        (edge.heightInches !== null && !FENCE_HEIGHTS.includes(edge.heightInches)) ||
        (edge.fenceType !== null && edge.fenceType !== "chain-link")) return false;
    edges.set(edge.id, edge);
  }
  const gateStarts = new Set();
  for (const gate of plan.gates) {
    const edge = edges.get(gate?.edgeId);
    if (!edge || (gate.side !== "start" && gate.side !== "end") ||
        !GATE_WIDTHS.includes(gate.widthInches) || !points.has(gate.endPointId) ||
        (gate.swingAngle !== undefined &&
          (!Number.isFinite(gate.swingAngle) || Math.abs(gate.swingAngle) > Math.PI)) ||
        gate.endPointId === edge.startPointId || gate.endPointId === edge.endPointId) return false;
    const startPointId = gate.side === "start" ? edge.startPointId : edge.endPointId;
    if (gateStarts.has(startPointId)) return false;
    gateStarts.add(startPointId);
  }
  return true;
}

function json(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

async function readPlan(directory, id, userId) {
  if (!planId.test(id)) return null;
  try {
    const record = JSON.parse(await readFile(join(directory, id + ".json"), "utf8"));
    return record.userId === userId && record.id === id ? record : null;
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function savePlan(req, res, directory, userId) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json") {
    return json(res, 415, { error: "Send the plan as JSON." });
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 512 * 1024) {
      req.resume();
      return json(res, 413, { error: "This plan is too large to save." });
    }
    chunks.push(chunk);
  }

  let submission;
  try {
    submission = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return json(res, 400, { error: "Invalid plan JSON." });
  }
  const name = typeof submission?.name === "string" ? submission.name.trim() : "";
  const plan = submission?.plan;
  if (!name || name.length > 100) {
    return json(res, 400, { error: "Enter a plan name of 1–100 characters." });
  }
  if (!validPlan(plan)) {
    return json(res, 400, { error: "A plan needs 1–1,000 valid runs of up to 250 feet each." });
  }

  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const record = {
    id, userId, name, createdAt,
    plan: {
      schemaVersion: 1,
      points: plan.points.map(({ id, x, y }) => ({ id, x, y })),
      edges: plan.edges.map(({ id, startPointId, endPointId, lengthInches, heightInches, fenceType }) => ({
        id, startPointId, endPointId, lengthInches, heightInches, fenceType,
      })),
      gates: plan.gates.map(({ edgeId, side, widthInches, endPointId, swingAngle }) => ({
        edgeId, side, widthInches, endPointId, swingAngle,
      })),
      calculatedMaterials: null,
    },
  };
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = join(directory, id + ".tmp");
  try {
    await writeFile(temporary, JSON.stringify(record, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    await rename(temporary, join(directory, id + ".json"));
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  res.setHeader("Location", "/api/plans/" + id);
  json(res, 201, { id, name, createdAt });
}

export async function handlePlans(req, res, path, userId, root, expectedOrigin) {
  if (!userId) return json(res, 401, { error: "Sign in to access saved plans." });

  const directory = join(root, String(userId));
  if (req.method === "POST" && path === "/api/plans") {
    if (req.headers.origin !== expectedOrigin) return json(res, 403, { error: "Invalid request origin." });
    return savePlan(req, res, directory, userId);
  }
  if (req.method === "GET" && path === "/api/plans") {
    let files;
    try {
      files = await readdir(directory);
    } catch (error) {
      if (error.code === "ENOENT") return json(res, 200, []);
      throw error;
    }
    const summaries = [];
    for (const file of files) {
      if (!file.endsWith(".json")) continue;
      const record = await readPlan(directory, file.slice(0, -5), userId);
      if (record) summaries.push({ id: record.id, name: record.name, createdAt: record.createdAt });
    }
    summaries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return json(res, 200, summaries);
  }
  const email = req.method === "POST" && path.endsWith("/email");
  if ((req.method === "GET" || email) && path.startsWith("/api/plans/")) {
    if (email && req.headers.origin !== expectedOrigin) {
      return json(res, 403, { error: "Invalid request origin." });
    }
    const download = req.method === "GET" && path.endsWith("/pdf");
    const suffix = email ? "/email" : download ? "/pdf" : "";
    const id = path.slice("/api/plans/".length, path.length - suffix.length);
    const record = await readPlan(directory, id, userId);
    if (!record) return json(res, 404, { error: "Plan not found." });
    if (!download && !email) return json(res, 200, record);

    const config = email ? supplierEmailConfig() : null;
    if (email && !config) return json(res, 503, { error: "Supplier email is not configured on this server." });

    const { bytes, warning } = await generatePlanPdf(record);
    if (warning) return json(res, 422, { error: warning });
    const basename = record.name.normalize("NFKD").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
    const filename = (basename || "fence-plan") + ".pdf";

    if (email) {
      try {
        await sendSupplierPlan(config, { name: record.name, filename, bytes });
      } catch {
        return json(res, 502, { error: "The email provider did not confirm sending the plan." });
      }
      return json(res, 202, { message: "The email provider accepted the plan for delivery to the supplier." });
    }

    res.writeHead(200, {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": bytes.length,
    });
    return res.end(bytes);
  }
  json(res, 404, { error: "Route not found." });
}
