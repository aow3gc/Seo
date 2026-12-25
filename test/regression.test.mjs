// Regression tests: one or more checks for every bug fixed in the audit. Needs `npm run dev:test` and `npm run mocks` running.
import fs from "node:fs";
import { parseRobots, robotsAllows } from "../src/audits.js";
import { verifyProject } from "./verify-helper.mjs";
const BASE = process.env.BASE || "http://localhost:8787";
let pass = 0, fail = 0;
const ck = (name, ok, d = "") => { ok ? pass++ : fail++; console.log((ok ? "PASS" : "FAIL") + " | " + name + (d ? " | " + String(d).slice(0, 160) : "")); };

// ---- robots.txt (RFC 9309) ----
const R = (txt, p) => robotsAllows(parseRobots(txt), p);
ck("robots: Disallow prefix", R("User-agent: *\nDisallow: /private", "/private/x") === false && R("User-agent: *\nDisallow: /private", "/public") === true);
ck("robots: * wildcard in the middle", R("User-agent: *\nDisallow: /*/draft/", "/blog/draft/1") === false && R("User-agent: *\nDisallow: /*/draft/", "/blog/final/1") === true);
ck("robots: $ end anchor", R("User-agent: *\nDisallow: /*.pdf$", "/a/file.pdf") === false && R("User-agent: *\nDisallow: /*.pdf$", "/a/file.pdf?x=1") === true && R("User-agent: *\nDisallow: /*.pdf$", "/a/file.pdfx") === true);
ck("robots: query-string rules", R("User-agent: *\nDisallow: /*?sort=", "/shop?sort=price") === false && R("User-agent: *\nDisallow: /*?sort=", "/shop") === true);
ck("robots: longest rule wins (Allow more specific)", R("User-agent: *\nDisallow: /a/\nAllow: /a/open/", "/a/open/x") === true && R("User-agent: *\nDisallow: /a/\nAllow: /a/open/", "/a/closed") === false);
ck("robots: Allow wins an equal-length tie", R("User-agent: *\nDisallow: /x\nAllow: /x", "/x") === true);
ck("robots: empty Disallow allows everything", R("User-agent: *\nDisallow:", "/anything") === true);
ck("robots: Disallow / blocks everything", R("User-agent: *\nDisallow: /", "/a") === false);
ck("robots: our own group beats the * group", R("User-agent: *\nDisallow: /\n\nUser-agent: BabaSEOBot\nAllow: /", "/a") === true);
ck("robots: other bots' groups do not apply to us", R("User-agent: Googlebot\nDisallow: /", "/a") === true);
ck("robots: several User-agent lines share one group", R("User-agent: Googlebot\nUser-agent: *\nDisallow: /s", "/s/1") === false);
ck("robots: comments and case ignored", R("USER-AGENT: *  # all\nDISALLOW: /p # private", "/p/1") === false);
ck("robots: regex characters in a rule are literal", R("User-agent: *\nDisallow: /a.b(c)", "/aXb(c)") === true && R("User-agent: *\nDisallow: /a.b(c)", "/a.b(c)") === false);
ck("robots: no rules means allowed", R("", "/a") === true);

// ---- HTTP helpers ----
class C { constructor() { this.cookie = ""; }
  async req(method, path, data, h = {}) { const headers = { "x-bsa": "1", "content-type": "application/json", ...h }; if (this.cookie) headers.cookie = this.cookie;
    const r = await fetch(BASE + path, { method, headers, redirect: "manual", body: data === undefined ? undefined : JSON.stringify(data) });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0]; let j = {}; try { j = await r.json(); } catch (e) {} return { s: r.status, j, h: r.headers }; } }
const run = Date.now().toString(36);
const A = new C();
let r = await A.req("POST", "/api/auth/register", { email: `rg${run}@example.com`, name: "R", password: "long-enough-pass-1" }); ck("register ok", r.s === 201 || r.s === 200, r.s);

