import { Hono } from "hono";
import type { Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { cleanTheme, parseTheme } from "../src/themes";

type Env = {
  DB: D1Database;
  ADULT_PASSWORD: string;
  ASSETS: Fetcher;
};

type Device = {
  id: string;
  role: "adult" | "kid";
  kid_id: string | null;
  label: string | null;
  last_seen: string;
};

type Vars = { device: Device };
type C = Context<{ Bindings: Env; Variables: Vars }>;

const COOKIE = "__Host-allowance";
// Browsers cap cookie lifetime at 400 days; the cookie is re-issued on every app
// open, so a device that's used at least once a year stays signed in forever.
const COOKIE_MAX_AGE = 400 * 24 * 60 * 60;
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const MAX_CENTS = 1_000_000_00;

const DEFAULT_QUICK_BUTTONS = {
  add: { amountCents: 100, note: "Reward" },
  subtract: { amountCents: 100, note: "Punishment" },
};

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// ---------- helpers ----------

const nowIso = () => new Date().toISOString();

function randomToken(bytes = 32): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256(text: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
}

async function sha256Hex(text: string): Promise<string> {
  return [...new Uint8Array(await sha256(text))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function passwordMatches(given: string, expected: string): Promise<boolean> {
  // Compare fixed-length digests in constant time.
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  // timingSafeEqual is a Workers extension to SubtleCrypto.
  return (crypto.subtle as SubtleCrypto & { timingSafeEqual(a: ArrayBuffer, b: ArrayBuffer): boolean }).timingSafeEqual(a, b);
}

function clientIp(c: C): string {
  return c.req.header("CF-Connecting-IP") ?? "local";
}

async function issueAdultDevice(c: C, label: string | null) {
  const token = randomToken();
  const id = crypto.randomUUID();
  const t = nowIso();
  await c.env.DB.prepare(
    "INSERT INTO devices (id, token_hash, role, kid_id, label, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(id, await sha256Hex(token), "adult", null, label, t, t)
    .run();
  setDeviceCookie(c, token);
  return { id, role: "adult", kid_id: null, label, last_seen: t } satisfies Device;
}

function setDeviceCookie(c: C, token: string) {
  setCookie(c, COOKIE, token, {
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Lax",
    maxAge: COOKIE_MAX_AGE,
    prefix: "host",
  });
}

async function currentDevice(c: C): Promise<Device | null> {
  const token = getCookie(c, COOKIE, "host");
  if (!token) return null;
  return c.env.DB.prepare("SELECT id, role, kid_id, label, last_seen FROM devices WHERE token_hash = ?")
    .bind(await sha256Hex(token))
    .first<Device>();
}

function parseCents(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isInteger(v) || v === 0 || Math.abs(v) > MAX_CENTS) return null;
  return v;
}

function cleanNote(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().slice(0, 200);
  return s.length ? s : null;
}

async function getQuickButtons(db: D1Database) {
  const row = await db.prepare("SELECT value FROM settings WHERE key = 'quickButtons'").first<{ value: string }>();
  try {
    return row ? JSON.parse(row.value) : DEFAULT_QUICK_BUTTONS;
  } catch {
    return DEFAULT_QUICK_BUTTONS;
  }
}

// ---------- middleware ----------

app.use("/api/*", async (c, next) => {
  // Mutating requests must be same-origin JSON (blocks cross-site form posts).
  if (c.req.method !== "GET" && c.req.method !== "HEAD") {
    const origin = c.req.header("Origin");
    if (origin && origin !== new URL(c.req.url).origin) return c.json({ error: "Bad origin" }, 403);
    if (c.req.header("X-Requested-With") !== "allowance") return c.json({ error: "Bad request" }, 400);
  }
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Robots-Tag", "noindex, nofollow");
});

const requireDevice = async (c: C, next: () => Promise<void>) => {
  const device = await currentDevice(c);
  if (!device || device.role !== "adult") return c.json({ error: "Not signed in" }, 401);
  c.set("device", device);
  await next();
};

const requireAdult = async (c: C, next: () => Promise<void>) => {
  if (c.get("device").role !== "adult") return c.json({ error: "Adults only" }, 403);
  await next();
};

// ---------- auth ----------

app.post("/api/login", async (c) => {
  const ip = clientIp(c);
  const now = Date.now();
  const attempt = await c.env.DB.prepare("SELECT failures, window_start FROM login_attempts WHERE ip = ?")
    .bind(ip)
    .first<{ failures: number; window_start: number }>();
  const inWindow = attempt && now - attempt.window_start < FAILURE_WINDOW_MS;
  if (inWindow && attempt.failures >= MAX_FAILURES) {
    return c.json({ error: "Too many tries. Wait 15 minutes and try again." }, 429);
  }

  const body = await c.req.json().catch(() => ({}));
  const password = typeof body.password === "string" ? body.password : "";
  if (!c.env.ADULT_PASSWORD || !(await passwordMatches(password, c.env.ADULT_PASSWORD))) {
    await c.env.DB.prepare(
      "INSERT INTO login_attempts (ip, failures, window_start) VALUES (?, 1, ?) " +
        "ON CONFLICT(ip) DO UPDATE SET failures = CASE WHEN ? - window_start < ? THEN failures + 1 ELSE 1 END, " +
        "window_start = CASE WHEN ? - window_start < ? THEN window_start ELSE ? END",
    )
      .bind(ip, now, now, FAILURE_WINDOW_MS, now, FAILURE_WINDOW_MS, now)
      .run();
    return c.json({ error: "Wrong password" }, 401);
  }

  await c.env.DB.prepare("DELETE FROM login_attempts WHERE ip = ?").bind(ip).run();
  // Replace any earlier sign-in on this browser.
  const old = getCookie(c, COOKIE, "host");
  if (old) await c.env.DB.prepare("DELETE FROM devices WHERE token_hash = ?").bind(await sha256Hex(old)).run();
  const label = cleanNote(body.label) ?? "Adult device";
  const device = await issueAdultDevice(c, label);
  return c.json({ role: device.role, kidId: null });
});

app.get("/api/me", requireDevice, async (c) => {
  const d = c.get("device");
  // Rolling session: refresh the cookie and last-seen time on each app open.
  const token = getCookie(c, COOKIE, "host")!;
  setDeviceCookie(c, token);
  await c.env.DB.prepare("UPDATE devices SET last_seen = ? WHERE id = ?").bind(nowIso(), d.id).run();
  return c.json({ role: d.role, kidId: d.kid_id, label: d.label });
});

app.post("/api/logout", requireDevice, async (c) => {
  await c.env.DB.prepare("DELETE FROM devices WHERE id = ?").bind(c.get("device").id).run();
  deleteCookie(c, COOKIE, { path: "/", secure: true, prefix: "host" });
  return c.json({ ok: true });
});

// ---------- kids ----------

app.get("/api/kids", requireDevice, async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT k.id, k.name, k.photo_updated AS photoUpdated, k.theme, COALESCE(SUM(t.amount_cents), 0) AS balanceCents " +
      "FROM kids k LEFT JOIN transactions t ON t.kid_id = k.id GROUP BY k.id ORDER BY k.sort",
  ).all<Record<string, unknown> & { theme: string | null }>();
  return c.json({ kids: results.map((k) => ({ ...k, theme: parseTheme(k.theme) })) });
});

app.get("/api/kids/:id/photo", requireDevice, async (c) => {
  const id = c.req.param("id")!;
  const row = await c.env.DB.prepare("SELECT photo, photo_type FROM kids WHERE id = ?")
    .bind(id)
    .first<{ photo: ArrayBuffer | number[] | null; photo_type: string | null }>();
  if (!row?.photo) return c.body(null, 404);
  const bytes = row.photo instanceof ArrayBuffer ? row.photo : new Uint8Array(row.photo);
  // Private cache only; the URL carries a version so updates show immediately.
  return c.body(bytes, 200, {
    "Content-Type": row.photo_type ?? "image/jpeg",
    "Cache-Control": "private, max-age=31536000, immutable",
  });
});

app.put("/api/kids/:id/photo", requireDevice, requireAdult, async (c) => {
  const id = c.req.param("id");
  const type = c.req.header("Content-Type") ?? "";
  if (!["image/jpeg", "image/png", "image/webp"].includes(type)) return c.json({ error: "Use a JPEG, PNG or WebP" }, 400);
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > 900_000) return c.json({ error: "Photo too large" }, 400);
  const res = await c.env.DB.prepare("UPDATE kids SET photo = ?, photo_type = ?, photo_updated = ? WHERE id = ?")
    .bind(bytes, type, Date.now(), id)
    .run();
  if (!res.meta.changes) return c.json({ error: "Unknown kid" }, 404);
  return c.json({ ok: true });
});

