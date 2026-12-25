// Core Web Vitals (PageSpeed Insights) tests against the mock PSI endpoint. Not a test against real Google.
import fs from "node:fs";
import { verifyProject } from "./verify-helper.mjs";
const BASE = process.env.BASE || "http://localhost:8787";
let pass = 0, fail = 0;
const ck = (n, ok, d = "") => { ok ? pass++ : fail++; console.log((ok ? "PASS" : "FAIL") + " | " + n + (d ? " | " + String(d).slice(0, 160) : "")); };
const mode = (m) => fs.writeFileSync("/tmp/gmode2", m);
class C { constructor() { this.cookie = ""; }
  async req(method, path, data) { const headers = { "x-bsa": "1", "content-type": "application/json" }; if (this.cookie) headers.cookie = this.cookie;
    const r = await fetch(BASE + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0]; let j = {}; try { j = await r.json(); } catch (e) {} return { s: r.status, j }; } }
const run = Date.now().toString(36); mode("ok"); fs.writeFileSync("/tmp/mock2.log", "");
const A = new C(), B = new C();
await A.req("POST", "/api/auth/register", { email: `cw${run}@example.com`, name: "A", password: "long-enough-pass-1" });
await B.req("POST", "/api/auth/register", { email: `cx${run}@example.com`, name: "B", password: "long-enough-pass-2" });
const pid = (await A.req("POST", "/api/projects", { name: "T", domain: "testsite.example" })).j.project.id;
await verifyProject(A, pid);
let r = await new C().req("POST", `/api/projects/${pid}/cwv`, {}); ck("needs sign-in (401)", r.s === 401);
r = await B.req("POST", `/api/projects/${pid}/cwv`, {}); ck("another user cannot test it (404)", r.s === 404);
r = await A.req("GET", `/api/projects/${pid}/cwv`); ck("starts empty", r.s === 200 && r.j.results.length === 0);
r = await A.req("POST", `/api/projects/${pid}/cwv`, { strategy: "mobile" });
ck("mobile run works (201)", r.s === 201, JSON.stringify(r.j).slice(0, 120));
const x = r.j.result || {};
ck("performance score 82 read", x.performance_score === 82);
ck("lab metrics read (LCP 2400 ms, CLS 0.05, TBT 180 ms)", x.lab && x.lab.lcp_ms === 2400 && x.lab.cls === 0.05 && x.lab.tbt_ms === 180);
ck("field data read (LCP 2600, INP 150, CLS 0.08)", x.field && x.field.exists && x.field.lcp_ms.value === 2600 && x.field.inp_ms.value === 150 && x.field.cls.value === 0.08 && x.field.overall === "AVERAGE");
ck("only failing audits are listed as opportunities", x.opportunities.length === 1 && x.opportunities[0].title.startsWith("Efficiently"));
ck("provenance fields present", x.source && x.strategy === "mobile" && x.url === "https://testsite.example/" && x.fetched_at > 0);
const log = fs.readFileSync("/tmp/mock2.log", "utf8");
ck("Google was asked to test only the site's own domain", /"psi":"https:\/\/testsite\.example\/"/.test(log) && !/evil/.test(log));
r = await A.req("POST", `/api/projects/${pid}/cwv`, { strategy: "desktop", path: "/pricing" }); ck("desktop + path works", r.s === 201 && r.j.result.strategy === "desktop" && r.j.result.url.endsWith("/pricing"));
for (const bad of ["pricing", "//", "/a b", "/x#y", "http://evil.com/", "/" + "a".repeat(250)]) { r = await A.req("POST", `/api/projects/${pid}/cwv`, { path: bad }); ck("bad path refused: " + bad.slice(0, 20), r.s === 400, r.s); }
r = await A.req("POST", `/api/projects/${pid}/cwv`, { path: "/fail" }); ck("Google error becomes a clean 502", r.s === 502, r.s);
ck("error text does not leak the API key", !JSON.stringify(r.j).includes("SECRETKEY123"), JSON.stringify(r.j));
mode("psi429"); r = await A.req("POST", `/api/projects/${pid}/cwv`, {}); ck("quota reached gives 429 with advice", r.s === 429 && /key/i.test(r.j.error || ""), JSON.stringify(r.j)); mode("ok");
r = await A.req("GET", `/api/projects/${pid}/cwv`); ck("results are saved and listed (newest first)", r.j.results.length === 2 && r.j.results[0].path === "/pricing");
ck("GET does not reveal any key", !JSON.stringify(r.j).includes("key=") && r.j.has_key === false);
let last; for (let i = 0; i < 10; i++) last = await A.req("POST", `/api/projects/${pid}/cwv`, {}); ck("rate limit: 10 runs per hour per user", last.s === 429, last.s);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
