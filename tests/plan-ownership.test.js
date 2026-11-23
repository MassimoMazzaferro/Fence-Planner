import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const server = fileURLToPath(new URL("../server.js", import.meta.url));

async function createStorage(t) {
  const directory = await mkdtemp(join(tmpdir(), "fence-plan-ownership-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: "0",
    FENCE_SECURE_COOKIE: "0",
    FENCE_BIND_LEGACY_PLANS: "0",
    FENCE_DB_PATH: join(directory, "accounts.sqlite"),
    FENCE_PLANS_PATH: join(directory, "plans"),
  };
}

async function startServer(t, env) {
  const child = spawn(process.execPath, [server], { env, stdio: ["ignore", "pipe", "pipe"] });
  const closed = once(child, "close");
  async function stop() {
    child.kill();
    await closed;
  }
  t.after(stop);
  let output = "";
  child.stderr.on("data", (chunk) => { output += chunk.toString(); });
  const origin = await Promise.race([
    (async () => {
      let stdout = "";
      for await (const chunk of child.stdout) {
        stdout += chunk.toString();
        const address = stdout.match(/listening on (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
        if (address) return address;
      }
      await closed;
      throw new Error(`Server did not start. ${output}`);
    })(),
    closed.then(() => { throw new Error(`Server exited during startup. ${output}`); }),
  ]);
  return { origin, stop };
}

function assertStartupRejected(env, message) {
  const result = spawnSync(process.execPath, [server], { env, encoding: "utf8", timeout: 5000 });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, message);
}

test("the same database can reopen its plans after restart", { timeout: 10000 }, async (t) => {
  const env = await createStorage(t);
  const first = await startServer(t, env);
  const registration = await fetch(`${first.origin}/register`, {
    method: "POST",
    headers: { Origin: first.origin },
    body: new URLSearchParams({ username: "planner", password: "test-password" }),
    redirect: "manual",
  });
  assert.equal(registration.status, 303);
  const cookie = registration.headers.get("set-cookie").split(";")[0];
  const plan = {
    schemaVersion: 1,
    points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 100, y: 0 }],
    edges: [{ id: "e1", startPointId: "p1", endPointId: "p2", lengthInches: 96, heightInches: 72, fenceType: "chain-link" }],
    gates: [],
    calculatedMaterials: null,
  };
  const saved = await fetch(`${first.origin}/api/plans`, {
    method: "POST",
    headers: { Origin: first.origin, Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Backyard", plan }),
  });
  assert.equal(saved.status, 201);
  const path = saved.headers.get("location");
  await first.stop();

  const second = await startServer(t, env);
  const opened = await fetch(second.origin + path, { headers: { Cookie: cookie } });
  assert.equal(opened.status, 200);
  assert.deepEqual((await opened.json()).plan, plan);
});

test("a replacement database cannot start with an already bound plans directory", { timeout: 10000 }, async (t) => {
  const env = await createStorage(t);
  const { stop } = await startServer(t, env);
  await stop();
  const marker = join(env.FENCE_PLANS_PATH, ".database-id");
  const binding = await readFile(marker, "utf8");

  assertStartupRejected({
    ...env,
    FENCE_DB_PATH: `${env.FENCE_DB_PATH}.replacement`,
    FENCE_BIND_LEGACY_PLANS: "1",
  }, /Plans directory is bound to a different account database/);
  assert.equal(await readFile(marker, "utf8"), binding);
});

test("an existing unbound plans directory requires explicit pairing once", { timeout: 10000 }, async (t) => {
  const env = await createStorage(t);
  const legacyDirectory = join(env.FENCE_PLANS_PATH, "1");
  await mkdir(legacyDirectory, { recursive: true });
  const existingPlan = join(legacyDirectory, "00000000-0000-0000-0000-000000000001.json");
  const contents = JSON.stringify({ userId: 1, name: "Legacy snapshot" });
  await writeFile(existingPlan, contents);
  assertStartupRejected(env, /Plans directory is populated and unbound/);

  const paired = await startServer(t, { ...env, FENCE_BIND_LEGACY_PLANS: "1" });
  await paired.stop();
  await startServer(t, env);
  assert.equal(await readFile(existingPlan, "utf8"), contents);
});
