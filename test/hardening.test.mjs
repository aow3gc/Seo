// Tests for the second bug-hunt round: parallel project limit, ownership verification, change password, size caps, cleanup.
import fs from "node:fs";
import { execSync } from "node:child_process";
import { readCapped } from "../src/audits.js";
const BASE = process.env.BASE || "http://localhost:8787";
let pass = 0, fail = 0;
const ck = (n, ok, d = "") => { ok ? pass++ : fail++; console.log((ok ? "PASS" : "FAIL") + " | " + n + (d ? " | " + String(d).slice(0, 160) : "")); };
const sql = (q) => execSync(`npx wrangler d1 execute babaseo-db --local --command "${q}" 2>/dev/null`, { stdio: "pipe" }).toString();
class C { constructor() { this.cookie = ""; }
  async req(method, path, data) { const headers = { "x-bsa": "1", "content-type": "application/json" }; if (this.cookie) headers.cookie = this.cookie;
    const r = await fetch(BASE + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0]; let j = {}; try { j = await r.json(); } catch (e) {} return { s: r.status, j, text: JSON.stringify(j) }; } }
const run = Date.now().toString(36);
fs.rmSync("/tmp/verify_meta", { force: true }); fs.rmSync("/tmp/verify_token", { force: true });
const A = new C(); await A.req("POST", "/api/auth/register", { email: `h${run}@example.com`, name: "H", password: "long-enough-pass-1" });

// ---- project limit under parallel requests ----
const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => A.req("POST", "/api/projects", { name: "P" + i, domain: `site${i}.example.com` })));
const list = (await A.req("GET", "/api/projects")).j.projects;
ck("12 parallel creates: exactly 5 stored (plan limit)", list.length === 5 && rs.filter((x) => x.s === 201).length === 5 && rs.filter((x) => x.s === 402).length === 7, `${list.length} ${rs.map((x) => x.s)}`);

// ---- ownership verification ----
const pid = list[0].id, tok = list[0].verify_token;
ck("every website has a secret code and starts unverified", /^[A-Za-z0-9_-]{20,}$/.test(tok) && list.every((p) => p.verified === false));
let r = await A.req("POST", `/api/projects/${pid}/audits`); ck("audit refused before verification (403)", r.s === 403 && /Verify/.test(r.j.error));
r = await A.req("POST", `/api/projects/${pid}/cwv`, {}); ck("Core Web Vitals refused before verification (403)", r.s === 403);
r = await A.req("POST", `/api/projects/${pid}/verify`); ck("verify without the code on the site fails (409)", r.s === 409 && r.j.verified === false);
fs.writeFileSync("/tmp/verify_token", "wrong-code"); r = await A.req("POST", `/api/projects/${pid}/verify`); ck("wrong code in the file fails", r.s === 409);
r = await new C().req("POST", `/api/projects/${pid}/verify`); ck("verify needs sign-in", r.s === 401);
const B = new C(); await B.req("POST", "/api/auth/register", { email: `hb${run}@example.com`, name: "B", password: "long-enough-pass-1" });
fs.writeFileSync("/tmp/verify_token", tok); r = await B.req("POST", `/api/projects/${pid}/verify`); ck("another user cannot verify my website (404)", r.s === 404);
// meta tag route
fs.rmSync("/tmp/verify_token"); fs.writeFileSync("/tmp/verify_meta", tok);
r = await A.req("POST", `/api/projects/${pid}/verify`); ck("meta tag with the right code verifies", r.s === 200 && r.j.verified === true, r.text);
fs.rmSync("/tmp/verify_meta");
r = await A.req("GET", "/api/projects"); ck("project now shows verified", r.j.projects.find((p) => p.id === pid).verified === true);
r = await A.req("POST", `/api/projects/${pid}/verify`); ck("verifying again is harmless", r.s === 200 && r.j.already === true);
// file route on a second website
const p2 = list[1]; fs.writeFileSync("/tmp/verify_token", p2.verify_token + "\n"); r = await A.req("POST", `/api/projects/${p2.id}/verify`); ck("code file (with trailing newline) verifies", r.s === 200);
fs.writeFileSync("/tmp/verify_token", tok); const p3 = list[2]; r = await A.req("POST", `/api/projects/${p3.id}/verify`); ck("a code belonging to another website does not verify this one", r.s === 409);
r = await A.req("POST", `/api/projects/${p3.id}/audits`); ck("unverified website still cannot be audited", r.s === 403);
ck("scheduled audits skip unverified websites", !(await (async () => { await A.req("PUT", `/api/projects/${p3.id}/schedule`, { schedule: "weekly" }); await fetch(BASE + "/__scheduled?cron=17+*+*+*+*"); await new Promise((x) => setTimeout(x, 2500)); return (await A.req("GET", `/api/projects/${p3.id}/audits`)).j.audits.length > 0; })()));

