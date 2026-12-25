const r = await fetch((process.env.BASE || "http://localhost:8788") + "/api/auth/register", { method: "POST", headers: { "x-bsa": "1", "content-type": "application/json" }, body: JSON.stringify({ email: "z@example.com", name: "Z", password: "long-enough-pass" }) });
console.log((r.status === 403 ? "PASS" : "FAIL") + " | registration can be closed with ALLOW_REGISTRATION=false (" + r.status + ")");
process.exit(r.status === 403 ? 0 : 1);
