// Password reset and email verification against a mock mail API (/tmp/mock2.mail). Not a test of a real mail provider.
import fs from "node:fs";
const BASE = process.env.BASE || "http://localhost:8787";
let pass = 0, fail = 0;
const ck = (n, ok, d = "") => { ok ? pass++ : fail++; console.log((ok ? "PASS" : "FAIL") + " | " + n + (d ? " | " + String(d).slice(0, 160) : "")); };
const mode = (m) => fs.writeFileSync("/tmp/gmode2", m);
class C { constructor() { this.cookie = ""; }
  async req(method, path, data) { const headers = { "x-bsa": "1", "content-type": "application/json" }; if (this.cookie) headers.cookie = this.cookie;
    const r = await fetch(BASE + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0]; let j = {}; try { j = await r.json(); } catch (e) {} return { s: r.status, j, text: JSON.stringify(j) }; } }
const mails = () => fs.existsSync("/tmp/mock2.mail") ? fs.readFileSync("/tmp/mock2.mail", "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const tokenIn = (mail, kind) => (mail.text.match(new RegExp("#" + kind + "=([A-Za-z0-9_-]+)")) || [])[1];
mode("ok"); fs.writeFileSync("/tmp/mock2.mail", "");
const run = Date.now().toString(36), email = `ac${run}@example.com`, pw1 = "first-long-password", pw2 = "second-long-password";
const A = new C();
let r = await A.req("GET", "/api/auth/config"); ck("config says email is enabled", r.j.email_enabled === true);
r = await A.req("POST", "/api/auth/register", { email, name: "Amir", password: pw1 }); ck("register ok", r.s === 201);
ck("a new account starts unverified", r.j.user.email_verified === 0);
let ms = mails(); ck("verification email was sent to the new address", ms.length === 1 && ms[0].to[0] === email && /#verify=/.test(ms[0].text), JSON.stringify(ms.map((x) => x.subject)));
const vt = tokenIn(ms[0], "verify");
ck("the mail has no HTML and does not contain the password", !/<[a-z]/i.test(ms[0].text) && !ms[0].text.includes(pw1));
r = await new C().req("POST", "/api/auth/verify", { token: "x".repeat(43) }); ck("a wrong verify token is refused", r.s === 400);
r = await new C().req("POST", "/api/auth/verify", { token: vt }); ck("the real verify token works", r.s === 200);
r = await new C().req("POST", "/api/auth/verify", { token: vt }); ck("a verify token works only once", r.s === 400);
r = await A.req("GET", "/api/me"); ck("account now shows verified", r.j.user.email_verified === 1);
r = await A.req("POST", "/api/auth/verify/send"); ck("already verified: nothing to send", r.j.already === true);

// ---- forgot / reset ----
fs.writeFileSync("/tmp/mock2.mail", "");
r = await new C().req("POST", "/api/auth/forgot", { email }); const known = r.text;
ck("forgot: known email gets the generic answer", r.s === 200 && r.j.ok);
r = await new C().req("POST", "/api/auth/forgot", { email: `nobody${run}@example.com` }); ck("forgot: unknown email gets the SAME answer (no account leak)", r.s === 200 && r.text === known);
await new Promise((x) => setTimeout(x, 700));
ms = mails(); ck("only the real account got an email", ms.length === 1 && ms[0].to[0] === email);
const rt = tokenIn(ms[0], "reset"); ck("reset mail carries a token in the # part of the link", !!rt && rt.length >= 40);
const B = new C(); await B.req("POST", "/api/auth/login", { email, password: pw1 });
r = await new C().req("POST", "/api/auth/reset", { token: rt, password: "short" }); ck("new password must be 10+ characters", r.s === 400);
r = await new C().req("POST", "/api/auth/reset", { token: "y".repeat(43), password: pw2 }); ck("a made-up reset token is refused", r.s === 400);
const [x, y] = await Promise.all([new C().req("POST", "/api/auth/reset", { token: rt, password: pw2 }), new C().req("POST", "/api/auth/reset", { token: rt, password: "third-long-password" })]);
ck("two parallel uses of one reset token: exactly one wins", [x.s, y.s].sort().join() === "200,400", x.s + "," + y.s);
const winner = x.s === 200 ? pw2 : "third-long-password";
r = await B.req("GET", "/api/me"); ck("old sessions are signed out after a reset", r.s === 401);
r = await new C().req("POST", "/api/auth/login", { email, password: pw1 }); ck("the old password no longer works", r.s === 401);
r = await new C().req("POST", "/api/auth/login", { email, password: winner }); ck("the new password works", r.s === 200);
r = await new C().req("POST", "/api/auth/reset", { token: rt, password: pw2 }); ck("a used reset token cannot be reused", r.s === 400);
r = await new C().req("POST", "/api/auth/forgot", { email }); r = await new C().req("POST", "/api/auth/forgot", { email }); r = await new C().req("POST", "/api/auth/forgot", { email });
ck("forgot is rate limited per email/IP", r.s === 429, r.s);

// ---- send verification for an unverified user; mail failure; secrets ----
const D = new C(); const e2 = `ad${run}@example.com`; await D.req("POST", "/api/auth/register", { email: e2, name: "D", password: pw1 });
fs.writeFileSync("/tmp/mock2.mail", ""); mode("mailfail"); r = await D.req("POST", "/api/auth/verify/send"); ck("mail provider failure gives a clean 502", r.s === 502, r.s);
ck("errors do not reveal the mail API key", !r.text.includes("rk-test")); mode("ok");
r = await D.req("POST", "/api/auth/verify/send"); ck("resend verification works", r.s === 200 && mails().length === 1);
r = await new C().req("POST", "/api/auth/verify/send"); ck("resend needs sign-in", r.s === 401);
const dbg = await fetch(BASE + "/api/auth/config"); ck("config never exposes keys", !(await dbg.text()).includes("rk-test"));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
