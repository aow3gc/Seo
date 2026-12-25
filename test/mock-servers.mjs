// TEST ONLY. A fake Google (port 8790) and a fake website with known problems (port 8791).
import http from "node:http";
import fs from "node:fs";
const log = (o) => fs.appendFileSync("/tmp/mock2.log", JSON.stringify(o) + "\n");
const mode = () => { try { return fs.readFileSync("/tmp/gmode2", "utf8").trim(); } catch (e) { return "ok"; } };
let refreshCount = 0, flaky = 0;
const iso = (d) => d.toISOString().slice(0, 10);
const curEnd = () => iso(new Date(Date.now() - 3 * 86400000));
const ga4End = () => iso(new Date(Date.now() - 1 * 86400000));

http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString();
  const u = new URL(req.url, "http://x");
  const auth = req.headers.authorization || "";
  log({ method: req.method, path: u.pathname, auth, body: raw.slice(0, 300) });
  const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
  if (u.pathname === "/token") {
    const p = new URLSearchParams(raw);
    if (p.get("client_id") !== "cid" || p.get("client_secret") !== "csec") return send(401, { error: "invalid_client" });
    if (p.get("grant_type") === "authorization_code") {
      if (p.get("code") !== "GOODCODE") return send(400, { error: "invalid_grant" });
      return send(200, { access_token: "AT-0", refresh_token: "RT-SECRET-1", expires_in: 3600 });
    }
    if (mode() === "revoked" || p.get("refresh_token") !== "RT-SECRET-1") return send(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
    refreshCount++; return send(200, { access_token: "AT-" + refreshCount, expires_in: mode() === "shortlife" ? 30 : 3600 });
  }
  if (u.pathname === "/v1/messages" && req.method === "POST") {
    if (req.headers["x-api-key"] !== "ak-test" || req.headers["anthropic-version"] !== "2023-06-01") return send(401, { type: "error", error: { message: "invalid x-api-key" } });
    fs.appendFileSync("/tmp/mock2.ai", raw + "\n");
    if (mode() === "ai429") return send(429, { type: "error" });
    if (mode() === "ai500") return send(500, { type: "error", error: { message: "boom key=ak-test" } });
    if (mode() === "aiempty") return send(200, { content: [], model: "m" });
    const t = JSON.parse(raw).messages[0].content;
    return send(200, { model: JSON.parse(raw).model, content: [{ type: "text", text: "MOCK ANSWER (" + (t.match(/Task: (.{0,30})/) || [])[1] + ")" }], usage: { input_tokens: 10, output_tokens: 5 } });
  }
  if (u.pathname === "/emails" && req.method === "POST") {
    if (req.headers.authorization !== "Bearer rk-test") return send(401, { message: "bad key" });
    if (mode() === "mailfail") return send(500, { message: "down" });
    fs.appendFileSync("/tmp/mock2.mail", raw + "\n"); return send(200, { id: "m1" });
  }
  if (u.pathname === "/pagespeedonline/v5/runPagespeed") {
    fs.appendFileSync("/tmp/mock2.log", JSON.stringify({ psi: u.searchParams.get("url"), strategy: u.searchParams.get("strategy"), key: u.searchParams.get("key") }) + "\n");
    if (mode() === "psi429") return send(429, { error: { message: "Quota exceeded" } });
    if (u.searchParams.get("url").includes("fail")) return send(500, { error: { message: "Lighthouse returned error: FAILED_DOCUMENT_REQUEST key=SECRETKEY123" } });
    return send(200, { lighthouseResult: { lighthouseVersion: "12.0.0", categories: { performance: { score: 0.82 } }, audits: { "largest-contentful-paint": { numericValue: 2400 }, "cumulative-layout-shift": { numericValue: 0.05 }, "total-blocking-time": { numericValue: 180 }, "first-contentful-paint": { numericValue: 1300 }, "speed-index": { numericValue: 2900 }, "uses-optimized-images": { title: "Efficiently encode images", score: 0.4, displayValue: "Potential savings of 120 KiB", details: { type: "opportunity" } }, "ok-audit": { title: "Fine", score: 1, details: { type: "opportunity" } } }, }, loadingExperience: { overall_category: "AVERAGE", metrics: { LARGEST_CONTENTFUL_PAINT_MS: { percentile: 2600, category: "AVERAGE" }, CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 8, category: "GOOD" }, INTERACTION_TO_NEXT_PAINT: { percentile: 150, category: "GOOD" } } } });
  }
  if (u.pathname === "/revoke") return send(200, {});
  if (!/^Bearer AT-\d+$/.test(auth)) return send(401, { error: { message: "Invalid Credentials" } });
  if (mode() === "stale" && auth === "Bearer AT-0") return send(401, { error: { message: "Invalid Credentials" } });
  if (mode() === "403") return send(403, { error: { message: "User does not have sufficient permission. " + auth } });
  if (mode() === "flaky" && flaky++ === 0) return send(500, { error: { message: "backend error" } });
  if (u.pathname === "/webmasters/v3/sites") return send(200, { siteEntry: [{ siteUrl: "https://shop.example/", permissionLevel: "siteOwner" }, { siteUrl: "sc-domain:shop.example", permissionLevel: "siteFullUser" }, { siteUrl: "https://other.example/", permissionLevel: "siteUnverifiedUser" }] });
  if (/\/searchAnalytics\/query$/.test(u.pathname)) {
    const b = JSON.parse(raw), cur = b.endDate === curEnd(), dim = (b.dimensions || [])[0], k = cur ? 1 : 0.8;
    if (!dim) return send(200, { rows: [{ keys: [], clicks: Math.round(1000 * k), impressions: Math.round(40000 * k), ctr: 0.025, position: cur ? 12.4 : 13.1 }] });
    if (dim === "date" && b.dimensionFilterGroups) { const ex = b.dimensionFilterGroups[0].filters[0].expression; if (ex !== "running shoes") return send(200, {}); return send(200, { rows: [9, 8.5, 8, 7, 6].map((pos, i) => ({ keys: [iso(new Date(Date.now() - (10 - i) * 86400000))], clicks: 10 + i, impressions: 300 + i * 20, ctr: 0.03, position: pos })) }); }
    if (dim === "date") { const rows = []; for (let i = 0; i < 28; i++) rows.push({ keys: [iso(new Date(Date.now() - (3 + i) * 86400000))], clicks: 30 + (i % 7), impressions: 1200 + i * 5, ctr: 0.025, position: 12 }); return send(200, { rows: rows.reverse() }); }
    const keys = { query: ["running shoes", "buy sneakers online", "shop example"], page: ["https://shop.example/", "https://shop.example/shoes/"], country: ["are", "sau", "pak"], device: ["MOBILE", "DESKTOP"] }[dim];
    return send(200, { rows: keys.map((x, i) => ({ keys: [x], clicks: 300 - i * 60, impressions: 9000 - i * 1500, ctr: 0.03, position: 5 + i * 3 })) });
  }
  if (u.pathname === "/v1beta/accountSummaries") return send(200, { accountSummaries: [{ propertySummaries: [{ property: "properties/123456", displayName: "Shop GA4" }] }] });
  if (/\/properties\/\d+:runReport$/.test(u.pathname)) {
    const b = JSON.parse(raw), cur = b.dateRanges[0].endDate === ga4End(), dims = (b.dimensions || []).map((d) => d.name), k = cur ? 1 : 0.9;
    const mv = (s) => [{ value: String(Math.round(s * k)) }, { value: String(Math.round(s * 0.7 * k)) }, { value: String(Math.round(s * 0.8 * k)) }];
    if (!dims.length) return send(200, { rows: [{ dimensionValues: [], metricValues: mv(5000) }] });
    const sets = { date: ["20260101", "20260102"], sessionDefaultChannelGroup: ["Organic Search", "Direct", "Social"], country: ["United Arab Emirates", "Pakistan"], deviceCategory: ["mobile", "desktop"], landingPagePlusQueryString: ["/", "/shoes/"] };
    return send(200, { rows: sets[dims[0]].map((v, i) => ({ dimensionValues: [{ value: v }], metricValues: mv(2000 - i * 500) })) });
  }
  send(404, { error: { message: "no route " + u.pathname } });
}).listen(8790);