// ---- change password ----
const S2 = new C(); await S2.req("POST", "/api/auth/login", { email: `h${run}@example.com`, password: "long-enough-pass-1" });
r = await A.req("POST", "/api/auth/change-password", { current: "nope-nope-nope", password: "brand-new-long-pass" }); ck("wrong current password refused (403)", r.s === 403);
r = await A.req("POST", "/api/auth/change-password", { current: "long-enough-pass-1", password: "short" }); ck("short new password refused", r.s === 400);
r = await new C().req("POST", "/api/auth/change-password", { current: "x", password: "brand-new-long-pass" }); ck("needs sign-in", r.s === 401);
r = await A.req("POST", "/api/auth/change-password", { current: "long-enough-pass-1", password: "brand-new-long-pass" }); ck("password changed", r.s === 200);
ck("this device stays signed in", (await A.req("GET", "/api/me")).s === 200);
ck("other devices are signed out", (await S2.req("GET", "/api/me")).s === 401);
ck("old password no longer works, new one does", (await new C().req("POST", "/api/auth/login", { email: `h${run}@example.com`, password: "long-enough-pass-1" })).s === 401 && (await new C().req("POST", "/api/auth/login", { email: `h${run}@example.com`, password: "brand-new-long-pass" })).s === 200);

// ---- size cap ----
const big = new Response(new ReadableStream({ start(c) { for (let i = 0; i < 20; i++) c.enqueue(new Uint8Array(500000).fill(97)); c.close(); } }));
const got = await readCapped(big, 100000); ck("readCapped stops at the cap even for a 10 MB body", got.length === 100000, got.length);
ck("readCapped returns small bodies whole", (await readCapped(new Response("hello"), 100000)) === "hello");

// ---- cleanup of old rows ----
sql("INSERT INTO rate_limits (key, window_start, count) VALUES ('old-test-key', 1000, 1)"); sql("INSERT INTO oauth_states (state_hash, user_id, expires_at) SELECT 'old-state', id, 1000 FROM users LIMIT 1");
sql("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) SELECT 'old-session', id, 1000, 1000 FROM users LIMIT 1");
await fetch(BASE + "/__scheduled?cron=17+*+*+*+*"); await new Promise((x) => setTimeout(x, 2500));
const left = (t, w) => /"n":\s*0/.test(sql(`SELECT COUNT(*) AS n FROM ${t} WHERE ${w}`).replace(/\s+/g, " ").replace(/"n": (\d+)/, '"n": $1'));
ck("cron removes expired rate limits, sessions and OAuth states", left("rate_limits", "key='old-test-key'") && left("sessions", "token_hash='old-session'") && left("oauth_states", "state_hash='old-state'"));
// ---- project deletion removes cached Google data ----
sql(`INSERT INTO google_cache (key, user_id, data, fetched_at) SELECT '${pid}:gsc:28', user_id, '{}', 1 FROM projects WHERE id='${pid}'`);
await A.req("DELETE", `/api/projects/${pid}`); ck("deleting a website also deletes its cached Google data", left("google_cache", `key LIKE '${pid}:%'`));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