// ---- domain validation / SSRF at the entry point ----
for (const d of ["127.0.0.1", "10.0.0.5", "192.168.1.1", "localhost", "foo.local", "db.internal", "169.254.169.254", "http://[::1]/", "1.2.3.4", "a.localhost", "nas.home.arpa", "x.lan"]) {
  r = await A.req("POST", "/api/projects", { name: "x", domain: d }); ck("domain rejected: " + d, r.s === 400, r.s);
}
r = await A.req("POST", "/api/projects", { name: "ok", domain: "example.com" }); ck("normal public domain accepted", r.s === 201, r.s);

// ---- atomic rate limit: parallel requests cannot slip past ----
const email = `rl${run}@example.com`;
const res = await Promise.all(Array.from({ length: 14 }, () => new C().req("POST", "/api/auth/login", { email, password: "wrong-password-xx" })));
const ok401 = res.filter((x) => x.s === 401).length, lim = res.filter((x) => x.s === 429).length;
ck("rate limit holds under 14 parallel logins (max 5 tried)", ok401 <= 5 && lim >= 9, `401:${ok401} 429:${lim}`);

// ---- crawl completeness, score cap, loops, robots 5xx (uses the mock site) ----
r = await A.req("POST", "/api/projects", { name: "Test site", domain: "testsite.example" }); const pid = r.j.project.id; await verifyProject(A, pid);
const [a1, a2] = await Promise.all([A.req("POST", `/api/projects/${pid}/audits`), A.req("POST", `/api/projects/${pid}/audits`)]);
ck("two audits at once: one runs, the other is refused (409)", [a1.s, a2.s].sort().join() === "201,409", a1.s + "," + a2.s);
const good = a1.s === 201 ? a1 : a2;
r = await A.req("GET", `/api/audits/${good.j.audit.id}`);
const sm = r.j.audit.summary;
ck("audit reports whether it is complete", typeof sm.complete === "boolean" && "stopReason" in sm, JSON.stringify([sm.complete, sm.stopReason]));
ck("score is explained (formula, penalty, weights, not-tested list)", sm.scoreInfo && sm.scoreInfo.formula && sm.scoreInfo.penalty >= 0 && sm.scoreInfo.weights && sm.scoreInfo.notTested.length >= 3);
ck("score never shows 100 because some checks are not tested", r.j.audit.score <= 99, r.j.audit.score);
ck("redirect loop found", r.j.issues.length >= 0 && (await (async () => { let all = [], p = 1, d; do { d = await A.req("GET", `/api/audits/${good.j.audit.id}?page=${p++}`); all.push(...d.j.issues); } while (d.j.issues.length && all.length < d.j.total); return all.some((i) => i.code === "redirect_loop" && i.severity === "critical"); })()));
ck("audit that stopped early is stored as partial, not done", sm.complete ? r.j.audit.status === "done" : r.j.audit.status === "partial", r.j.audit.status);

ck("robots wildcard (/*/secret/) stops the live crawler", !fs.readFileSync("/tmp/mock2.log","utf8").includes("/x/secret/"));

// ---- Google OAuth state: one use only, denial handled ----
r = await A.req("POST", "/api/google/connect"); 
if (r.s === 200) {
  const state = new URL(r.j.url).searchParams.get("state");
  const cb = (q) => fetch(BASE + "/api/google/callback?" + q, { redirect: "manual" });
  const [x, y] = await Promise.all([cb(`code=GOODCODE&state=${state}`), cb(`code=GOODCODE&state=${state}`)]);
  const locs = [x, y].map((z) => z.headers.get("location") || "");
  ck("OAuth state works once even with two parallel callbacks", locs.filter((l) => l === "/#integrations").length === 1 && locs.filter((l) => /bad_state/.test(l)).length === 1, locs.join(" | "));
  r = await A.req("POST", "/api/google/connect"); const s2 = new URL(r.j.url).searchParams.get("state");
  const den = await cb(`error=access_denied&state=${s2}`); ck("user pressing Deny is handled", /denied/.test(den.headers.get("location") || ""));
  const again = await cb(`code=GOODCODE&state=${s2}`); ck("state is used up even after a denial", /bad_state/.test(again.headers.get("location") || ""));
  ck("callback with no state is refused", /bad_state/.test((await cb("code=x")).headers.get("location") || ""));
  ck("callback with a made-up state is refused", /bad_state/.test((await cb("code=x&state=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")).headers.get("location") || ""));
} else ck("google connect available in test env", false, r.s);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
