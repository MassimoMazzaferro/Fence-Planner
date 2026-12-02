import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { bindPlanDirectory, handlePlans } from "./plan-files.js";

const deriveKey = promisify(scrypt);
const databasePath = resolve(process.env.FENCE_DB_PATH ?? "data/accounts.sqlite");
const planDirectory = resolve(process.env.FENCE_PLANS_PATH ?? resolve(dirname(databasePath), "plans"));
mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 });
const db = new DatabaseSync(databasePath);
db.exec(`
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_expiration ON sessions(expires_at);
  CREATE TABLE IF NOT EXISTS plan_storage_identity (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    database_id TEXT NOT NULL
  );
`);
db.prepare("INSERT OR IGNORE INTO plan_storage_identity VALUES (1, ?)").run(randomUUID());
const { database_id: databaseId } = db.prepare("SELECT database_id FROM plan_storage_identity WHERE singleton = 1").get();
await bindPlanDirectory(planDirectory, databaseId, process.env.FENCE_BIND_LEGACY_PLANS === "1");

const read = (file) => readFileSync(new URL(file, import.meta.url));
const landing = read("./landing.html").toString();
const planner = read("./index.html");
const assets = new Map([
  ["/landing.css", ["text/css", read("./landing.css")]],
  ["/styles.css", ["text/css", read("./styles.css")]],
  ["/src/app.js", ["text/javascript", read("./src/app.js")]],
  ["/src/materials.js", ["text/javascript", read("./src/materials.js")]],
  ["/src/geometry.js", ["text/javascript", read("./src/geometry.js")]],
  ["/src/print-layout.js", ["text/javascript", read("./src/print-layout.js")]],
  ["/src/plan-geometry.js", ["text/javascript", read("./src/plan-geometry.js")]],
]);

const secure = process.env.FENCE_SECURE_COOKIE === "1";
const sessionSeconds = 7 * 24 * 60 * 60;
const cookie = (token, age) =>
  `fence_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? "; Secure" : ""}`;
const tokenHash = (token) => createHash("sha256").update(token).digest("hex");
const usernamePattern = /^[a-zA-Z0-9_]{3,32}$/;
const dummySalt = randomBytes(16).toString("hex");
const dummyHash = randomBytes(64);
const authRoutes = new Set(["/", "/register"]);

function accountPage(res, register, status = 200, error = "") {
  const fields = {
    heading: register ? "Create account" : "Sign in",
    action: register ? "/register" : "/",
    autocomplete: register ? "new-password" : "current-password",
    hint: register ? 'aria-describedby="username-hint"' : "",
    requirements: register
      ? '<span class="hint" id="username-hint">3–32 letters, numbers, or underscores.</span>' : "",
    passwordHint: register ? 'minlength="12" aria-describedby="password-hint"' : "",
    passwordRequirements: register
      ? '<span class="hint" id="password-hint">Use at least 12 characters.</span>' : "",
    prompt: register ? "Already have an account?" : "New to Fence Planner?",
    alternatePath: register ? "/" : "/register",
    alternateLabel: register ? "Sign in" : "Create an account",
    error: error ? `<p class="error" role="alert">${error}</p>` : "",
  };
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8" });
  res.end(landing.replace(/{{(\w+)}}/g, (_, field) => fields[field]));
}

function redirect(res, location, sessionCookie) {
  if (sessionCookie) res.setHeader("Set-Cookie", sessionCookie);
  res.writeHead(303, { Location: location });
  res.end();
}

function getSession(req) {
  const token = req.headers.cookie?.match(/(?:^|;\s*)fence_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (!token) return;
  return db.prepare("SELECT token_hash, user_id FROM sessions WHERE token_hash = ? AND expires_at > ?")
    .get(tokenHash(token), Date.now());
}

async function authenticate(req, res, register) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/x-www-form-urlencoded") {
    return accountPage(res, register, 415, "Submit the account form to continue.");
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 4096) {
      req.resume();
      return accountPage(res, register, 413, "The form submission is too large.");
    }
    chunks.push(chunk);
  }
  const form = new URLSearchParams(Buffer.concat(chunks).toString());
  const username = form.get("username") ?? "";
  const password = form.get("password") ?? "";
  if (!usernamePattern.test(username) || !password || password.length > 128 ||
      (register && password.length < 12)) {
    return accountPage(res, register, 400, register
      ? "Use a valid username and a password with 12–128 characters."
      : "The username or password is incorrect.");
  }

  const normalized = username.toLowerCase();
  let userId;
  if (register) {
    const salt = randomBytes(16).toString("hex");
    const hash = await deriveKey(password, salt, 64);
    const result = db.prepare("INSERT INTO users (username, salt, password_hash) VALUES (?, ?, ?) ON CONFLICT(username) DO NOTHING")
      .run(normalized, salt, hash.toString("hex"));
    if (!result.changes) return accountPage(res, true, 409, "That username is already taken.");
    userId = result.lastInsertRowid;
  } else {
    const user = db.prepare("SELECT id, salt, password_hash FROM users WHERE username = ?").get(normalized);
    const hash = await deriveKey(password, user?.salt ?? dummySalt, 64);
    const matches = timingSafeEqual(hash, user ? Buffer.from(user.password_hash, "hex") : dummyHash);
    if (!user || !matches) return accountPage(res, false, 401, "The username or password is incorrect.");
    userId = user.id;
  }

  const token = randomBytes(32).toString("hex");
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .run(tokenHash(token), userId, Date.now() + sessionSeconds * 1000);
  redirect(res, "/planner", cookie(token, sessionSeconds));
}

const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    const expectedOrigin = `${secure ? "https" : "http"}://${req.headers.host}`;
    if (path === "/api/plans" || path.startsWith("/api/plans/")) {
      return await handlePlans(req, res, path, getSession(req)?.user_id, planDirectory, expectedOrigin);
    }
    if (req.method === "POST" && (authRoutes.has(path) || path === "/sign-out")) {
      if (req.headers.origin !== expectedOrigin) {
        res.writeHead(403).end("Forbidden");
        return;
      }
      const session = getSession(req);
      if (path === "/sign-out") {
        if (session) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(session.token_hash);
        return redirect(res, "/", cookie("", 0));
      }
      if (session) return redirect(res, "/planner");
      return await authenticate(req, res, path === "/register");
    }
    if (req.method === "GET") {
      if (authRoutes.has(path)) {
        if (getSession(req)) return redirect(res, "/planner");
        return accountPage(res, path === "/register");
      }
      if (path === "/index.html") return redirect(res, "/");
      if (path === "/planner") {
        if (!getSession(req)) return redirect(res, "/");
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(planner);
        return;
      }
      const asset = assets.get(path);
      if (asset) {
        const [type, content] = asset;
        res.writeHead(200, { "Content-Type": `${type}; charset=utf-8` }).end(content);
        return;
      }
    }
    res.writeHead(404).end("Not found");
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500);
    res.end("Something went wrong. Please try again.");
  }
});

const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 5173);
server.listen(port, host, () => console.log(`Fence Planner listening on http://${host}:${server.address().port}`));
