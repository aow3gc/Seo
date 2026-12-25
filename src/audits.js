// Website crawler and technical audit. Runs inside a Worker, so it is deliberately small and polite:
// own domain only, robots.txt respected, hard page/time limits, no private networks.
import { HttpError, json, now, uid, rateLimit, audit, requireVerified } from "./lib.js";
import { sendMail } from "./account.js";

const UA = "BabaSEOBot/1.0 (+site audit requested by the site owner)";
const LIMITS = { free: { pages: 30 } };
const SKIP_EXT = /\.(jpe?g|png|gif|webp|svg|ico|pdf|zip|mp4|mp3|css|js|json|xml|txt|woff2?|ttf|docx?|xlsx?)$/i;
const WEIGHT = { critical: 10, high: 5, medium: 2, low: 0.5 };

// ---------- safety ----------
export function hostAllowed(host, domain) {
  host = host.toLowerCase();
  return host === domain || host.endsWith("." + domain);
}
export function safeUrl(raw, base, domain) {
  let u;
  try { u = new URL(raw, base); } catch (e) { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "80" && u.port !== "443") return null;
  if (/^[\d.]+$/.test(u.hostname) || u.hostname.includes(":") || u.hostname === "localhost") return null; // no IP literals
  if (!hostAllowed(u.hostname, domain)) return null;
  u.hash = "";
  return u;
}
async function fetchOnce(env, u, method = "GET") {
  // CRAWL_TEST_ORIGIN is only set by the automated tests, to point the crawler at a local test site.
  const target = env.CRAWL_TEST_ORIGIN ? env.CRAWL_TEST_ORIGIN + u.pathname + u.search : u.toString();
  return fetch(target, { method, redirect: "manual", headers: { "user-agent": UA, accept: "text/html,*/*;q=0.5" }, signal: AbortSignal.timeout(8000) });
}
// follows up to 5 redirects, each one re-checked against the domain rule; a redirect back to an address already visited is a loop
export async function fetchChain(env, u, domain) {
  let cur = u, hops = 0, res; const visited = new Set([u.toString()]);
  for (;;) {
    res = await fetchOnce(env, cur);
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      const nxt = safeUrl(res.headers.get("location"), cur, domain);
      if (!nxt) return { res, final: cur, hops, blocked: "outside" };
      if (visited.has(nxt.toString())) return { res, final: cur, hops, blocked: "loop" };
      if (hops >= 5) return { res, final: cur, hops, blocked: "too_long" };
      await res.body?.cancel();
      visited.add(nxt.toString()); cur = nxt; hops++;
      continue;
    }
    return { res, final: cur, hops, blocked: "" };
  }
}

// Reads at most `max` bytes of a response body (a huge file on the site cannot use up memory).
export async function readCapped(res, max) {
  if (!res.body) return "";
  const reader = res.body.getReader(), dec = new TextDecoder(); let out = "", n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length; out += dec.decode(value, { stream: true });
    if (n >= max) { await reader.cancel(); break; }
  }
  return out.slice(0, max);
}
function capBody(res, max) {
  let n = 0;
  const cap = new TransformStream({ transform(chunk, c) { n += chunk.length; if (n > max) c.terminate(); else c.enqueue(chunk); } });
  return new Response(res.body.pipeThrough(cap), { status: res.status, headers: res.headers });
}