// ---------- transactions ----------

/**
 * Every transaction with the kid's balance right after it, like a bank statement.
 * Runs in display order (time, then entry order) so each line follows from the one before.
 */
const WITH_BALANCE =
  "SELECT *, SUM(amount_cents) OVER (PARTITION BY kid_id ORDER BY created_at, id ROWS UNBOUNDED PRECEDING) AS balance_after " +
  "FROM transactions";

app.get("/api/transactions", requireDevice, requireAdult, async (c) => {
  const kidId = c.req.query("kid");
  // Cursor = "<createdAt>|<id>" of the last row seen (rows are ordered by time, then id).
  const [beforeAt, beforeId] = (c.req.query("before") ?? "").split("|");
  const limit = Math.min(Number(c.req.query("limit") ?? 100) || 100, 500);
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (kidId) {
    where.push("t.kid_id = ?");
    args.push(kidId);
  }
  if (beforeAt && beforeId) {
    where.push("(t.created_at < ? OR (t.created_at = ? AND t.id < ?))");
    args.push(beforeAt, beforeAt, Number(beforeId));
  }
  const sql =
    `WITH t AS (${WITH_BALANCE}) ` +
    "SELECT t.id, t.kid_id AS kidId, k.name AS kidName, t.amount_cents AS amountCents, t.note, " +
    "t.created_at AS createdAt, t.source, t.device_label AS deviceLabel, t.balance_after AS balanceAfterCents " +
    "FROM t JOIN kids k ON k.id = t.kid_id " +
    (where.length ? "WHERE " + where.join(" AND ") + " " : "") +
    "ORDER BY t.created_at DESC, t.id DESC LIMIT ?";
  const { results } = await c.env.DB.prepare(sql).bind(...args, limit).all();
  return c.json({ transactions: results });
});

