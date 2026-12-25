// Header behaviour: notifications, profile menu, global search, date range. Everything shown here is computed from real state; nothing is invented.
(function(){
const weak=(navigator.hardwareConcurrency||4)<=3||(navigator.deviceMemory||4)<=2||(navigator.connection&&navigator.connection.saveData);
if(weak)document.documentElement.classList.add("lowfx");

// ---- popovers (one open at a time, close on outside click / Escape) ----
const pops=[["bell","notes"],["profbtn","profpop"],["gsearch","gres"]];
function closeAll(except){pops.forEach(([b,p])=>{if(p!==except){$(p).classList.remove("on");if(b!=="gsearch")$(b).setAttribute("aria-expanded","false")}})}
function toggle(b,p){const on=!$(p).classList.contains("on");closeAll(on?p:null);$(p).classList.toggle("on",on);$(b).setAttribute("aria-expanded",on)}
$("bell").onclick=e=>{e.stopPropagation();toggle("bell","notes")};
$("profbtn").onclick=e=>{e.stopPropagation();toggle("profbtn","profpop")};
document.addEventListener("click",e=>{if(!e.target.closest(".pw"))closeAll(null)});
addEventListener("keydown",e=>{if(e.key==="Escape")closeAll(null)});
$("profpop").addEventListener("click",e=>{if(e.target.closest("a,button"))closeAll(null)});

// ---- date range ----
$("dr").onchange=()=>{D.days=+$("dr").value;if(typeof loadAll==="function")loadAll(false)};
const _vt=window.onView;window.onView=function(id){$("dr").value=String(D.days);_vt(id)};

// ---- notifications: real status messages only ----
window.refreshNotes=function(){
  const items=[],p=cur(),g=D.g;
  if(user&&!user.email_verified&&cfg.email_enabled)items.push(["Confirm your email","We sent you a link. You can send it again under Settings.","#settings"]);
  if(!projects.filter(x=>!x.archived).length)items.push(["Add your first website","Open Websites and add the site you want to analyse.","#projects"]);
  if(g&&!g.configured)items.push(["Google is not set up on this server","The server owner must add the Google keys (README, Google setup).","#integrations"]);
  else if(g&&g.needs_reconnect)items.push(["Google sign-in expired","Reconnect Google to refresh Search Console and Analytics data.","#integrations"]);
  else if(g&&!g.connected&&p)items.push(["Google is not connected","Connect your account to see traffic, keywords and positions.","#integrations"]);
  else if(g&&g.connected&&p&&!p.gsc_site&&!p.ga4_property)items.push(["Choose Google properties","Pick a Search Console and a GA4 property for "+p.name+".","#integrations"]);
  if(D.gscErr&&g&&g.connected)items.push(["Search Console problem",D.gscErr,"#integrations"]);
  if(D.ga4Err&&g&&g.connected)items.push(["Google Analytics problem",D.ga4Err,"#integrations"]);
  if(p&&!D.loading){
    if(!D.audits.length)items.push(["No SEO audit yet","Run an audit to see technical issues for "+p.domain+".","#audit"]);
    else{const a=D.audit&&D.audit.audit;if(a){const s=a.summary||{};
      if(s.complete===false)items.push(["Last audit was partial","It stopped early, so the results do not cover the whole site.","#audit"]);
      const c=(s.counts||{}).critical||0;if(c)items.push([c+" critical issue"+(c>1?"s":"")+" found","Fix these first. Open the audit for details.","#audit"])}}}
  const n=$("bellN");n.textContent=items.length;n.hidden=!items.length;
  const box=$("notes");box.replaceChildren(el("h4",{text:"Notifications"}));
  if(!items.length)box.append(el("div",{class:"empty",text:"Nothing needs your attention."}));
  items.forEach(([t,d,h])=>box.append(el("a",{class:"it",href:h},el("b",{text:t}),el("small",{text:d}))));
  box.append(el("p",{style:"margin:8px 6px 0;font-size:12px;color:var(--mu)",text:"Shown from your current data. Email alerts are not built yet."}))
};

// ---- global search: pages, websites, Search Console keywords ----
const gs=$("gsearch"),gr=$("gres");
function results(q){
  q=q.trim().toLowerCase();const out=[];if(!q)return out;
  VIEWS.forEach(v=>{if(v[1].toLowerCase().includes(q))out.push(["Page",v[1],"",()=>{location.hash="#"+v[0]}])});
  projects.filter(x=>!x.archived&&(x.name.toLowerCase().includes(q)||x.domain.includes(q))).forEach(x=>out.push(["Website",x.name,x.domain,()=>{active=x.id;save();renderAll();location.hash="#dashboard"}]));
  if(D.gsc)D.gsc.queries.filter(r=>r.key.toLowerCase().includes(q)).slice(0,5).forEach(r=>out.push(["Keyword",r.key,"position "+NF(r.position),()=>{kwQ=r.key;location.hash="#keywords";if(curView==="keywords")renderKw()}]));
  return out.slice(0,10)}
function draw(){const r=results(gs.value);gr.replaceChildren();if(!gs.value.trim()){gr.classList.remove("on");return}
  closeAll("gres");
  if(!r.length)gr.append(el("div",{class:"empty",text:"No matches."}));
  r.forEach(x=>{const b=el("button",{class:"it",type:"button",role:"option"},el("b",{text:x[1]}),el("small",{text:x[0]+(x[2]?" · "+x[2]:"")}));b.onclick=()=>{gs.value="";gr.classList.remove("on");x[3]()};gr.append(b)});
  gr.classList.add("on")}
gs.oninput=draw;gs.onkeydown=e=>{if(e.key==="Enter"){const b=gr.querySelector("button");if(b)b.click()}};
})();