const page = (title, body, head = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>${head}</head><body>${body}</body></html>`;
const SITE = {
  "/": page("Home Page", `<h1>Home</h1><a href="/a/">A</a><a href="/b/">B</a><a href="/broken/">Broken</a><a href="/noindex/">N</a><a href="/dup1/">D1</a><a href="/dup2/">D2</a><a href="/redir/">R</a><a href="/loop1/">L</a><a href="/x/secret/">S</a><a href="/private/x/">P</a><a href="https://example.org/elsewhere">ext</a><img src="/i.jpg"><a href="mailto:a@b.c">m</a>`, `<meta name="description" content="Home description"><link rel="canonical" href="https://testsite.example/"><script type="application/ld+json">{"@type":"Organization"}</script>`),
  "/lonely/": page("Lonely Page", `<h1>Lonely</h1><p>Nobody links here.</p>`, `<link rel="canonical" href="https://testsite.example/lonely/">`),
  "/a/": page("Page A", `<h1>A</h1><h1>Again</h1><a href="/b/">B</a>`, `<link rel="canonical" href="https://testsite.example/other/">`),
  "/b/": page("Page B", `<h1>B</h1><h3>skipped level</h3>`, `<meta name="description" content="B description"><link rel="canonical" href="https://testsite.example/b/">`),
  "/noindex/": page("Hidden", `<h1>Hidden</h1>`, `<meta name="robots" content="noindex"><meta name="description" content="x">`),
  "/dup1/": page("Same Title", `<h1>D1</h1>`, `<meta name="description" content="same desc"><script type="application/ld+json">{bad json</script>`),
  "/dup2/": page("Same Title", `<h1>D2</h1>`, `<meta name="description" content="same desc">`),
  "/robots.txt": "User-agent: *\nDisallow: /private\nDisallow: /*/secret/\nSitemap: http://testsite.example/sitemap.xml\n",
  "/sitemap.xml": `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://testsite.example/</loc></url><url><loc>https://testsite.example/a/</loc></url><url><loc>https://testsite.example/b/</loc></url><url><loc>https://testsite.example/lonely/</loc></url></urlset>`,
};
http.createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  fs.appendFileSync("/tmp/mock2.log", JSON.stringify({ site: p, ua: req.headers["user-agent"] }) + "\n");
  if (p === "/redir/") { res.writeHead(301, { location: "/redir2/" }); return res.end(); }
  if (p === "/babaseo-verify.txt") { try { const t = fs.readFileSync("/tmp/verify_token", "utf8"); res.writeHead(200, { "content-type": "text/plain" }); return res.end(t + "\n"); } catch (e) { res.writeHead(404); return res.end("no"); } }
  if (p === "/" && fs.existsSync("/tmp/verify_meta")) { res.writeHead(200, { "content-type": "text/html" }); return res.end(`<!doctype html><html lang="en"><head><title>V</title><meta name="babaseo-verification" content="${fs.readFileSync("/tmp/verify_meta", "utf8").trim()}"></head><body><h1>V</h1></body></html>`); }
  if (p === "/loop1/") { res.writeHead(302, { location: "/loop2/" }); return res.end(); }
  if (p === "/loop2/") { res.writeHead(302, { location: "/loop1/" }); return res.end(); }
  if (p === "/redir2/") { res.writeHead(301, { location: "/b/" }); return res.end(); }
  const sitemode = () => { try { return fs.readFileSync("/tmp/sitemode", "utf8").trim(); } catch (e) { return ""; } };
  if (SITE[p] && p === "/" && sitemode() === "worse") { res.writeHead(200, { "content-type": "text/html" }); return res.end(SITE[p].replace("</body>", '<a href="/broken2/">B2</a></body>')); }
  if (SITE[p]) { res.writeHead(200, { "content-type": p.endsWith(".xml") ? "application/xml" : p.endsWith(".txt") ? "text/plain" : "text/html" }); return res.end(SITE[p]); }
  res.writeHead(404, { "content-type": "text/html" }); res.end("<h1>not found</h1>");
}).listen(8791);
console.log("mocks ready");
