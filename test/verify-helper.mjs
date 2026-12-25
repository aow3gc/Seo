// Test helper: proves ownership of a website to the app by publishing its code on the mock site.
import fs from "node:fs";
export async function verifyProject(client, pid) {
  const list = await client.req("GET", "/api/projects");
  const t = list.j.projects.find((p) => p.id === pid).verify_token;
  fs.writeFileSync("/tmp/verify_token", t);
  const r = await client.req("POST", `/api/projects/${pid}/verify`);
  if (r.s !== 200) throw new Error("verify failed in test helper: " + r.s + JSON.stringify(r.j));
  return r;
}