app.post("/api/transactions", requireDevice, requireAdult, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const amount = parseCents(body.amountCents);
  const note = cleanNote(body.note);
  const kidId = String(body.kidId ?? "");
  if (amount === null) return c.json({ error: "Enter an amount" }, 400);
  if (!note) return c.json({ error: "Enter a note" }, 400);
  const kid = await c.env.DB.prepare("SELECT id FROM kids WHERE id = ?").bind(kidId).first();
  if (!kid) return c.json({ error: "Unknown kid" }, 400);
  await c.env.DB.prepare(
    "INSERT INTO transactions (kid_id, amount_cents, note, created_at, source, device_label) VALUES (?, ?, ?, ?, 'app', ?)",
  )
    .bind(kidId, amount, note, nowIso(), c.get("device").label)
    .run();
  const bal = await c.env.DB.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS b FROM transactions WHERE kid_id = ?")
    .bind(kidId)
    .first<{ b: number }>();
  return c.json({ balanceCents: bal?.b ?? 0 });
});

app.delete("/api/transactions/:id", requireDevice, requireAdult, async (c) => {
  const res = await c.env.DB.prepare("DELETE FROM transactions WHERE id = ?").bind(Number(c.req.param("id"))).run();
  if (!res.meta.changes) return c.json({ error: "Not found" }, 404);
  return c.json({ ok: true });
});

// ---------- settings ----------

app.get("/api/settings", requireDevice, requireAdult, async (c) => {
  return c.json({ quickButtons: await getQuickButtons(c.env.DB) });
});

app.put("/api/settings", requireDevice, requireAdult, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const qb = body.quickButtons;
  const valid = (b: any) => b && parseCents(b.amountCents) !== null && b.amountCents > 0 && cleanNote(b.note);
  if (!qb || !valid(qb.add) || !valid(qb.subtract)) return c.json({ error: "Each button needs an amount and a note" }, 400);
  const value = JSON.stringify({
    add: { amountCents: qb.add.amountCents, note: cleanNote(qb.add.note) },
    subtract: { amountCents: qb.subtract.amountCents, note: cleanNote(qb.subtract.note) },
  });
  await c.env.DB.prepare("INSERT INTO settings (key, value) VALUES ('quickButtons', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(value)
    .run();
  return c.json({ quickButtons: JSON.parse(value) });
});

// ---------- devices ----------

app.get("/api/devices", requireDevice, requireAdult, async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT id, role, kid_id AS kidId, label, created_at AS createdAt, last_seen AS lastSeen FROM devices ORDER BY last_seen DESC",
  ).all();
  return c.json({ devices: results, currentId: c.get("device").id });
});

app.delete("/api/devices/:id", requireDevice, requireAdult, async (c) => {
  await c.env.DB.prepare("DELETE FROM devices WHERE id = ?").bind(c.req.param("id")).run();
  return c.json({ ok: true });
});

// ---------- private kid links (/k/<code>) ----------
// No sign-in: knowing the 128-bit code is the access. A code only ever reveals
// its own kid's name, photo and total, and can't change anything.

const LINK_CODE = /^[0-9a-f]{32}$/;

async function kidByCode(c: C) {
  const code = c.req.param("code") ?? "";
  if (!LINK_CODE.test(code)) return null;
  return c.env.DB.prepare(
    "SELECT k.id, k.name, k.photo_updated AS photoUpdated, k.theme, " +
      "(SELECT COALESCE(SUM(amount_cents), 0) FROM transactions WHERE kid_id = k.id) AS balanceCents " +
      "FROM kids k WHERE k.link_code = ?",
  )
    .bind(code)
    .first<{ id: string; name: string; photoUpdated: number | null; theme: string | null; balanceCents: number }>();
}