// ---------- robots.txt (RFC 9309 rules: groups, * and $ wildcards, longest match wins, Allow wins a tie) ----------
const BOT = "babaseobot";
function patternToRegex(p) {
  const end = p.endsWith("$"); if (end) p = p.slice(0, -1);
  const re = p.split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  return new RegExp("^" + re + (end ? "$" : ""));
}
export function parseRobots(text) {
  const groups = []; let cur = null, lastWasAgent = false;
  for (const line of text.split(/\r?\n/)) {
    const m = line.replace(/#.*/, "").match(/^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*$/);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2];
    if (k === "user-agent") { if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(v.toLowerCase()); lastWasAgent = true; continue; }
    lastWasAgent = false;
    if (cur && (k === "allow" || k === "disallow") && v && v.length < 500) cur.rules.push({ allow: k === "allow", path: v, len: v.length, re: patternToRegex(v) });
  }
  // our own group wins over "*"
  const own = groups.filter((g) => g.agents.some((a) => a !== "*" && BOT.includes(a.replace(/\/.*/, "")) && a.length > 2));
  const chosen = own.length ? own : groups.filter((g) => g.agents.includes("*"));
  return chosen.flatMap((g) => g.rules);
}
export function robotsAllows(rules, pathAndQuery) {
  let best = null;
  for (const r of rules) {
    if (!r.re.test(pathAndQuery)) continue;
    if (!best || r.len > best.len || (r.len === best.len && r.allow && !best.allow)) best = r;
  }
  return best ? best.allow : true;
}

// ---------- page parsing with HTMLRewriter ----------
async function parsePage(res, pageUrl, domain) {
  const d = { title: "", description: "", canonical: "", robots: "", viewport: false, lang: "", h: { h1: 0, h2: 0, h3: 0, h4: 0, h5: 0, h6: 0 }, h1text: "", imgs: 0, imgNoAlt: 0, links: [], ld: [], order: [] };
  let titleBuf = "", h1Buf = "", ldBuf = "";
  const rw = new HTMLRewriter()
    .on("html", { element(e) { d.lang = e.getAttribute("lang") || ""; } })
    .on("title", { text(t) { if (titleBuf.length < 500) titleBuf += t.text; } })
    .on("meta", { element(e) {
      const n = (e.getAttribute("name") || "").toLowerCase();
      if (n === "description" && !d.description) d.description = e.getAttribute("content") || "";
      if (n === "robots") d.robots += " " + (e.getAttribute("content") || "").toLowerCase();
      if (n === "viewport") d.viewport = true;
    } })
    .on("link", { element(e) { if ((e.getAttribute("rel") || "").toLowerCase() === "canonical" && !d.canonical) d.canonical = e.getAttribute("href") || ""; } })
    .on("h1,h2,h3,h4,h5,h6", { element(e) { d.h[e.tagName]++; d.order.push(Number(e.tagName[1])); }, text(t) { /* h1 text handled below */ } })
    .on("h1", { text(t) { if (h1Buf.length < 300) h1Buf += t.text; } })
    .on("img", { element(e) { d.imgs++; if (!(e.getAttribute("alt") || "").trim() && e.getAttribute("role") !== "presentation") d.imgNoAlt++; } })
    .on("a[href]", { element(e) { if (d.links.length < 400) d.links.push(e.getAttribute("href")); } })
    .on('script[type="application/ld+json"]', { element() { ldBuf = ""; d.ld.push(null); }, text(t) { ldBuf += t.text; if (t.lastInTextNode) { try { d.ld[d.ld.length - 1] = JSON.parse(ldBuf); } catch (e) { d.ld[d.ld.length - 1] = false; } } } });
  await rw.transform(res).arrayBuffer();
  d.title = titleBuf.replace(/\s+/g, " ").trim();
  d.h1text = h1Buf.replace(/\s+/g, " ").trim();
  d.description = d.description.trim();
  return d;
}

// ---------- the crawl ----------
export async function crawl(env, domain, maxPages) {
  const t0 = Date.now();
  const origin = new URL("https://" + domain + "/");
  const out = { pages: [], issues: [], edges: [], passed: [], meta: { robots: "missing", sitemap: "missing", sitemapUrls: 0, https: true, blockedByRobots: 0, externalChecked: 0 } };
  const issue = (code, severity, url, detail = "") => out.issues.push({ code, severity, url, detail });

  // robots.txt and sitemap
  let rules = [], stop = "";
  try {
    const r = await fetchChain(env, new URL("/robots.txt", origin), domain);
    if (r.res.status === 200) { out.meta.robots = "found"; const txt = await readCapped(r.res, 100000); rules = parseRobots(txt); out.meta.sitemapLines = [...txt.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]).slice(0, 3); }
    else if (r.res.status >= 500) { await r.res.body?.cancel(); out.meta.robots = "error"; rules = [{ allow: false, path: "/", len: 1, re: /^\// }]; stop = "robots_unavailable"; issue("robots_missing", "low", origin + "robots.txt", "robots.txt returned " + r.res.status + ". Search engines treat this as 'crawling not allowed', so the crawl was stopped."); }
    else { await r.res.body?.cancel(); issue("robots_missing", "low", origin + "robots.txt", "robots.txt returned " + r.res.status); }
  } catch (e) { out.meta.robots = "error"; rules = [{ allow: false, path: "/", len: 1, re: /^\// }]; stop = "robots_unavailable"; issue("robots_missing", "low", origin + "robots.txt", "robots.txt could not be read, so the crawl was stopped to stay safe."); }
  const smUrl = safeUrl((out.meta.sitemapLines && out.meta.sitemapLines[0]) || "/sitemap.xml", origin, domain) || new URL("/sitemap.xml", origin);
  try {
    const r = await fetchChain(env, smUrl, domain);
    if (r.res.status === 200) {
      const xml = await readCapped(r.res, 2000000);
      const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
      if (!/<(urlset|sitemapindex)[\s>]/.test(xml) || !locs.length) issue("sitemap_invalid", "high", smUrl.toString(), "The sitemap has no valid <urlset> with <loc> entries.");
      else { out.meta.sitemap = "valid"; out.meta.sitemapUrls = locs.length; out.sitemapLocs = locs.slice(0, 200); }
    } else { await r.res.body?.cancel(); issue("sitemap_missing", "medium", smUrl.toString(), "Sitemap returned " + r.res.status); }
  } catch (e) { issue("sitemap_missing", "medium", smUrl.toString(), "Sitemap could not be read"); }

  // BFS
  const seen = new Map(); // url -> depth
  const queue = [{ url: origin, depth: 0, from: null }];
  seen.set(origin.toString(), 0);
  const byUrl = new Map();
  const inbound = new Map();
  const sitemapSet = new Set();
  for (const loc of (out.sitemapLocs || [])) { const su = safeUrl(loc, origin, domain); if (!su || SKIP_EXT.test(su.pathname)) continue; su.search = ""; const k = su.toString(); sitemapSet.add(k); if (!seen.has(k) && seen.size < maxPages * 3) { seen.set(k, 1); queue.push({ url: su, depth: 1, from: "sitemap" }); } }
  const ext = new Set();
  while (queue.length && out.pages.length < maxPages && Date.now() - t0 < 20000) {
    const { url, depth, from } = queue.shift();
    if (!robotsAllows(rules, url.pathname + url.search)) { out.meta.blockedByRobots++; continue; }
    let r;
    try { r = await fetchChain(env, url, domain); }
    catch (e) { out.pages.push({ url: url.toString(), status: 0, depth, hops: 0, note: "No answer (timeout or connection error)" }); issue("unreachable", "critical", url.toString(), "The page did not answer in time."); continue; }
    const { res, final, hops } = r;
    const page = { url: url.toString(), status: res.status, depth, hops, final: final.toString() };
    if (r.blocked) {
      await res.body?.cancel();
      if (r.blocked === "loop") issue("redirect_loop", "critical", page.url, "This address redirects in a circle and never reaches a page.");
      else if (r.blocked === "too_long") issue("redirect_chain", "high", page.url, "More than 5 redirects in a row; the crawler stopped following.");
      else issue("redirect_external", "low", page.url, "Redirects to another website or an address that is not crawled.");
      page.note = "Redirect not followed (" + r.blocked + ")"; out.pages.push(page); byUrl.set(page.url, page); continue;
    }
    if (hops > 0) { // a redirecting address is judged by the page it lands on, which is crawled under its own address
      const fk = final.toString(); if (!seen.has(fk) && seen.size < maxPages * 3) { seen.set(fk, depth); queue.push({ url: final, depth, from: page.url }); }
      await res.body?.cancel(); out.pages.push(page); byUrl.set(page.url, page); continue;
    }
    if (url.protocol === "http:") out.meta.https = false;
    const ct = res.headers.get("content-type") || "";
    const len = Number(res.headers.get("content-length") || 0);
    if (res.status === 200 && /text\/html/i.test(ct) && len < 3000000) {
      const d = await parsePage(capBody(res, 3000000), final, domain);
      Object.assign(page, { title: d.title, description: d.description, h1: d.h1text, canonical: d.canonical, noindex: /noindex/.test(d.robots), h1count: d.h.h1, imgNoAlt: d.imgNoAlt, imgs: d.imgs, viewport: d.viewport, lang: d.lang, order: d.order, ld: d.ld });
      for (const href of d.links) {
        if (!href || /^(mailto:|tel:|javascript:|#)/i.test(href)) continue;
        const nu = safeUrl(href, final, domain);
        if (!nu) { try { const x = new URL(href, final); if (/^https?:$/.test(x.protocol) && !/^[\d.]+$/.test(x.hostname) && ext.size < 40) ext.add(x.origin + x.pathname); } catch (e) {} continue; }
        if (SKIP_EXT.test(nu.pathname)) continue;
        nu.search = "";
        const key = nu.toString();
        if (out.edges.length < 400) out.edges.push({ src: page.url, dst: key });
        if (!inbound.has(key)) inbound.set(key, page.url);
        if (!seen.has(key) && seen.size < maxPages * 3 && depth < 4) { seen.set(key, depth + 1); queue.push({ url: nu, depth: depth + 1, from: page.url }); }
      }
    } else { await res.body?.cancel(); }
    out.pages.push(page); byUrl.set(page.url, page);
    await new Promise((r) => setTimeout(r, 120)); // be gentle
  }
  if (!stop && queue.length) stop = out.pages.length >= maxPages ? "page_limit" : "time_limit";
  out.complete = !stop; out.stopReason = stop; out.notCrawled = queue.length;
  // external link check (HEAD, small sample)
  const brokenExt = [];
  for (const e of [...ext].slice(0, 8)) {
    try { const x = await fetch(e, { method: "HEAD", redirect: "follow", headers: { "user-agent": UA }, signal: AbortSignal.timeout(5000) }); out.meta.externalChecked++; if (x.status >= 400 && x.status !== 405 && x.status !== 403 && x.status !== 429) brokenExt.push([e, x.status]); }
    catch (err) { /* skip: could be a blocked or private address, not counted as broken */ }
    if (env.CRAWL_TEST_ORIGIN) break; // tests never leave the machine
  }
  brokenExt.forEach(([u, s]) => issue("broken_external_link", "medium", u, "External link returned " + s));

  // ---------- checks ----------
  const html = out.pages.filter((p) => p.title !== undefined);
  const titles = new Map(), descs = new Map();
  for (const p of out.pages) {
    if (p.status >= 500) issue("server_error", "critical", p.url, "Server error " + p.status);
    else if (p.status >= 400) issue("broken_link", "critical", p.url, `Returns ${p.status}.` + (inbound.get(p.url) ? " Linked from " + inbound.get(p.url) : ""));
    if (p.hops >= 2) issue("redirect_chain", "medium", p.url, p.hops + " redirects in a row before the final page.");
  }
  if (!out.meta.https) issue("not_https", "critical", origin.toString(), "The site answered over http. Use https everywhere.");
  // Orphan pages: listed in the sitemap, crawled, but no crawled page links to them. Only reported when the crawl finished,
  // otherwise a page could simply be linked from a page we did not reach.
  if (out.complete) for (const p of html) { if (sitemapSet.has(p.url) && p.url !== origin.toString() && !inbound.has(p.url)) issue("orphan_page", "low", p.url, "In the sitemap, but no page of your website links to it."); }
  for (const p of html) {
    if (!p.title) issue("missing_title", "high", p.url, "No <title>.");
    else { if (p.title.length > 60) issue("title_long", "low", p.url, p.title.length + " characters."); titles.set(p.title, [...(titles.get(p.title) || []), p.url]); }
    if (!p.description) issue("missing_description", "medium", p.url, "No meta description.");
    else descs.set(p.description, [...(descs.get(p.description) || []), p.url]);
    if (p.h1count === 0) issue("missing_h1", "high", p.url, "No H1 heading.");
    else if (p.h1count > 1) issue("multiple_h1", "medium", p.url, p.h1count + " H1 headings.");
    let prev = 0, skip = false; for (const l of p.order) { if (prev && l > prev + 1) skip = true; prev = l; } if (skip) issue("heading_skip", "low", p.url, "A heading level is skipped.");
    if (p.noindex) issue("noindex", "high", p.url, "Page is set to noindex but is linked from your site.");
    if (!p.canonical) issue("canonical_missing", "low", p.url, "No canonical link.");
    else { try { const c = new URL(p.canonical, p.url); if (c.protocol !== "https:") issue("canonical_not_https", "high", p.url, "Canonical points to " + c); else if (c.origin + c.pathname.replace(/\/$/, "") !== new URL(p.url).origin + new URL(p.url).pathname.replace(/\/$/, "")) issue("canonical_other", "medium", p.url, "Canonical points to a different address: " + c); } catch (e) { issue("canonical_invalid", "high", p.url, "Canonical is not a valid address."); } }
    if (p.imgNoAlt) issue("images_no_alt", "medium", p.url, p.imgNoAlt + " of " + p.imgs + " images have no ALT text.");
    if (!p.viewport) issue("no_viewport", "high", p.url, "No viewport meta tag (mobile layout).");
    if (!p.lang) issue("no_lang", "low", p.url, "No lang attribute on <html>.");
    if (!p.ld.length) issue("no_schema", "low", p.url, "No structured data found.");
    else if (p.ld.some((x) => x === false)) issue("invalid_schema", "high", p.url, "A JSON-LD block is not valid JSON.");
    if (p.depth > 3) issue("deep_page", "low", p.url, "Needs " + p.depth + " clicks from the home page.");
  }
  for (const [t, urls] of titles) if (urls.length > 1) urls.forEach((u) => issue("duplicate_title", "medium", u, `Same title on ${urls.length} pages: "${t.slice(0, 80)}"`));
  for (const [t, urls] of descs) if (urls.length > 1) urls.forEach((u) => issue("duplicate_description", "medium", u, `Same description on ${urls.length} pages.`));
  // passed checks
  const has = (c) => out.issues.some((i) => i.code === c);
  [["https_everywhere", "not_https"], ["no_broken_pages", "broken_link"], ["titles_present", "missing_title"], ["descriptions_present", "missing_description"], ["one_h1_per_page", "missing_h1"], ["images_have_alt", "images_no_alt"], ["indexable", "noindex"], ["sitemap_valid", "sitemap_invalid"], ["robots_found", "robots_missing"]].forEach(([name, code]) => { if (!has(code) && !(name === "sitemap_valid" && has("sitemap_missing"))) out.passed.push(name); });
  const pen = out.issues.reduce((s, i) => s + (WEIGHT[i.severity] || 0), 0);
  const denom = out.pages.length * 4 + 10;
  const raw = Math.max(0, Math.round(100 - (pen * 100) / denom));
  // Checks this audit does not run. Because of them a perfect score is never shown (the most it can say is 99).
  const notTested = ["core_web_vitals", "page_speed", "image_file_size", "backlinks", "index_status", "javascript_rendering"];
  out.score = Math.min(raw, 99);
  out.scoreInfo = { formula: "100 - (penalty x 100 / (pages x 4 + 10)), never below 0 and never above 99", penalty: pen, pages: out.pages.length, denominator: denom, weights: WEIGHT, raw, capped: raw > 99, notTested, complete: out.complete };
  out.ms = Date.now() - t0;
  return out;
}

// Crawls the website and saves the audit rows. Used by the button and by the scheduled (Cron) run.
async function storeAudit(env, p, id, limit) {
    let result;
    try { result = await crawl(env, p.domain, limit); }
    catch (e) { await env.DB.prepare("UPDATE audits SET status='failed', finished_at=? WHERE id=?").bind(now(), id).run(); throw new HttpError(502, "The crawl failed. Try again later."); }
    const counts = {}; result.issues.forEach((i) => { counts[i.severity] = (counts[i.severity] || 0) + 1; });
    const codes = {}; result.issues.forEach((i) => { codes[i.code] = (codes[i.code] || 0) + 1; });
    const summary = { counts, codes, passed: result.passed, complete: result.complete, stopReason: result.stopReason, notCrawled: result.notCrawled, scoreInfo: result.scoreInfo, meta: { ...result.meta, sitemapLines: undefined }, ms: result.ms, limitPages: limit };
    const st = [];
    st.push(env.DB.prepare("UPDATE audits SET status=?, pages=?, score=?, summary=?, finished_at=? WHERE id=?").bind(result.complete ? "done" : "partial", result.pages.length, result.score, JSON.stringify(summary), now(), id));
    for (const pg of result.pages) st.push(env.DB.prepare("INSERT INTO audit_pages (audit_id, url, status, depth, title, description, h1, canonical, noindex, hops, note) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(id, pg.url, pg.status ?? 0, pg.depth, (pg.title || "").slice(0, 300), (pg.description || "").slice(0, 400), (pg.h1 || "").slice(0, 200), (pg.canonical || "").slice(0, 300), pg.noindex ? 1 : 0, pg.hops || 0, pg.note || null));
    for (const i of result.issues.slice(0, 600)) st.push(env.DB.prepare("INSERT INTO audit_issues (audit_id, code, severity, url, detail) VALUES (?,?,?,?,?)").bind(id, i.code, i.severity, i.url.slice(0, 400), (i.detail || "").slice(0, 400)));
    for (const e of result.edges) st.push(env.DB.prepare("INSERT INTO audit_edges (audit_id, src, dst) VALUES (?,?,?)").bind(id, e.src.slice(0, 400), e.dst.slice(0, 400)));
    for (let i = 0; i < st.length; i += 90) await env.DB.batch(st.slice(i, i + 90));
    await env.DB.prepare("DELETE FROM audits WHERE project_id = ? AND id NOT IN (SELECT id FROM audits WHERE project_id = ? ORDER BY started_at DESC LIMIT 10)").bind(p.id, p.id).run();
  return { result, counts, status: result.complete ? "done" : "partial" };
}

// ---------- routes ----------
export async function auditRoutes(request, env, url, h) {
  const path = url.pathname, m = request.method;
  let mm = path.match(/^\/api\/projects\/([A-Za-z0-9-]{1,60})\/audits$/);
  if (mm && m === "POST") {
    const u = await h.requireUser(env, request);
    const p = await h.ownedProject(env, u.id, mm[1]);
    requireVerified(p);
    await rateLimit(env, "audit:" + u.id, 10, 86400);
    const limit = (LIMITS[u.plan] || LIMITS.free).pages;
    await env.DB.prepare("UPDATE audits SET status='failed', finished_at=? WHERE project_id = ? AND status='running' AND started_at <= ?").bind(now(), p.id, now() - 120).run();
    const id = uid(), t = now();
    // one statement: starts the audit only if none is running, so two parallel requests cannot both start
    const ins = await env.DB.prepare("INSERT INTO audits (id, project_id, status, started_at) SELECT ?1, ?2, 'running', ?3 WHERE NOT EXISTS (SELECT 1 FROM audits WHERE project_id = ?2 AND status = 'running' AND started_at > ?4)").bind(id, p.id, t, t - 120).run();
    if (!ins.meta.changes) throw new HttpError(409, "An audit for this website is already running. Wait for it to finish.");
    const { result, counts } = await storeAudit(env, p, id, limit);
    await audit(env, request, u.id, "audit_run", p.id);
    return json({ audit: { id, score: result.score, pages: result.pages.length, counts, complete: result.complete, stopReason: result.stopReason } }, 201);
  }
  if (mm && m === "GET") {
    const u = await h.requireUser(env, request);
    const p = await h.ownedProject(env, u.id, mm[1]);
    const rows = await env.DB.prepare("SELECT id, status, pages, score, started_at, finished_at, summary FROM audits WHERE project_id = ? ORDER BY started_at DESC, rowid DESC LIMIT 10").bind(p.id).all();
    return json({ audits: rows.results.map((r) => ({ ...r, summary: JSON.parse(r.summary) })) });
  }
  mm = path.match(/^\/api\/projects\/([A-Za-z0-9-]{1,60})\/schedule$/);
  if (mm && m === "PUT") {
    const u = await h.requireUser(env, request);
    const p = await h.ownedProject(env, u.id, mm[1]);
    const b = await h.body(request);
    if (!["off", "weekly", "monthly"].includes(b.schedule)) throw new HttpError(400, "Schedule must be off, weekly or monthly.");
    await env.DB.prepare("UPDATE projects SET audit_schedule = ?, alert_email = ? WHERE id = ? AND user_id = ?").bind(b.schedule, b.alerts === false ? 0 : 1, p.id, u.id).run();
    await audit(env, request, u.id, "schedule_set", p.id + ":" + b.schedule);
    return json({ ok: true, audit_schedule: b.schedule, alert_email: b.alerts === false ? 0 : 1 });
  }
  mm = path.match(/^\/api\/audits\/([A-Za-z0-9-]{1,60})$/);
  if (mm && m === "GET") {
    const u = await h.requireUser(env, request);
    const a = await env.DB.prepare("SELECT a.* FROM audits a JOIN projects p ON p.id = a.project_id WHERE a.id = ? AND p.user_id = ?").bind(mm[1], u.id).first();
    if (!a) throw new HttpError(404, "Audit not found.");
    const page = Math.max(1, Number(url.searchParams.get("page")) || 1), per = 25;
    const sev = url.searchParams.get("severity"), q = (url.searchParams.get("q") || "").slice(0, 80);
    let where = "audit_id = ?", args = [a.id];
    if (["critical", "high", "medium", "low"].includes(sev)) { where += " AND severity = ?"; args.push(sev); }
    if (q) { where += " AND (url LIKE ? OR code LIKE ? OR detail LIKE ?)"; const like = "%" + q.replace(/[%_]/g, "") + "%"; args.push(like, like, like); }
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM audit_issues WHERE ${where}`).bind(...args).first()).n;
    const issues = await env.DB.prepare(`SELECT code, severity, url, detail FROM audit_issues WHERE ${where} ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, code LIMIT ? OFFSET ?`).bind(...args, per, (page - 1) * per).all();
    const pages = await env.DB.prepare("SELECT url, status, depth, title, hops FROM audit_pages WHERE audit_id = ? LIMIT 100").bind(a.id).all();
    const edges = await env.DB.prepare("SELECT src, dst FROM audit_edges WHERE audit_id = ?").bind(a.id).all();
    const prev = await env.DB.prepare("SELECT id, score, summary FROM audits WHERE project_id = ? AND status='done' AND started_at < ? ORDER BY started_at DESC LIMIT 1").bind(a.project_id, a.started_at).first();
    let compare = null;
    if (prev) { const ps = JSON.parse(prev.summary).codes || {}, cs = JSON.parse(a.summary).codes || {}; const all = new Set([...Object.keys(ps), ...Object.keys(cs)]); const fixed = [], added = []; all.forEach((c) => { const d = (cs[c] || 0) - (ps[c] || 0); if (d < 0) fixed.push([c, -d]); if (d > 0) added.push([c, d]); }); compare = { previous_score: prev.score, fixed, added }; }
    return json({ audit: { id: a.id, status: a.status, pages: a.pages, score: a.score, started_at: a.started_at, summary: JSON.parse(a.summary) }, issues: issues.results, total, page, per, crawled: pages.results, edges: edges.results, compare });
  }
  return null;
}

// ---------- scheduled audits (Cloudflare Cron Trigger) ----------
const EVERY = { weekly: 7 * 86400 - 3600, monthly: 30 * 86400 - 3600 };
const PER_RUN = 2; // a crawl makes many requests; keep each cron run small
export async function maintenance(env) {
  const t = now();
  for (const [q, ...a] of [
    ["DELETE FROM rate_limits WHERE window_start < ?", t - 2 * 86400], ["DELETE FROM sessions WHERE expires_at < ?", t],
    ["DELETE FROM oauth_states WHERE expires_at < ?", t], ["DELETE FROM auth_tokens WHERE expires_at < ?", t - 86400],
    ["DELETE FROM google_cache WHERE fetched_at < ?", t - 30 * 86400], ["DELETE FROM audit_log WHERE created_at < ?", t - 180 * 86400],
  ]) await env.DB.prepare(q).bind(...a).run();
}
export async function scheduledAudits(env) {
  try { await maintenance(env); } catch (e) { /* cleanup must never block audits */ }
  const t = now(), limit = LIMITS.free.pages, ran = [];
  const due = await env.DB.prepare(`SELECT p.id, p.domain, p.name, p.user_id, p.audit_schedule, p.alert_email, u.email, u.name AS uname, u.email_verified
    FROM projects p JOIN users u ON u.id = p.user_id
    WHERE p.audit_schedule != 'off' AND p.archived = 0 AND p.verified_at IS NOT NULL
      AND COALESCE((SELECT MAX(started_at) FROM audits WHERE project_id = p.id), 0) < CASE p.audit_schedule WHEN 'weekly' THEN ?1 ELSE ?2 END
    ORDER BY COALESCE((SELECT MAX(started_at) FROM audits WHERE project_id = p.id), 0) LIMIT ${PER_RUN}`).bind(t - EVERY.weekly, t - EVERY.monthly).all();
  for (const p of due.results) {
    const id = uid();
    const prev = await env.DB.prepare("SELECT score, summary FROM audits WHERE project_id = ? AND status IN ('done','partial') ORDER BY started_at DESC, rowid DESC LIMIT 1").bind(p.id).first();
    const ins = await env.DB.prepare("INSERT INTO audits (id, project_id, status, started_at) SELECT ?1, ?2, 'running', ?3 WHERE NOT EXISTS (SELECT 1 FROM audits WHERE project_id = ?2 AND status = 'running' AND started_at > ?4)").bind(id, p.id, t, t - 120).run();
    if (!ins.meta.changes) continue;
    try {
      const { result, counts } = await storeAudit(env, p, id, limit);
      const before = prev ? JSON.parse(prev.summary).counts || {} : null;
      const crit = counts.critical || 0, dropped = prev && prev.score - result.score >= 10;
      const worse = prev ? crit > (before.critical || 0) : crit > 0;
      let emailed = false;
      if ((worse || dropped) && p.alert_email && p.email_verified) {
        const link = env.APP_URL ? `\nOpen the audit: ${String(env.APP_URL).replace(/\/$/, "")}/#audit\n` : "";
        emailed = await sendMail(env, p.email, `SEO alert for ${p.domain}`, `Hello ${String(p.uname).slice(0, 80)},\n\nThe automatic audit of ${p.domain} found changes:\n` +
          `- Score: ${result.score}/100` + (prev ? ` (was ${prev.score})` : "") + `\n- Critical issues: ${crit}` + (prev ? ` (was ${before.critical || 0})` : "") + `\n- High issues: ${counts.high || 0}\n` +
          (result.complete ? "" : "- Note: this audit was partial, so numbers cover only the pages that were checked.\n") + link + "\nYou get this because automatic audits with alerts are on for this website. Turn them off under SEO Audit.");
      }
      await env.DB.prepare("INSERT INTO audit_log (user_id, action, detail, ip_hash, created_at) VALUES (?, 'scheduled_audit', ?, 'cron', ?)").bind(p.user_id, (p.id + ":" + (emailed ? "alert_sent" : "no_alert")).slice(0, 200), now()).run();
      ran.push({ project: p.id, score: result.score, emailed });
    } catch (e) { /* storeAudit marks the audit failed; it is tried again at the next period */ }
  }
  return ran;
}
