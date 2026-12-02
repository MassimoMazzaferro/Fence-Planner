import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { handlePlans } from "../plan-files.js";

test("sending an owned plan uses the configured supplier and reuses the PDF", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "fence-plan-email-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const origin = "http://127.0.0.1:5173";
  const id = "00000000-0000-0000-0000-000000000001";
  const record = {
    id, userId: 1, name: "Backyard",
    plan: {
      points: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 100, y: 0 }],
      edges: [{ id: "e", startPointId: "a", endPointId: "b", lengthInches: 96 }],
      gates: [],
    },
  };
  await mkdir(join(root, "1"));
  await writeFile(join(root, "1", id + ".json"), JSON.stringify(record));

  async function send(userId = 1, requestOrigin = origin) {
    const res = {
      writeHead(status) { this.status = status; },
      end(data) { this.body = JSON.parse(data); },
    };
    const req = { method: "POST", headers: { origin: requestOrigin }, body: { to: "other@example.com" } };
    await handlePlans(req, res, `/api/plans/${id}/email`, userId, root, origin);
    return res;
  }

  const config = {
    RESEND_API_KEY: "",
    FENCE_EMAIL_FROM: "planner@example.com",
    FENCE_SUPPLIER_EMAIL: "supplier@example.com",
  };
  for (const [key, value] of Object.entries(config)) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    process.env[key] = value;
  }
  let providerStatus = 200;
  const provider = t.mock.method(globalThis, "fetch", async () =>
    Response.json(providerStatus === 200 ? { id: "example-id" } : { message: "provider detail" },
      { status: providerStatus }));

  assert.equal((await send(null)).status, 401);
  assert.equal((await send(2)).status, 404);
  assert.equal((await send(1, "https://elsewhere.example")).status, 403);
  assert.equal((await send()).status, 503);
  assert.equal(provider.mock.callCount(), 0);

  process.env.RESEND_API_KEY = "test-secret";
  const sent = await send();
  assert.equal(sent.status, 202);
  assert.match(sent.body.message, /accepted/);
  const [url, options] = provider.mock.calls[0].arguments;
  assert.equal(url, "https://api.resend.com/emails");
  assert.equal(options.headers.Authorization, "Bearer test-secret");
  const payload = JSON.parse(options.body);
  assert.deepEqual(payload.to, ["supplier@example.com"]);
  assert.equal(payload.from, "planner@example.com");
  assert.equal(payload.attachments[0].filename, "Backyard.pdf");
  const pdf = Buffer.from(payload.attachments[0].content, "base64").toString("latin1");
  assert.match(pdf, /^%PDF-/);
  assert.equal(pdf.match(/\/Type \/Page\b/g)?.length, 2);

  providerStatus = 400;
  const failed = await send();
  assert.equal(failed.status, 502);
  assert.match(failed.body.error, /did not confirm/);
  assert.doesNotMatch(failed.body.error, /provider detail|test-secret/);

  record.plan.edges = Array.from({ length: 8 }, (_, i) => ({ ...record.plan.edges[0], id: `e${i}` }));
  await writeFile(join(root, "1", id + ".json"), JSON.stringify(record));
  assert.equal((await send()).status, 422);
  assert.equal(provider.mock.callCount(), 2);
});