app.get("/api/link/:code", async (c) => {
  const kid = await kidByCode(c);
  if (!kid) return c.json({ error: "This link doesn't work anymore" }, 404);
  return c.json({
    id: kid.id,
    name: kid.name,
    balanceCents: kid.balanceCents,
    photoUpdated: kid.photoUpdated,
    theme: parseTheme(kid.theme),
  });
});

/** A kid's own transactions, newest first. Read-only; same "<createdAt>|<id>" paging as the grown-up log. */
app.get("/api/link/:code/transactions", async (c) => {
  const kid = await kidByCode(c);
  if (!kid) return c.json({ error: "Not found" }, 404);
  const [beforeAt, beforeId] = (c.req.query("before") ?? "").split("|");
  const paged = Boolean(beforeAt && beforeId);
  const stmt = c.env.DB.prepare(
    `WITH t AS (${WITH_BALANCE}) ` +
      "SELECT id, amount_cents AS amountCents, note, created_at AS createdAt, balance_after AS balanceAfterCents " +
      "FROM t WHERE kid_id = ? " +
      (paged ? "AND (created_at < ? OR (created_at = ? AND id < ?)) " : "") +
      "ORDER BY created_at DESC, id DESC LIMIT 100",
  );
  const { results } = await (paged ? stmt.bind(kid.id, beforeAt, beforeAt, Number(beforeId)) : stmt.bind(kid.id)).all();
  return c.json({ transactions: results });
});

/** The one thing a kid link can change: its own page's look (from the fixed choices in themes.ts). */
app.put("/api/link/:code/theme", async (c) => {
  const kid = await kidByCode(c);
  if (!kid) return c.json({ error: "Not found" }, 404);
  const theme = cleanTheme(await c.req.json().catch(() => null));
  await c.env.DB.prepare("UPDATE kids SET theme = ? WHERE id = ?").bind(JSON.stringify(theme), kid.id).run();
  return c.json({ theme });
});

app.get("/api/link/:code/photo", async (c) => {
  const kid = await kidByCode(c);
  if (!kid) return c.body(null, 404);
  const row = await c.env.DB.prepare("SELECT photo, photo_type FROM kids WHERE id = ?")
    .bind(kid.id)
    .first<{ photo: ArrayBuffer | number[] | null; photo_type: string | null }>();
  if (!row?.photo) return c.body(null, 404);
  const bytes = row.photo instanceof ArrayBuffer ? row.photo : new Uint8Array(row.photo);
  return c.body(bytes, 200, { "Content-Type": row.photo_type ?? "image/jpeg" });
});

/** Home Screen manifest whose start page is the kid's own link. */
app.get("/api/link/:code/manifest", async (c) => {
  const kid = await kidByCode(c);
  if (!kid) return c.json({ error: "Not found" }, 404);
  const start = `/k/${c.req.param("code")}`;
  return c.body(
    JSON.stringify({
      name: `${kid.name}'s Allowance`,
      short_name: kid.name,
      start_url: start,
      scope: start,
      display: "standalone",
      background_color: "#f6f3ec",
      theme_color: "#1f6f5c",
      icons: [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
    }),
    200,
    { "Content-Type": "application/manifest+json" },
  );
});

app.get("/api/kid-links", requireDevice, requireAdult, async (c) => {
  const { results } = await c.env.DB.prepare("SELECT id, name, link_code AS code FROM kids ORDER BY sort").all();
  return c.json({ links: results });
});

/** Make a new link for a kid; the old one stops working immediately. */
app.post("/api/kids/:id/link", requireDevice, requireAdult, async (c) => {
  const code = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const res = await c.env.DB.prepare("UPDATE kids SET link_code = ? WHERE id = ?").bind(code, c.req.param("id")).run();
  if (!res.meta.changes) return c.json({ error: "Unknown kid" }, 404);
  return c.json({ code });
});

app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

/**
 * Kid page. iPad/iPhone read Home Screen settings from the HTML as first sent, before any
 * script runs, so put the kid's manifest (start page = this link) and name in it here.
 */
app.get("/k/:code", async (c) => {
  const page = await c.env.ASSETS.fetch(new URL("/", c.req.url));
  const kid = await kidByCode(c);
  const res = new Response(page.body, page);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  if (!kid) return res;
  const code = c.req.param("code");
  const title = `${kid.name}'s Allowance`;
  return new HTMLRewriter()
    .on('link[rel="manifest"]', { element: (e) => void e.setAttribute("href", `/api/link/${code}/manifest`) })
    .on('meta[name="apple-mobile-web-app-title"]', { element: (e) => void e.setAttribute("content", kid.name) })
    .on("title", { element: (e) => void e.setInnerContent(title) })
    .transform(res);
});

export default app;
