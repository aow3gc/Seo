// Free rank history from Search Console (mock).
import { verifyProject } from "./verify-helper.mjs";
const BASE = process.env.BASE || "http://localhost:8787";
let pass = 0, fail = 0;
const ck = (n, ok, d = "") => { ok ? pass++ : fail++; console.log((ok ? "PASS" : "FAIL") + " | " + n + (d ? " | " + String(d).slice(0, 160) : "")); };
class C { constructor() { this.cookie = ""; }
  async req(method, path, data) { const headers = { "x-bsa": "1", "content-type": "application/json" }; if (this.cookie) headers.cookie = this.cookie;
    const r = await fetch(BASE + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data), redirect: "manual" });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0]; let j = {}; try { j = await r.json(); } catch (e) {} return { s: r.status, j, text: JSON.stringify(j), loc: r.headers.get("location") }; } }
const run = Date.now().toString(36), pw = "long-enough-pass-1";
const A = new C(); await A.req("POST", "/api/auth/register", { email: `rk${run}@example.com`, name: "R", password: pw });
const pid = (await A.req("POST", "/api/projects", { name: "S", domain: "shop.example", keywords: ["Running Shoes", "never ranks"] })).j.project.id;
let r = await A.req("GET", `/api/projects/${pid}/rank-history`); ck("no Search Console property chosen -> 409", r.s === 409);
r = await new C().req("GET", `/api/projects/${pid}/rank-history`); ck("needs sign-in", r.s === 401);
const g = await A.req("POST", "/api/google/connect"); await fetch(BASE + "/api/google/callback?code=GOODCODE&state=" + new URL(g.j.url).searchParams.get("state"), { redirect: "manual" });
await A.req("PUT", `/api/projects/${pid}/google`, { gsc_site: "https://shop.example/", ga4_property: "" });
r = await A.req("GET", `/api/projects/${pid}/rank-history`);
const k1 = (r.j.keywords || []).find((k) => k.keyword === "Running Shoes"), k2 = (r.j.keywords || []).find((k) => k.keyword === "never ranks");
ck("tracked keyword has real daily positions from the (mock) API", r.s === 200 && k1 && k1.days.length === 5 && k1.days[0].position === 9 && k1.days[4].position === 6, r.text);
ck("days are sorted oldest to newest", k1 && k1.days.every((d, i, a) => !i || a[i - 1].date < d.date));
ck("keyword without data returns an empty list, nothing invented", k2 && k2.days.length === 0);
ck("response states its source and what it is not", r.j.status === "actual" && /not a live check/.test(r.j.note));
const B = new C(); await B.req("POST", "/api/auth/register", { email: `rl${run}@example.com`, name: "B", password: pw });
r = await B.req("GET", `/api/projects/${pid}/rank-history`); ck("another user cannot read it (404)", r.s === 404);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
