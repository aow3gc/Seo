// Phase 3-8 screens: dashboard data, traffic, keywords, technical audit, 3D crawl map, reports, integrations.
const D={g:null,gsc:null,ga4:null,gscErr:"",ga4Err:"",audits:[],audit:null,loading:false,days:28,pid:"",sites:null,aPage:1,aSev:"",aQ:""};
const NF=n=>n===null||n===undefined||Number.isNaN(n)?"—":Number(n).toLocaleString(undefined,{maximumFractionDigits:1});
const chg=(c,p)=>p?Math.round((c-p)/p*1000)/10:null;
const when=t=>t?new Date(t*1000).toLocaleString():"Never";
const SEVN={critical:"Critical",high:"High",medium:"Medium",low:"Low"};
const EXPLAIN={
broken_link:["Broken page","Visitors and search engines hit a dead end, which wastes crawl budget and hurts trust.","Restore the page, or redirect it (301) to the closest working page, and fix links pointing to it.","1"],
server_error:["Server error","The server fails when the page is requested, so it cannot be indexed.","Check server logs and fix the error. If it is temporary, retest later.","1"],
unreachable:["Page did not answer","A slow or failing page may be dropped from search results.","Check hosting speed and uptime for this page.","1"],
not_https:["Site answers over http","Browsers warn about http pages and Google prefers https.","Install an SSL certificate and redirect all http addresses to https.","1"],
missing_title:["Missing title","The title is the main clickable line in search results.","Add a unique <title> of 30 to 60 characters.","2"],
title_long:["Title too long","Long titles are cut off in results.","Shorten the title to about 60 characters.","4"],
duplicate_title:["Duplicate title","Pages with the same title compete and confuse search engines.","Give every page its own title.","3"],
missing_description:["Missing meta description","Google may show random text instead of your summary.","Write a unique description of 70 to 160 characters.","3"],
duplicate_description:["Duplicate description","The same summary on many pages gives users no reason to choose one.","Write a unique description for each page.","3"],
missing_h1:["Missing H1 heading","The main heading tells people and search engines the page topic.","Add exactly one H1 that matches the page topic.","2"],
multiple_h1:["More than one H1","Several main headings blur the topic.","Keep one H1 and turn the others into H2.","3"],
heading_skip:["Heading levels skipped","A broken outline is harder to read and to understand.","Do not jump from H2 to H4.","4"],
orphan_page:["Orphan page (in sitemap, not linked)","Visitors and search engines cannot reach this page by clicking through your site.","Link to it from a related page, or remove it from the sitemap.","4"],
canonical_missing:["No canonical link","Duplicate addresses of this page may compete with each other.","Add a canonical link to the preferred address.","4"],
canonical_other:["Canonical points elsewhere","The page asks search engines to index a different address.","Make sure this is intended. Otherwise point the canonical to the page itself.","3"],
canonical_not_https:["Canonical is not https","It can send search engines to the insecure version.","Use the full https address.","2"],
canonical_invalid:["Canonical is invalid","A broken canonical is ignored.","Use a full, valid address.","2"],
noindex:["Page is noindex","Search engines are told not to list this page, yet your site links to it.","Remove noindex if the page should rank, or stop linking to it.","2"],
images_no_alt:["Images without ALT text","ALT text helps image search and accessibility.","Describe each image in the alt attribute.","3"],
no_viewport:["No viewport tag","The page may not display well on phones.","Add the viewport meta tag.","2"],
no_lang:["No language attribute","Language hints help search engines and screen readers.","Add lang to the <html> tag.","4"],
no_schema:["No structured data","Schema can unlock rich results.","Add schema (Product, Article, Organization) where it fits.","5"],
invalid_schema:["Invalid structured data","Broken JSON-LD is ignored by search engines.","Fix the JSON syntax.","2"],
redirect_chain:["Redirect chain","Each extra redirect slows the page and loses link strength.","Link straight to the final address.","3"],
deep_page:["Page is deep in the site","Pages many clicks away are crawled less often.","Link to it from higher-level pages.","4"],
robots_missing:["robots.txt missing","Without it you cannot guide crawlers.","Add a robots.txt and list your sitemap.","4"],
sitemap_missing:["Sitemap missing","A sitemap helps search engines find all pages.","Create /sitemap.xml and list it in robots.txt.","3"],
sitemap_invalid:["Sitemap is invalid","Search engines cannot read a broken sitemap.","Fix the XML so it has a valid <urlset> with <loc> entries.","2"],
redirect_loop:["Redirect loop","The address redirects in a circle, so neither visitors nor search engines ever reach a page.","Fix the redirect rules so the address ends at a real page.","1"],
redirect_external:["Redirect leaves the site or is not followed","The crawler only follows redirects that stay on your own domain.","Check that the destination is intended.","4"],
broken_external_link:["Broken external link","Links to dead pages look careless.","Update or remove the link.","4"]};
const ex=c=>EXPLAIN[c]||[c,"","",""];
function unav(label,reason){return{v:"—",st:["Unavailable","b-un"],src:reason,sync:"Never",cmp:"n/a",n:label}}
const mi=n=>{const e=el("span",{class:"mi"});e.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+(ICONS[n]||"")+'</svg>';return e};
function metric(n,v,st,src,sync,cmp,ic){const c=el("div",{class:"glass card m tilt"});c.append(el("div",{class:"n"},mi(ic||"dashboard"),el("span",{text:n})),el("div",{class:"v",text:v}),el("span",{class:"badge "+st[1],text:st[0]}),el("dl",{},el("dt",{text:"Source"}),el("dd",{text:src}),el("dt",{text:"Last sync"}),el("dd",{text:sync}),el("dt",{text:"Compared with"}),el("dd",{text:cmp})));return c}
function why(kind){const g=D.g;if(!g)return "Loading…";if(!g.configured)return "Google is not set up on this server (admin step)";if(!g.connected)return g.needs_reconnect?"Google sign-in expired. Reconnect under Google Search Console":"Connect your account: open Google Search Console and press Connect Google";const p=cur();if(!p)return "Add a website first";if(kind==="gsc"&&!p.gsc_site)return "No Search Console property chosen (Google Search Console page)";if(kind==="ga4"&&!p.ga4_property)return "No GA4 property chosen (Google Search Console page)";return (kind==="gsc"?D.gscErr:D.ga4Err)||"No data"}
function cmpText(c,p,lowerBetter){const x=chg(c,p);if(x===null)return "No earlier data";return (x>0?"+":"")+x+"% vs previous "+D.days+" days"+(lowerBetter?" (lower is better)":"")}

// ---------- data ----------
async function loadAll(force){const p=cur();D.pid=p?p.id:"";D.gsc=D.ga4=D.audit=null;D.gscErr=D.ga4Err="";D.audits=[];
try{D.g=await api("GET","/api/google/status")}catch(e){D.g={configured:false,connected:false}}
if(!p){renderCurrent();return}
D.loading=true;renderCurrent();
const jobs=[];
if(D.g.connected&&p.gsc_site)jobs.push(api("GET",`/api/projects/${p.id}/gsc?days=${D.days}${force?"&refresh=1":""}`).then(r=>D.gsc=r).catch(e=>D.gscErr=e.message));
if(D.g.connected&&p.ga4_property)jobs.push(api("GET",`/api/projects/${p.id}/ga4?days=${D.days}${force?"&refresh=1":""}`).then(r=>D.ga4=r).catch(e=>D.ga4Err=e.message));
jobs.push(api("GET",`/api/projects/${p.id}/audits`).then(async r=>{D.audits=r.audits.filter(a=>a.status==="done"||a.status==="partial");if(D.audits.length)D.audit=await loadAudit(D.audits[0].id)}).catch(()=>{}));
await Promise.all(jobs);D.loading=false;renderCurrent()}
async function loadAudit(id){return api("GET",`/api/audits/${id}?page=${D.aPage}${D.aSev?"&severity="+D.aSev:""}${D.aQ?"&q="+encodeURIComponent(D.aQ):""}`)}
let curView="dashboard";
function renderCurrent(){({dashboard:renderDash,traffic:renderTraffic,keywords:renderKw,audit:renderAudit,reports:renderReport,integrations:renderInteg,settings:renderModules,crawl:renderCrawl,rank:renderRank,backlinks:()=>renderStub("blBody",STUBS.backlinks),competitors:()=>renderStub("cpBody",STUBS.competitors),cwv:renderCwv,assistant:renderAI,ga:renderGA})[curView]?.();window.refreshNotes&&refreshNotes()}
window.onView=function(id){curView=id;const p=cur();if((p&&D.pid!==p.id)||!D.g)loadAll(false);else renderCurrent()};
const _ra=renderAll;renderAll=function(){D.pid="";D.g=null;_ra()};

// ---------- charts ----------
function ctrls(){const b=el("div",{class:"bar",style:"margin:0 0 12px"});const r=el("button",{class:"btn",text:"Refresh from Google"});r.onclick=()=>loadAll(true);b.append(r,el("span",{style:"color:var(--mu);font-size:13px",text:"Date range: last "+D.days+" days (change it at the top of the page)"}));return b}
const COL=["#2563EB","#22B8A7","#FF8066","#F5B942","#7BA4F7","#7DD3C8"];
function line(series,labels,h=170){const W=520,all=series.flatMap(s=>s.v);if(!all.length)return el("div",{class:"empty",text:"No data available"});const n=Math.max(...series.map(s=>s.v.length));
const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");svg.setAttribute("viewBox",`0 0 ${W} ${h+22}`);svg.setAttribute("role","img");svg.setAttribute("aria-label",series.map(s=>s.name+" from "+NF(s.v[0])+" to "+NF(s.v[s.v.length-1])).join(", "));svg.style.cssText="width:100%;height:auto";
const mk=(t,a)=>{const e=document.createElementNS(ns,t);for(const k in a)e.setAttribute(k,a[k]);return e};
const defs=mk("defs",{});series.forEach((s,i)=>{const g=mk("linearGradient",{id:"ag"+i+"_"+h,x1:0,y1:0,x2:0,y2:1});g.append(mk("stop",{offset:"0","stop-color":s.c,"stop-opacity":".22"}),mk("stop",{offset:"1","stop-color":s.c,"stop-opacity":"0"}));defs.append(g)});svg.append(defs);
for(let i=0;i<=3;i++){const y=10+i*(h-10)/3;svg.append(mk("line",{x1:0,x2:W,y1:y,y2:y,stroke:"rgba(120,140,170,.22)","stroke-dasharray":"3 4"}))}
series.forEach((s,i)=>{const hi=s.max||Math.max(...s.v,1),lo=s.inv?Math.min(...s.v):0,span=(s.inv?Math.max(...s.v):hi)-lo||1;
const y=v=>s.inv?10+(h-10)*((v-lo)/span):10+(h-10)*(1-(v-lo)/span);
const pts=s.v.map((v,k)=>[n>1?k*(W-8)/(n-1)+4:W/2,y(v)]);const d="M"+pts.map(p=>p.map(x=>x.toFixed(1)).join(",")).join("L");
if(!s.inv&&pts.length>1)svg.append(mk("path",{d:d+`L${pts[pts.length-1][0].toFixed(1)},${h}L${pts[0][0].toFixed(1)},${h}Z`,fill:`url(#ag${i}_${h})`}));
svg.append(mk("path",{d,fill:"none",stroke:s.c,"stroke-width":5,"stroke-opacity":.18,transform:"translate(0,6)","stroke-linejoin":"round","stroke-linecap":"round","aria-hidden":"true"}),mk("path",{d,fill:"none",stroke:s.c,"stroke-width":3,"stroke-opacity":.35,transform:"translate(0,3)","stroke-linejoin":"round","stroke-linecap":"round","aria-hidden":"true"}));
svg.append(mk("path",{d,fill:"none",stroke:s.c,"stroke-width":2.4,"stroke-linejoin":"round","stroke-linecap":"round"}));
pts.forEach((p,k)=>{const c=mk("circle",{cx:p[0],cy:p[1],r:k===pts.length-1?4.5:(pts.length<=40?3:2),fill:k===pts.length-1?s.c:"#fff",stroke:s.c,"stroke-width":1.6});const t=mk("title",{});t.textContent=s.name+": "+NF(s.v[k])+(labels[k]?" ("+labels[k]+")":"");c.append(t);svg.append(c)})});
const t1=mk("text",{x:4,y:h+16,fill:"#5B6B83","font-size":11});t1.textContent=labels[0]||"";const t2=mk("text",{x:W-4,y:h+16,fill:"#5B6B83","font-size":11,"text-anchor":"end"});t2.textContent=labels[labels.length-1]||"";svg.append(t1,t2);
const w=el("div");w.append(svg,el("div",{class:"chips",style:"margin-top:6px"},...series.map(s=>el("span",{style:"font-size:12px;color:var(--mu)"},el("span",{style:"color:"+s.c,text:"● "}),s.legend||(s.name+" (max "+NF(s.max||Math.max(...s.v,1))+")")))));return w}
function bars(rows,fmt){if(!rows||!rows.length)return el("div",{class:"empty",text:"No data available"});const mx=Math.max(...rows.map(r=>r.val),1);const w=el("div");rows.forEach(r=>w.append(el("div",{style:"margin:8px 0"},el("div",{style:"display:flex;justify-content:space-between;font-size:13px;gap:8px"},el("span",{style:"overflow-wrap:anywhere",text:r.name}),el("span",{style:"font-variant-numeric:tabular-nums",text:fmt?fmt(r.val):NF(r.val)})),el("div",{class:"bar3",style:"height:12px;border-radius:9px;background:var(--bg);box-shadow:var(--sh-in);margin-top:3px"},el("div",{style:`height:100%;width:${Math.max(2,r.val/mx*100)}%;background:linear-gradient(90deg,#22B8A7,#2563EB);border-radius:9px`})))));return w}
function donut(parts,center,sub){const tot=parts.reduce((a,p)=>a+p.val,0);if(!tot)return el("div",{class:"empty",text:"No data available"});const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");svg.setAttribute("viewBox","0 0 150 150");svg.classList.add("d3");svg.setAttribute("role","img");svg.setAttribute("aria-label",parts.map(p=>p.name+" "+NF(p.val)).join(", "));
const mk=(t,a)=>{const e=document.createElementNS(ns,t);for(const k in a)e.setAttribute(k,a[k]);return e};const R=54,C=2*Math.PI*R;svg.append(mk("circle",{cx:75,cy:75,r:R,fill:"none",stroke:"#dfe8f4","stroke-width":20}));
const shade=h=>{const n=parseInt(String(h).replace("#",""),16);if(isNaN(n))return "#1e3a8a";const f=.62;return "rgb("+((n>>16)*f|0)+","+((n>>8&255)*f|0)+","+((n&255)*f|0)+")"};
const gnd=mk("ellipse",{cx:75,cy:136,rx:50,ry:7,fill:"rgba(23,32,51,.14)",class:"gnd"});svg.insertBefore(gnd,svg.firstChild);
const live=parts.filter(x=>x.val),side=[];for(let z=7;z>=1;z--)side.push(z);
side.forEach(z=>{let o2=0;live.forEach(p=>{const len=p.val/tot*C,gap=live.length>1?2.5:0;svg.append(mk("circle",{cx:75,cy:75+z,r:R,fill:"none",stroke:shade(p.c),"stroke-width":20,"stroke-dasharray":`${Math.max(.1,len-gap)} ${C}`,"stroke-dashoffset":-o2,transform:`rotate(-90 75 ${75+z})`,"aria-hidden":"true"}));o2+=len})});
let off=0;parts.forEach(p=>{if(!p.val)return;const len=p.val/tot*C,gap=parts.filter(x=>x.val).length>1?2.5:0;const c=mk("circle",{cx:75,cy:75,r:R,fill:"none",stroke:p.c,"stroke-width":20,"stroke-dasharray":`${Math.max(.1,len-gap)} ${C}`,"stroke-dashoffset":-off,transform:"rotate(-90 75 75)","stroke-linecap":"butt"});const t=mk("title",{});t.textContent=p.name+": "+NF(p.val);c.append(t);svg.append(c);off+=len});
const t1=mk("text",{x:75,y:sub?73:80,"text-anchor":"middle","font-size":20,"font-weight":800,fill:"#172033"});t1.textContent=center;svg.append(t1);if(sub){const t2=mk("text",{x:75,y:91,"text-anchor":"middle","font-size":10.5,fill:"#5B6B83"});t2.textContent=sub;svg.append(t2)}
return el("div",{class:"donutw"},svg,el("div",{class:"legend"},...parts.map(p=>el("div",{},el("i",{style:"background:"+p.c}),el("span",{text:p.name}),el("b",{text:NF(p.val)})))))}
function chartCard(title,src,body,note){return el("div",{class:"glass card tilt"},el("h3",{text:title}),body,el("p",{style:"color:var(--mu);font-size:12px;margin:10px 0 0",text:note||src}))}
const dlabel=d=>/^\d{8}$/.test(d)?d.slice(0,4)+"-"+d.slice(4,6)+"-"+d.slice(6):d;

// ---------- dashboard ----------
renderDash=function(){const g=$("metrics");g.replaceChildren();const ch=$("charts");ch.replaceChildren();const p=cur();
const dash=$("dashboard");let c=$("dctl");if(!c){c=el("div",{id:"dctl"});dash.insertBefore(c,g)}c.replaceChildren(p?ctrls():el("span"));
const hr=new Date().getHours();$("greet").textContent=(hr<12?"Good morning":hr<18?"Good afternoon":"Good evening")+(user&&user.name?", "+user.name:"")+". "+(p?"Showing "+p.name+" ("+p.domain+"). ":"")+"Every widget shows its source, last sync and status. Nothing is estimated or invented.";
const gs=D.gsc,ga=D.ga4,gsrc=gs?`Search Console API · ${gs.property}`:"",asrc=ga?`GA4 Data API · ${ga.property}`:"";
const NA=(n,reason,ic,lbl)=>{const u=unav(n,reason);return metric(n,u.v,[lbl||"No data available","b-un"],reason,"Never","n/a",ic)};
const org=ga&&ga.channels.find(x=>x.key==="Organic Search");
// 1 Total Organic Traffic
g.append(ga?metric("Total Organic Traffic",NF(org?org.sessions:0),["Actual","b-ok"],asrc+" · channel Organic Search (sessions)",when(ga.fetched_at),"Not available per channel","traffic"):gs?metric("Total Organic Traffic (clicks)",NF(gs.totals.clicks),["Actual","b-ok"],gsrc+" · clicks from Google search",when(gs.fetched_at),cmpText(gs.totals.clicks,gs.previous.clicks),"traffic"):NA("Total Organic Traffic",why("ga4"),"traffic","Connect your account"));
// 2 Total Keywords
const nq=gs?gs.queries.length:0;
g.append(gs?metric("Total Keywords",nq>=25?"25+":NF(nq),["Actual, top 25 only","b-wa"],gsrc+" · only the top 25 queries are loaded",when(gs.fetched_at),"No earlier data","keywords"):NA("Total Keywords",why("gsc"),"keywords","Connect your account"));
// 3 Average Position
g.append(gs?metric("Average Position",NF(gs.totals.position),["Actual","b-ok"],gsrc,when(gs.fetched_at),cmpText(gs.totals.position,gs.previous.position,true),"rank"):NA("Average Position",why("gsc"),"rank","Connect your account"));
// 4 Backlinks
g.append(NA("Backlinks","Connect your account: needs a backlink data provider, which is not connected","backlinks","Connect your account"));
// 5 Domain Health and 6 SEO Score and 8 Crawl Errors
const a=D.audit&&D.audit.audit,part=a&&a.summary&&a.summary.complete===false;
const asrcTxt=a?`Own crawl of ${a.pages} pages`+(part?" (partial)":""):"";
if(a){const pass=(a.summary.passed||[]).length,codes=a.summary.codes||{};
 g.append(metric("Domain Health",pass+" of 9",[part?"Partial audit":"Actual",part?"b-wa":"b-ok"],"Site-wide checks passed in your last audit · "+asrcTxt,when(a.started_at),D.audits[1]?"Earlier audit available":"No earlier audit","audit"));
 g.append(metric("SEO Score",a.score+"/100",[part?"Partial audit":"Actual",part?"b-wa":"b-ok"],asrcTxt+" · see the score explanation on SEO Audit",when(a.started_at),D.audits[1]?"Previous audit: "+D.audits[1].score+"/100":"No earlier audit","audit"));
 const ce=(codes.broken_link||0)+(codes.server_error||0)+(codes.unreachable||0)+(codes.redirect_loop||0);
 window.__ce=ce}else{g.append(NA("Domain Health","Run a SEO Audit first","audit","No data available"));
 if(p&&p.last_check)g.append(metric("SEO Score",p.last_check.score+"/100",["Actual, 1 page","b-ok"],"Page check: "+p.last_check.label,new Date(p.last_check.at).toLocaleString(),"No earlier check","audit"));else g.append(NA("SEO Score","Run a SEO Audit first","audit","No data available"));window.__ce=null}
// 7 Indexed Pages
g.append(NA("Indexed Pages","The Search Console API does not give this number. It needs the URL Inspection API (not built yet)","integrations","No data available"));
// 8 Crawl Errors
if(a)g.append(metric("Crawl Errors",String(window.__ce),[part?"Partial audit":"Actual",window.__ce?"b-bad":"b-ok"],"404, 5xx, unreachable pages and redirect loops · "+asrcTxt,when(a.started_at),"n/a","crawl"));else g.append(NA("Crawl Errors","Run a SEO Audit first","crawl","No data available"));
if(!p){ch.append(el("div",{class:"empty",text:"Add a website to see data."}));return}
if(D.loading){for(let i=0;i<4;i++)ch.append(el("div",{class:"skel"}));return}
// analytics
const gaDates=ga?ga.by_date.slice().sort((x,y)=>x.key<y.key?-1:1):[];
ch.append(chartCard("Organic traffic",ga?asrc:gs?gsrc:"",ga?line([{name:"Sessions (all channels)",c:COL[0],v:gaDates.map(r=>r.sessions)}],gaDates.map(r=>dlabel(r.key))):gs?line([{name:"Clicks",c:COL[0],v:gs.by_date.map(r=>r.clicks)},{name:"Impressions",c:COL[1],v:gs.by_date.map(r=>r.impressions)}],gs.by_date.map(r=>r.key)):el("div",{class:"empty",text:why("ga4")}),ga?asrc+" · all channels, not only organic. Each line is scaled to its own maximum.":gs?gsrc+" · "+gs.note+" Each line is scaled to its own maximum.":""));
ch.append(chartCard("Keyword position (average, by day)",gs?gsrc:"",gs?line([{name:"Average position",c:COL[2],v:gs.by_date.filter(r=>r.position!=null).map(r=>r.position),inv:true,legend:"Average position, 1 is best (top of the chart)"}],gs.by_date.filter(r=>r.position!=null).map(r=>r.key)):el("div",{class:"empty",text:why("gsc")}),gs?"Average over all queries, from Search Console. Daily rank tracking of chosen keywords needs a SERP data provider.":""));
ch.append(chartCard("Traffic source distribution",ga?asrc:"",ga?donut(ga.channels.map((r,i)=>({name:r.key,val:r.sessions,c:COL[i%COL.length]})),NF(ga.totals.sessions),"sessions"):el("div",{class:"empty",text:why("ga4")})));
const cs=a&&a.summary.counts||{},tot=(cs.critical||0)+(cs.high||0)+(cs.medium||0)+(cs.low||0);
ch.append(chartCard("SEO health (issues by severity)",a?asrcTxt:"",a?(tot?donut([{name:"Critical",val:cs.critical||0,c:"#EF4444"},{name:"High",val:cs.high||0,c:"#FF8066"},{name:"Medium",val:cs.medium||0,c:"#F5B942"},{name:"Low",val:cs.low||0,c:"#2563EB"}],String(tot),"issues"):el("div",{class:"empty",text:"No issues found by the checks that were run."})):el("div",{class:"empty",text:D.loading?"Loading…":"No data available. Run a SEO Audit."}),a?"Counts issues, not pages. Passed checks: "+(a.summary.passed||[]).length+" of 9 site-wide checks.":""));
ch.append(chartCard("Backlink growth","",el("div",{class:"empty",text:"No data available. Connect your account: needs a backlink data provider."})));
ch.append(chartCard("Competitor comparison","",el("div",{class:"empty",text:"No data available. Connect your account: needs a competitor data provider."})));
ch.append(chartCard("SEO score trend",D.audits.length?"Own audits":"",D.audits.length>1?line([{name:"Score",c:COL[1],v:D.audits.slice().reverse().map(x=>x.score),max:100}],D.audits.slice().reverse().map(x=>new Date(x.started_at*1000).toLocaleDateString())):el("div",{class:"empty",text:D.audits.length?"Run one more audit to see a trend.":"No data available. Run SEO Audits to see a trend."})));
ch.append(chartCard("Country-wise search clicks",gs?gsrc:"",gs?bars(gs.countries.map(r=>({name:r.key.toUpperCase(),val:r.clicks}))):el("div",{class:"empty",text:why("gsc")})))};

// ---------- traffic ----------
function renderTraffic(){const b=$("trafficBody");b.replaceChildren();const p=cur();if(!p){b.append(el("div",{class:"empty",text:"Add a website first."}));return}
b.append(ctrls(),el("p",{style:"color:var(--mu);font-size:13px;margin:0 0 12px;max-width:80ch",text:"Two different things are shown here. Search Console clicks are visits from Google search results. Analytics sessions are all visits measured by your tracking code, from every channel."}));
if(D.loading){b.append(el("div",{class:"skel"}));return}
const gr=el("div",{class:"grid g2"});
const ga=D.ga4,gs=D.gsc;
gr.append(el("div",{class:"glass card"},el("h3",{text:"Search Console (Google search)"}),gs?el("div",{},el("p",{style:"margin:0",text:`${NF(gs.totals.clicks)} clicks · ${NF(gs.totals.impressions)} impressions · CTR ${NF(gs.totals.ctr*100)}% · position ${NF(gs.totals.position)}`}),el("p",{style:"color:var(--mu);font-size:12px",text:`${gs.range[0]} to ${gs.range[1]} · compared with ${gs.compared_with[0]} to ${gs.compared_with[1]} · synced ${when(gs.fetched_at)}`})):el("div",{class:"empty",text:why("gsc")})));
gr.append(el("div",{class:"glass card"},el("h3",{text:"Analytics (all channels)"}),ga?el("div",{},el("p",{style:"margin:0",text:`${NF(ga.totals.sessions)} sessions · ${NF(ga.totals.engaged)} engaged sessions · ${NF(ga.totals.users)} users`}),el("p",{style:"color:var(--mu);font-size:12px",text:`${ga.range[0]} to ${ga.range[1]} · compared with ${ga.compared_with[0]} to ${ga.compared_with[1]} · synced ${when(ga.fetched_at)}`})):el("div",{class:"empty",text:why("ga4")})));
gr.append(chartCard("Traffic sources (sessions)",ga?"GA4":"",ga?bars(ga.channels.map(r=>({name:r.key,val:r.sessions}))):el("div",{class:"empty",text:why("ga4")}),"Organic, direct, referral, social and paid come from GA4 channel groups."));
gr.append(chartCard("Visitors by country (sessions)","GA4",ga?bars(ga.countries.map(r=>({name:r.key,val:r.sessions}))):el("div",{class:"empty",text:why("ga4")})));
gr.append(chartCard("Visitors by device (sessions)","GA4",ga?bars(ga.devices.map(r=>({name:r.key,val:r.sessions}))):el("div",{class:"empty",text:why("ga4")})));
gr.append(chartCard("Landing pages (sessions)","GA4",ga?bars(ga.landing_pages.map(r=>({name:r.key,val:r.sessions}))):el("div",{class:"empty",text:why("ga4")})));
b.append(gr)}

// ---------- keywords ----------
let kwSort="clicks",kwQ="";
function renderKw(){const b=$("kwBody");b.replaceChildren();const p=cur();if(!p){b.append(el("div",{class:"empty",text:"Add a website first."}));return}
b.append(ctrls());
b.append(el("div",{class:"note",text:"These are the searches your own site already appears for, from Search Console. Search volume, difficulty, CPC and keyword ideas need a keyword data provider, which is not connected, so those columns show Unavailable."}));
if(D.loading){b.append(el("div",{class:"skel"}));return}
if(!D.gsc){b.append(el("div",{class:"empty",text:why("gsc")}));return}
const q=el("input",{type:"text",placeholder:"Filter keywords",value:kwQ,"aria-label":"Filter keywords",style:"max-width:260px"});q.oninput=()=>{kwQ=q.value;draw()};
const sel=el("select",{"aria-label":"Sort"});[["clicks","Most clicks"],["impressions","Most impressions"],["position","Best position"]].forEach(([v,t])=>sel.append(el("option",{value:v,text:t})));sel.value=kwSort;sel.onchange=()=>{kwSort=sel.value;draw()};
const cp=el("button",{class:"btn",text:"Copy as CSV"});const box=el("div");b.append(el("div",{class:"bar",style:"margin:0 0 10px"},q,sel,cp),box);
let rows=[];function draw(){rows=D.gsc.queries.filter(r=>r.key.toLowerCase().includes(kwQ.toLowerCase())).sort((a,b)=>kwSort==="position"?a.position-b.position:b[kwSort]-a[kwSort]);box.replaceChildren();
if(!rows.length){box.append(el("div",{class:"empty",text:"No keywords match."}));return}
const tb=el("tbody");rows.forEach(r=>tb.append(el("tr",{},el("td",{text:r.key}),el("td",{text:NF(r.clicks)}),el("td",{text:NF(r.impressions)}),el("td",{text:NF(r.ctr*100)+"%"}),el("td",{text:NF(r.position)}),...["Volume","Difficulty","CPC"].map(()=>el("td",{},el("span",{class:"badge b-un",text:"Unavailable"}))))));
box.append(el("div",{class:"glass card scroll"},el("table",{},el("thead",{},el("tr",{},...["Keyword","Clicks","Impressions","CTR","Position","Volume","Difficulty","CPC"].map(t=>el("th",{text:t})))),tb)),el("p",{style:"color:var(--mu);font-size:12px",text:`Top ${rows.length} of the top 25 queries · ${D.gsc.range[0]} to ${D.gsc.range[1]} · ${D.gsc.source} · synced ${when(D.gsc.fetched_at)}`}))}
cp.onclick=async()=>{const t="keyword,clicks,impressions,ctr,position\n"+rows.map(r=>[JSON.stringify(r.key),r.clicks,r.impressions,r.ctr,r.position].join(",")).join("\n");try{await navigator.clipboard.writeText(t);toast("CSV copied")}catch(e){toast("Copy not allowed here")}};draw()}

// ---------- technical audit ----------
async function runAudit(btn){const p=cur();if(!p)return;btn.disabled=true;btn.textContent="Crawling… up to 1 minute";try{await api("POST",`/api/projects/${p.id}/audits`);D.aPage=1;D.aSev="";D.aQ="";toast("Audit finished");await loadAll(false)}catch(e){toast(e.message)}btn.disabled=false;btn.textContent="Run new audit"}
async function reloadAudit(){if(!D.audits.length)return;D.audit=await loadAudit(D.audit?D.audit.audit.id:D.audits[0].id);renderAudit()}
function renderAudit(){const b=$("auditBody");b.replaceChildren();const p=cur();if(!p){b.append(el("div",{class:"empty",text:"Add a website first."}));return}
if(!p.verified){b.append(el("div",{class:"vneed"},el("b",{text:"Verify this website first. "}),el("span",{text:"To protect other people's sites, audits and speed tests only run on websites you own. Open Websites and press Check now after adding your code."}),el("p",{},(()=>{const x=el("button",{class:"btn pri",text:"Go to Websites"});x.onclick=()=>{location.hash="#projects"};return x})())));return}
const run=el("button",{class:"btn pri",text:"Run new audit"});run.onclick=()=>runAudit(run);
const hist=el("select",{"aria-label":"Earlier audits"});D.audits.forEach(a=>hist.append(el("option",{value:a.id,text:new Date(a.started_at*1000).toLocaleString()+" · score "+a.score+(a.status==="partial"?" (partial)":"")})));if(D.audit)hist.value=D.audit.audit.id;hist.onchange=async()=>{D.aPage=1;D.audit=await loadAudit(hist.value);renderAudit()};
b.append(el("div",{class:"bar",style:"margin:0 0 12px"},run,D.audits.length?hist:el("span")),el("p",{style:"color:var(--mu);font-size:13px;margin:0 0 12px;max-width:80ch",text:`Crawls ${p.domain} (own domain only, robots.txt respected, polite speed, up to 30 pages on the free plan). Page speed and Core Web Vitals are not part of the crawl; run them on the Core Web Vitals page.`}));
const sch=el("select",{"aria-label":"Automatic audits"});[["off","Off"],["weekly","Every week"],["monthly","Every month"]].forEach(([v,t])=>sch.append(el("option",{value:v,text:t})));sch.value=p.audit_schedule||"off";
const alc=el("input",{type:"checkbox",id:"alc"});alc.checked=p.alert_email!==0;
const ssv=el("button",{class:"btn",text:"Save"});ssv.onclick=async()=>{try{const r=await api("PUT",`/api/projects/${p.id}/schedule`,{schedule:sch.value,alerts:alc.checked});p.audit_schedule=r.audit_schedule;p.alert_email=r.alert_email;toast("Saved")}catch(e){toast(e.message)}};
b.append(el("div",{class:"glass card",style:"margin:0 0 12px"},el("h3",{text:"Automatic audits and alerts"}),el("div",{class:"bar",style:"margin:0"},sch,el("label",{style:"margin:0;display:flex;gap:8px;align-items:center"},alc,el("span",{text:"Email me when critical issues increase or the score drops 10 points"})),ssv),el("p",{style:"color:var(--mu);font-size:12.5px;margin:8px 0 0;max-width:80ch",text:"Runs in the background (the server owner must have the cron trigger and email set up, see README). Alerts go only to a confirmed email address. Free plan: up to 30 pages per audit."})));
if(D.loading){b.append(el("div",{class:"skel"}));return}
if(!D.audit){b.append(el("div",{class:"empty",text:"No audit yet. Press Run new audit."}));return}
const a=D.audit.audit,s=a.summary,cs=s.counts||{};
const STOPMSG={page_limit:"The crawl stopped at the page limit ("+(s.limitPages||30)+" pages on the free plan). "+(s.notCrawled||0)+" more page(s) were found but not checked.",time_limit:"The crawl ran out of time. "+(s.notCrawled||0)+" page(s) were found but not checked.",robots_unavailable:"robots.txt could not be read (server error), so the crawl was stopped to stay safe. Search engines treat that as crawling not allowed."};
if(s.complete===false)b.append(el("div",{class:"warnbar",role:"status"},el("b",{text:"Partial audit. "}),el("span",{text:(STOPMSG[s.stopReason]||"The crawl did not finish.")+" The score and counts below only cover the pages that were checked. They are not a full-site result."})));
const kp=el("div",{class:"grid g5"});[["SEO health score",a.score+"/100"+(s.complete===false?" (partial)":"")],["Pages crawled",a.pages],["Critical",cs.critical||0],["High",cs.high||0],["Medium",cs.medium||0],["Low",cs.low||0],["Passed checks",(s.passed||[]).length]].forEach(([n,v])=>kp.append(el("div",{class:"glass card m"},el("div",{class:"n",text:n}),el("div",{class:"v",text:String(v)}))));b.append(kp);
const si=s.scoreInfo;if(si)b.append(el("details",{class:"glass card",style:"margin:10px 0"},el("summary",{style:"cursor:pointer;font-weight:700",text:"How is this score calculated?"}),el("div",{style:"font-size:13.5px;color:var(--mu);margin-top:8px"},el("p",{style:"margin:0 0 6px",text:"Formula: "+si.formula+"."}),el("p",{style:"margin:0 0 6px",text:`Penalty points: critical ${si.weights.critical} each, high ${si.weights.high}, medium ${si.weights.medium}, low ${si.weights.low}. This audit: ${si.penalty} penalty points over ${si.pages} pages, so 100 - (${si.penalty} x 100 / ${si.denominator}) = ${si.raw}`+(si.capped?", shown as 99.":".")}),el("p",{style:"margin:0 0 6px",text:"Passed means the check ran and found nothing. Failed means it found issues. Not tested means the audit does not measure it (listed below). Because some checks are not tested, a perfect 100 is never shown."}),el("p",{style:"margin:0",text:"This is a setup score for the crawled pages. It is not a Google ranking and does not predict rankings."}))));
b.append(el("p",{style:"color:var(--mu);font-size:12px",text:`Audit ${when(a.started_at)} · robots.txt ${s.meta.robots} · sitemap ${s.meta.sitemap}${s.meta.sitemapUrls?" ("+s.meta.sitemapUrls+" URLs)":""} · blocked by robots.txt: ${s.meta.blockedByRobots} · external links checked: ${s.meta.externalChecked}`}));
const cm=D.audit.compare;if(cm)b.append(el("div",{class:"glass card",style:"margin:10px 0"},el("b",{text:"Compared with the previous audit (score "+cm.previous_score+"): "}),el("span",{text:"fixed "+(cm.fixed.map(x=>ex(x[0])[0]+" ×"+x[1]).join(", ")||"nothing")+" · new "+(cm.added.map(x=>ex(x[0])[0]+" ×"+x[1]).join(", ")||"nothing")})));
const CHK=[["Title tags",["missing_title","title_long","duplicate_title"]],["Meta descriptions",["missing_description","duplicate_description"]],["H1-H6 structure",["missing_h1","multiple_h1","heading_skip"]],["Canonical URLs",["canonical_missing","canonical_other","canonical_not_https","canonical_invalid"]],["Robots directives (meta tag)",["noindex"]],["Robots.txt",["robots_missing"]],["Sitemap.xml",["sitemap_missing","sitemap_invalid"]],["Broken links and pages",["broken_link","broken_external_link","unreachable"]],["Redirect chains and loops",["redirect_chain","redirect_loop","redirect_external"]],["HTTP status codes",["server_error","broken_link","unreachable"]],["Image alt attributes",["images_no_alt"]],["Image optimization",null,"File size and format are not measured."],["Internal linking",["deep_page","orphan_page"],"Click depth and orphan pages (sitemap pages nobody links to) are tested."],["External linking",["broken_external_link"],"Only a sample of up to 8 links is tested."],["Structured data (valid JSON-LD)",["invalid_schema"]],["Schema markup present",["no_schema"]],["Mobile friendliness",["no_viewport"],"Only the viewport tag is tested."],["HTTPS",["not_https"]],["Page speed",null,"Not part of the crawl. Run it on the Core Web Vitals page."],["Core Web Vitals",null,"Not part of the crawl. Run it on the Core Web Vitals page."]];
const cd=s.codes||{};const rows=CHK.map(([n,codes,note])=>{if(!codes)return[n,"Not tested","b-un",note];const c=codes.reduce((t,k)=>t+(cd[k]||0),0);if(c)return[n,"Failed · "+c+" issue"+(c>1?"s":""),"b-bad",note||""];return[n,note?"Passed (partly tested)":"Passed",note?"b-wa":"b-ok",note||""]});
const ct=el("tbody");rows.forEach(r=>ct.append(el("tr",{},el("td",{text:r[0]}),el("td",{},el("span",{class:"badge "+r[2],text:r[1]})),el("td",{style:"white-space:normal;color:var(--mu)",text:r[3]}))));
b.append(el("div",{class:"glass card scroll",style:"margin:12px 0"},el("h3",{text:"All checks at a glance"}),el("table",{},el("thead",{},el("tr",{},...["Check","Status","Note"].map(t=>el("th",{text:t})))),ct),el("p",{style:"color:var(--mu);font-size:12px;margin:8px 0 0",text:s.complete===false?"This audit is partial, so Passed only covers the pages that were checked.":"Passed covers all crawled pages."})));
const f=el("div",{class:"bar",style:"margin:12px 0 8px"});const sv=el("select",{"aria-label":"Severity"});[["","All severities"],["critical","Critical"],["high","High"],["medium","Medium"],["low","Low"]].forEach(([v,t])=>sv.append(el("option",{value:v,text:t})));sv.value=D.aSev;sv.onchange=()=>{D.aSev=sv.value;D.aPage=1;reloadAudit()};
const q=el("input",{type:"text",placeholder:"Search URL or issue",value:D.aQ,"aria-label":"Search issues",style:"max-width:240px"});q.onkeydown=e=>{if(e.key==="Enter"){D.aQ=q.value.trim();D.aPage=1;reloadAudit()}};f.append(sv,q,el("button",{class:"btn",text:"Search",onclick:()=>{D.aQ=q.value.trim();D.aPage=1;reloadAudit()}}));b.append(f);
const issues=D.audit.issues;if(!issues.length){b.append(el("div",{class:"empty",text:D.audit.total?"":"No issues match."}))}else{
const tb=el("tbody");issues.forEach(i=>{const e=ex(i.code);const tr=el("tr",{},el("td",{},el("span",{class:"sev s-"+i.severity,text:SEVN[i.severity].toUpperCase()})),el("td",{},el("b",{text:e[0]}),el("div",{style:"color:var(--mu);font-size:12.5px;max-width:560px;white-space:normal;word-break:break-all",text:i.url})),el("td",{text:e[3]}));
const det=el("tr",{style:"display:none"},el("td",{colspan:"3",style:"white-space:normal"},el("div",{style:"max-width:min(600px,78vw);position:sticky;left:10px"},el("b",{text:"What we found: "}),i.detail||"-"),el("div",{style:"max-width:min(600px,78vw);position:sticky;left:10px"},el("b",{text:"Why it matters: "}),e[1]),el("div",{style:"max-width:min(600px,78vw);position:sticky;left:10px"},el("b",{text:"Recommended fix: "}),e[2])));tr.style.cursor="pointer";tr.tabIndex=0;tr.setAttribute("aria-expanded","false");const tg=()=>{const o=det.style.display==="none";det.style.display=o?"":"none";tr.setAttribute("aria-expanded",o)};tr.onclick=tg;tr.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();tg()}};tb.append(tr,det)});
b.append(el("div",{class:"glass card scroll"},el("table",{},el("thead",{},el("tr",{},el("th",{text:"Severity"}),el("th",{text:"Issue and affected URL (tap for details)"}),el("th",{text:"Priority"}))),tb)));
const pages=Math.ceil(D.audit.total/D.audit.per);b.append(el("div",{class:"bar",style:"margin-top:10px"},el("button",{class:"btn",text:"Previous",disabled:D.aPage<=1?"":null,onclick:()=>{D.aPage--;reloadAudit()}}),el("span",{text:`Page ${D.aPage} of ${pages} · ${D.audit.total} issues`}),el("button",{class:"btn",text:"Next",disabled:D.aPage>=pages?"":null,onclick:()=>{D.aPage++;reloadAudit()}})));b.querySelectorAll("button[disabled]").forEach(x=>x.disabled=true)}
b.append(el("div",{class:"glass card",style:"margin-top:12px"},el("h3",{text:"Passed checks"}),el("div",{class:"chips"},...(s.passed||[]).map(x=>el("span",{class:"badge b-ok",text:x.replace(/_/g," ")}))),el("h3",{style:"margin-top:14px",text:"Not tested by this audit"}),el("div",{class:"chips"},...((s.scoreInfo&&s.scoreInfo.notTested)||[]).map(x=>el("span",{class:"badge b-un",text:x.replace(/_/g," ")})))));
const pt=el("tbody");D.audit.crawled.forEach(c=>pt.append(el("tr",{},el("td",{style:"word-break:break-all;white-space:normal",text:c.url.replace(/^https?:\/\/[^/]+/,"")||"/"}),el("td",{text:String(c.status)}),el("td",{text:String(c.depth)}),el("td",{style:"white-space:normal",text:c.title||"—"}))));
b.append(el("div",{class:"glass card scroll",style:"margin-top:12px"},el("h3",{text:"Pages crawled"}),el("table",{},el("thead",{},el("tr",{},...["Page","Status","Depth","Title"].map(t=>el("th",{text:t})))),pt)))}

// ---------- 3D crawl map ----------
let three=null;
function loadThree(){if(window.THREE)return Promise.resolve();if(three)return three;three=new Promise((res,rej)=>{const s=document.createElement("script");s.src="/vendor/three.min.js";s.onload=res;s.onerror=rej;document.head.append(s)});return three}
let crawlStop=null;
function renderCrawl(){const w=$("crawlWrap"),L=$("crawlList");L.replaceChildren();if(crawlStop){crawlStop();crawlStop=null}
w.querySelectorAll("canvas").forEach(c=>c.remove());let ov=$("cOver");if(!ov){ov=el("div",{class:"over",id:"cOver"},el("div",{id:"cMsg"}));w.prepend(ov)}ov.style.display="grid";
if(!D.audit){$("cMsg").textContent=D.loading?"Loading…":"Run a Technical SEO audit first. The map is drawn from its real crawl data.";return}
const pages=D.audit.crawled,edges=D.audit.edges;const tb=el("tbody");pages.forEach(c=>tb.append(el("tr",{},el("td",{style:"white-space:normal;word-break:break-all",text:c.url.replace(/^https?:\/\/[^/]+/,"")||"/"}),el("td",{text:String(c.status)}),el("td",{text:String(c.depth)}))));L.append(el("div",{class:"scroll"},el("table",{},el("thead",{},el("tr",{},...["Page (text version of the map)","Status","Depth"].map(t=>el("th",{text:t})))),tb)));
const ok=(()=>{try{const c=document.createElement("canvas");return !!(c.getContext("webgl")||c.getContext("experimental-webgl"))}catch(e){return false}})();
if(!ok){$("cMsg").textContent="Your device cannot show 3D. Use the table below.";return}
$("cMsg").textContent="Loading 3D…";
loadThree().then(()=>{const T=THREE,Wd=w.clientWidth||320,Ht=Math.round(Wd*.75);ov.style.display="none";
const r=new T.WebGLRenderer({antialias:false,alpha:true,powerPreference:"low-power"});r.setPixelRatio(Math.min(devicePixelRatio,1.5));r.setSize(Wd,Ht);w.append(r.domElement);r.domElement.style.cssText="width:100%;height:100%;display:block;cursor:grab;touch-action:pan-y";r.domElement.setAttribute("role","img");r.domElement.setAttribute("aria-label","3D map of crawled pages. A table of the same pages is below.");
const sc=new T.Scene(),cam=new T.PerspectiveCamera(45,Wd/Ht,.1,100);cam.position.set(0,1.2,7);const g=new T.Group();sc.add(g);
const byD={};pages.forEach(p=>(byD[p.depth]=byD[p.depth]||[]).push(p));const pos={},meshes=[];
Object.entries(byD).forEach(([d,arr])=>arr.forEach((p,i)=>{const rad=d==0?0:1.3+d*.9,a=(i/arr.length)*Math.PI*2+d*.7;pos[p.url]=new T.Vector3(Math.cos(a)*rad,(1.6-d*.8),Math.sin(a)*rad);}));
pages.forEach(p=>{const col=p.status>=400||p.status===0?0xEF4444:(p.hops>0||(p.status>=300&&p.status<400))?0xF5B942:0x22B8A7;const m=new T.Mesh(new T.SphereGeometry(p.depth===0?.22:.12,14,10),new T.MeshBasicMaterial({color:col}));m.position.copy(pos[p.url]);m.userData=p;g.add(m);meshes.push(m)});
const lp=[];edges.forEach(e=>{const a=pos[e.src],c=pos[e.dst];if(a&&c)lp.push(a.x,a.y,a.z,c.x,c.y,c.z)});const lg=new T.BufferGeometry();lg.setAttribute("position",new T.Float32BufferAttribute(lp,3));g.add(new T.LineSegments(lg,new T.LineBasicMaterial({color:0x7d93b8,transparent:true,opacity:.55})));
const rm=matchMedia("(prefers-reduced-motion:reduce)").matches;let drag=false,lx=0,ly=0,vis=true,stop=false;const tip=$("tip"),ray=new T.Raycaster(),mv=new T.Vector2();
const cv=r.domElement;cv.onpointerdown=e=>{drag=true;lx=e.clientX;ly=e.clientY;cv.setPointerCapture(e.pointerId)};cv.onpointerup=()=>drag=false;
cv.onpointermove=e=>{if(drag){g.rotation.y+=(e.clientX-lx)*.008;g.rotation.x=Math.max(-1,Math.min(1,g.rotation.x+(e.clientY-ly)*.008));lx=e.clientX;ly=e.clientY;if(rm)r.render(sc,cam);return}
const b=cv.getBoundingClientRect();mv.set(((e.clientX-b.left)/b.width)*2-1,-((e.clientY-b.top)/b.height)*2+1);ray.setFromCamera(mv,cam);const h=ray.intersectObjects(meshes)[0];if(h){const p=h.object.userData;tip.style.display="block";tip.textContent=(p.url.replace(/^https?:\/\/[^/]+/,"")||"/")+" · status "+p.status+" · depth "+p.depth}else tip.style.display="none"};
new IntersectionObserver(en=>vis=en[0].isIntersecting).observe(w);
(function loop(){if(stop)return;requestAnimationFrame(loop);if(vis&&!document.hidden&&!rm){if(!drag)g.rotation.y+=.003;r.render(sc,cam)}})();r.render(sc,cam);crawlStop=()=>{stop=true;r.dispose()}}).catch(()=>{$("cMsg").textContent="The 3D engine could not load. Use the table below."})}

// ---------- reports ----------
function renderReport(){const b=$("repBody");b.replaceChildren();const p=cur();if(!p){b.append(el("div",{class:"empty",text:"Add a website first."}));return}
if(D.loading){b.append(el("div",{class:"skel"}));return}
let brand="";try{brand=localStorage.getItem("bsa.brand")||""}catch(e){}
const bi=el("input",{type:"text",maxlength:"60",placeholder:"Your company name (white-label)",value:brand,"aria-label":"Report brand name",style:"max-width:300px"});
const lines=[];const L=t=>lines.push(t);const a=D.audit&&D.audit.audit,gs=D.gsc,ga=D.ga4;
function build(){lines.length=0;const nm=bi.value.trim()||"BabaSEO AI";L(`${nm} · SEO report`);L(`Website: ${p.name} (${p.domain})`);L(`Created: ${new Date().toLocaleString()}`);L("");
L("SEARCH CONSOLE (Google search)");if(gs){L(`Period ${gs.range[0]} to ${gs.range[1]} (compared with ${gs.compared_with[0]} to ${gs.compared_with[1]})`);L(`Clicks ${NF(gs.totals.clicks)} (previous ${NF(gs.previous.clicks)})`);L(`Impressions ${NF(gs.totals.impressions)} (previous ${NF(gs.previous.impressions)})`);L(`Average position ${NF(gs.totals.position)} (previous ${NF(gs.previous.position)})`);L("Top searches: "+gs.queries.slice(0,5).map(r=>r.key+" ("+r.clicks+")").join(", "));L(`Source: ${gs.source}, synced ${when(gs.fetched_at)}`)}else L("Unavailable: "+why("gsc"));L("");
L("ANALYTICS (GA4 sessions, all channels)");if(ga){L(`Sessions ${NF(ga.totals.sessions)} (previous ${NF(ga.previous.sessions)}), users ${NF(ga.totals.users)}`);L("Channels: "+ga.channels.map(r=>r.key+" "+r.sessions).join(", "));L(`Source: ${ga.source}, synced ${when(ga.fetched_at)}`)}else L("Unavailable: "+why("ga4"));L("");
L("TECHNICAL SEO");if(a){const c=a.summary.counts||{};L(`Health score ${a.score}/100 from a crawl of ${a.pages} pages (${when(a.started_at)})`);L(`Critical ${c.critical||0}, High ${c.high||0}, Medium ${c.medium||0}, Low ${c.low||0}`);L("Top issues: "+Object.entries(a.summary.codes).sort((x,y)=>y[1]-x[1]).slice(0,6).map(([k,v])=>ex(k)[0]+" ×"+v).join(", "))}else L("No audit has been run yet.");L("");
L("Not included: rankings, backlinks, competitors and Core Web Vitals, because no data provider is connected.")}
const pre=el("pre",{style:"white-space:pre-wrap;word-break:break-word;margin:0;font:13px/1.55 ui-monospace,Menlo,Consolas,monospace"});
function draw(){build();pre.textContent=lines.join("\n")}bi.oninput=()=>{try{localStorage.setItem("bsa.brand",bi.value)}catch(e){}draw()};
const cp=el("button",{class:"btn pri",text:"Copy report"});cp.onclick=async()=>{try{await navigator.clipboard.writeText(lines.join("\n"));toast("Report copied")}catch(e){toast("Copy not allowed here")}};
const pr=el("button",{class:"btn",text:"Print / save as PDF"});pr.onclick=()=>print();
b.append(el("div",{class:"glass card"},el("h3",{text:"Report preview"}),el("div",{class:"bar",style:"margin:0 0 10px"},bi,cp,pr),pre),el("p",{style:"color:var(--mu);font-size:12px",text:"Built only from data that is connected. Missing sources are listed as unavailable."}));draw()}

// ---------- pages that need a data source we do not have ----------
const STUBS={
backlinks:{title:"Backlink Analysis",lead:"Connect your account to see who links to this website.",shows:["Total backlinks and referring domains","New and lost links over time (backlink growth)","Anchor texts and the strongest linking pages"],needs:"A backlink data provider (for example DataForSEO, Ahrefs or Majestic API). Backlinks cannot be found by crawling only your own site, and a free Google API for it does not exist.",alt:null},
competitors:{title:"Competitor Research",lead:"Connect your account to compare this website with competitors.",shows:["Competitors found from shared keywords","Keyword gaps and shared rankings","A side-by-side comparison chart"],needs:"A competitor and keyword data provider. Competitor figures from any provider are estimates, and they will be labelled that way.",alt:null},
cwv_unused:{title:"Core Web Vitals",lead:"Connect your account to measure real page speed and Core Web Vitals.",shows:["LCP, INP and CLS per page (mobile and desktop)","Performance score and the biggest speed problems","Field data from real Chrome users when it exists"],needs:"A PageSpeed Insights API key (free quota from Google Cloud). It is not built into this version yet, so nothing is measured or guessed.",alt:null},
assistant:{title:"AI SEO Assistant",lead:"Connect your account to get AI suggestions for titles, descriptions and content.",shows:["Rewritten titles and meta descriptions","Schema markup drafts","Fix suggestions based on your own audit results"],needs:"An AI provider key (or a local model) stored as a server secret. It is not built yet, and no fake answers are shown.",alt:null}};
function renderStub(box,x){const b=$(box);b.replaceChildren();
b.append(el("div",{class:"glass card stub"},el("div",{style:"display:flex;gap:10px;align-items:center;flex-wrap:wrap"},el("h3",{style:"margin:0",text:x.title}),el("span",{class:"badge b-un",text:"Not connected"})),el("div",{class:"big",text:"No data available"}),el("p",{style:"margin:0",text:x.lead}),el("div",{},el("b",{text:"What you will see here"}),el("ul",{class:"ul"},...x.shows.map(t=>el("li",{text:t})))),el("div",{},el("b",{text:"What it needs: "}),el("span",{style:"color:var(--mu)",text:x.needs})),el("p",{style:"margin:0;color:var(--mu);font-size:13px",text:"Nothing on this page is estimated or invented. It will become a real screen once the data source is connected."})))}
function renderRank(){const b=$("rankBody");b.replaceChildren();const p=cur();if(!p){b.append(el("div",{class:"empty",text:"Add a website first."}));return}
const hist=el("div",{class:"glass card tilt",style:"margin-bottom:16px"},el("h3",{text:"Position history of your target keywords"}));b.append(hist);
(async()=>{if(!p.keywords.length){hist.append(el("div",{class:"empty",text:"This website has no target keywords. Add them under Websites."}));return}
if(!p.gsc_site){hist.append(el("div",{class:"empty",text:why("gsc")}));return}
hist.append(el("div",{class:"skel"}));let r;try{r=await api("GET",`/api/projects/${p.id}/rank-history`)}catch(e){hist.replaceChildren(el("h3",{text:"Position history of your target keywords"}),el("div",{class:"empty",text:e.message}));return}
if(cur()!==p)return;hist.replaceChildren(el("h3",{text:"Position history of your target keywords"}));
const withData=r.keywords.filter(k=>k.days.length);
if(!withData.length)hist.append(el("div",{class:"empty",text:"Search Console has no data for these keywords in the last 90 days (a keyword needs impressions to appear)."}));
else{const cols=["#2563EB","#22B8A7","#FF8066","#F5B942","#8492A6"];hist.append(line(withData.slice(0,5).map((k,i)=>({name:k.keyword,v:k.days.map(d=>d.position),c:cols[i%5],inv:true,legend:k.keyword+" (1 = top)"})),withData[0].days.map(d=>d.date)));}
const tb=el("tbody");r.keywords.forEach(k=>{const d=k.days,f=d[0],l=d[d.length-1],ch=d.length>1?f.position-l.position:null;tb.append(el("tr",{},el("td",{text:k.keyword}),el("td",{text:l?NF(l.position):"—"}),el("td",{text:ch===null?"—":(ch>0?"▲ ":ch<0?"▼ ":"")+NF(Math.abs(ch))}),el("td",{text:d.length?NF(d.reduce((s,x)=>s+x.impressions,0)):"—"}),el("td",{},el("span",{class:"badge "+(d.length?"b-ok":"b-un"),text:d.length?"Actual":"No data in Search Console"}))))});
hist.append(el("div",{class:"scroll"},el("table",{},el("thead",{},el("tr",{},...["Keyword","Latest avg position","Change since first day (up = better)","Impressions (90 days)","Status"].map(x=>el("th",{text:x})))),tb)),el("p",{style:"color:var(--mu);font-size:12px",text:r.note+" Exact live rankings by country and device need a paid SERP provider, which is not connected."}))})();
const t=el("div",{class:"glass card scroll",style:"margin-top:16px"},el("h3",{text:"Your target keywords in Search Console"}));b.append(t);
if(!p.keywords.length){t.append(el("div",{class:"empty",text:"This website has no target keywords. Add them under Websites."}));return}
if(D.loading){t.append(el("div",{class:"skel"}));return}
if(!D.gsc){t.append(el("div",{class:"empty",text:why("gsc")}));return}
const map=new Map(D.gsc.queries.map(r=>[r.key.toLowerCase(),r]));const tb=el("tbody");
p.keywords.forEach(k=>{const r=map.get(k.toLowerCase());tb.append(el("tr",{},el("td",{text:k}),el("td",{text:r?NF(r.position):"—"}),el("td",{text:r?NF(r.clicks):"—"}),el("td",{text:r?NF(r.impressions):"—"}),el("td",{},el("span",{class:"badge "+(r?"b-ok":"b-un"),text:r?"Actual":"Not in top 25 queries"}))))});
t.append(el("table",{},el("thead",{},el("tr",{},...["Keyword","Avg position","Clicks","Impressions","Status"].map(x=>el("th",{text:x})))),tb),el("p",{style:"color:var(--mu);font-size:12px",text:"Average position over the selected period, from "+D.gsc.property+". Only the top 25 queries are loaded, so a keyword can be missing even if the site ranks for it."}))}
function renderGA(){const b=$("gaBody");b.replaceChildren();const p=cur();if(!p){b.append(el("div",{class:"empty",text:"Add a website first."}));return}
b.append(ctrls());if(D.loading){b.append(el("div",{class:"skel"}));return}
const ga=D.ga4;if(!ga){b.append(el("div",{class:"glass card"},el("h3",{text:"Google Analytics (GA4)"}),el("div",{class:"empty",text:why("ga4")}),el("p",{style:"margin:12px 0 0"},el("a",{class:"btn pri",href:"#integrations",text:"Open Google connection"}))));return}
const asrc=`GA4 Data API · ${ga.property}`;const t=ga.totals,pv=ga.previous;
const k=el("div",{class:"grid g4"});[["Sessions",t.sessions,pv.sessions],["Engaged sessions",t.engaged,pv.engaged],["Users",t.users,pv.users]].forEach(([n,v,o])=>k.append(metric(n,NF(v),["Actual","b-ok"],asrc,when(ga.fetched_at),cmpText(v,o),"ga")));b.append(k);
const gr=el("div",{class:"grid g2",style:"margin-top:16px"});const dates=ga.by_date.slice().sort((x,y)=>x.key<y.key?-1:1);
gr.append(chartCard("Sessions by day",asrc,line([{name:"Sessions",c:COL[0],v:dates.map(r=>r.sessions)}],dates.map(r=>dlabel(r.key)))));
gr.append(chartCard("Channels",asrc,donut(ga.channels.map((r,i)=>({name:r.key,val:r.sessions,c:COL[i%COL.length]})),NF(t.sessions),"sessions")));
gr.append(chartCard("Countries",asrc,bars(ga.countries.map(r=>({name:r.key,val:r.sessions})))));
gr.append(chartCard("Landing pages",asrc,bars(ga.landing_pages.map(r=>({name:r.key,val:r.sessions})))));b.append(gr)}
function renderGsc(){const b=$("gscBody");b.replaceChildren();const p=cur();if(!p||!D.g||!D.g.connected)return;
b.append(el("div",{class:"bar",style:"margin-top:4px"},ctrls()));
if(D.loading){b.append(el("div",{class:"skel"}));return}
const gs=D.gsc;if(!gs){b.append(el("div",{class:"glass card"},el("h3",{text:"Search Console data"}),el("div",{class:"empty",text:why("gsc")})));return}
const src=`Search Console API · ${gs.property}`,t=gs.totals,pv=gs.previous;
const k=el("div",{class:"grid g4"});k.append(metric("Clicks",NF(t.clicks),["Actual","b-ok"],src,when(gs.fetched_at),cmpText(t.clicks,pv.clicks),"traffic"),metric("Impressions",NF(t.impressions),["Actual","b-ok"],src,when(gs.fetched_at),cmpText(t.impressions,pv.impressions),"traffic"),metric("CTR",NF(t.ctr*100)+"%",["Actual","b-ok"],src,when(gs.fetched_at),cmpText(t.ctr,pv.ctr),"traffic"),metric("Average position",NF(t.position),["Actual","b-ok"],src,when(gs.fetched_at),cmpText(t.position,pv.position,true),"rank"));b.append(k);
const gr=el("div",{class:"grid g2",style:"margin-top:16px"});
gr.append(chartCard("Clicks and impressions",gs.note,line([{name:"Clicks",c:COL[0],v:gs.by_date.map(r=>r.clicks)},{name:"Impressions",c:COL[1],v:gs.by_date.map(r=>r.impressions)}],gs.by_date.map(r=>r.key)),src+" · "+gs.note+" Each line is scaled to its own maximum."));
gr.append(chartCard("Top pages (clicks)",src,bars(gs.pages.slice(0,10).map(r=>({name:r.key.replace(/^https?:\/\/[^/]+/,"")||"/",val:r.clicks})))));
gr.append(chartCard("Devices (clicks)",src,donut(gs.devices.map((r,i)=>({name:r.key,val:r.clicks,c:COL[i%COL.length]})),NF(t.clicks),"clicks")));
gr.append(chartCard("Countries (clicks)",src,bars(gs.countries.map(r=>({name:r.key.toUpperCase(),val:r.clicks})))));b.append(gr)}

// ---------- Core Web Vitals (PageSpeed Insights) ----------
const TH={lcp:[2500,4000],cls:[.1,.25],tbt:[200,600],fcp:[1800,3000],inp:[200,500],si:[3400,5800]};
const grade=(k,v)=>v===null||v===undefined?["No data","b-un"]:v<=TH[k][0]?["Good","b-ok"]:v<=TH[k][1]?["Needs improvement","b-wa"]:["Poor","b-bad"];
const CATG={FAST:["Good","b-ok"],AVERAGE:["Needs improvement","b-wa"],SLOW:["Poor","b-bad"]};
const ms=v=>v===null||v===undefined?"—":v>=1000?(v/1000).toFixed(1)+" s":Math.round(v)+" ms";
async function renderCwv(){const b=$("cwvBody");b.replaceChildren();const p=cur();if(!p){b.append(el("div",{class:"empty",text:"Add a website first."}));return}
if(!p.verified){b.append(el("div",{class:"vneed"},el("b",{text:"Verify this website first. "}),el("span",{text:"To protect other people's sites, audits and speed tests only run on websites you own. Open Websites and press Check now after adding your code."}),el("p",{},(()=>{const x=el("button",{class:"btn pri",text:"Go to Websites"});x.onclick=()=>{location.hash="#projects"};return x})())));return}
if(D.cwvPid!==p.id){D.cwvPid=p.id;D.cwv=null;try{D.cwv=await api("GET",`/api/projects/${p.id}/cwv`)}catch(e){D.cwv={results:[],err:e.message}}if(cur()!==p)return}
const st=el("select",{"aria-label":"Device"},el("option",{value:"mobile",text:"Mobile"}),el("option",{value:"desktop",text:"Desktop"}));
const pa=el("input",{type:"text",value:"/","aria-label":"Page path",style:"max-width:240px",maxlength:"200"});
const go=el("button",{class:"btn pri",text:"Run test"});go.onclick=async()=>{go.disabled=true;go.textContent="Testing… up to 1 minute";try{await api("POST",`/api/projects/${p.id}/cwv`,{strategy:st.value,path:pa.value.trim()||"/"});D.cwvPid="";toast("Test finished");await renderCwv()}catch(e){toast(e.message);go.disabled=false;go.textContent="Run test"}};
b.append(el("div",{class:"glass card"},el("h3",{text:"Test a page of "+p.domain}),el("div",{class:"bar",style:"margin:0"},st,el("span",{style:"color:var(--mu)",text:p.domain}),pa,go),el("p",{style:"color:var(--mu);font-size:12.5px;margin:10px 0 0",text:"Google's PageSpeed Insights loads your page and measures it. Only pages of this website can be tested. Limit: 10 tests per hour."+(D.cwv&&D.cwv.has_key===false?" No PageSpeed API key is set on the server, so Google's shared quota applies and tests may be refused (README: PageSpeed key).":"")})));
const res=(D.cwv&&D.cwv.results)||[];if(!res.length){b.append(el("div",{class:"empty",style:"margin-top:16px",text:D.cwv&&D.cwv.err?D.cwv.err:"No data available. Press Run test."}));return}
const x=res[0],src=`${x.source} · ${x.strategy} · ${x.url} · ${when(x.fetched_at)}`;
const sc=x.performance_score,sg=sc===null?["No data","b-un"]:sc>=90?["Good","b-ok"]:sc>=50?["Needs improvement","b-wa"]:["Poor","b-bad"];
const k=el("div",{class:"grid g4",style:"margin-top:16px"});
k.append(metric("Performance score",sc===null?"—":sc+"/100",sg,src,when(x.fetched_at),"One simulated lab run","cwv"));
[["Largest Contentful Paint (LCP)","lcp",x.lab.lcp_ms,ms],["Total Blocking Time (TBT)","tbt",x.lab.tbt_ms,ms],["Cumulative Layout Shift (CLS)","cls",x.lab.cls,v=>v===null?"—":v.toFixed(3)]].forEach(([n,key,v,f])=>k.append(metric(n,f(v),grade(key,v),"Lab data · "+src,when(x.fetched_at),"Good ≤ "+(key==="cls"?TH[key][0]:ms(TH[key][0])),"cwv")));
b.append(k);
const fcard=el("div",{class:"glass card",style:"margin-top:16px"},el("h3",{text:"Real-user data (Chrome UX Report)"}));
if(!x.field.exists)fcard.append(el("div",{class:"empty",text:"No data available. Google has no real-user data for this page (not enough visits)."}));
else{const tb=el("tbody");[["LCP","lcp",x.field.lcp_ms,ms],["INP","inp",x.field.inp_ms,ms],["CLS","cls",x.field.cls,v=>v.toFixed(2)]].forEach(([n,key,o,f])=>{const g=o?(CATG[o.category]||grade(key,o.value)):["No data","b-un"];tb.append(el("tr",{},el("td",{text:n}),el("td",{text:o?f(o.value):"—"}),el("td",{},el("span",{class:"badge "+g[1],text:g[0]}))))});
 fcard.append(el("p",{style:"margin:0 0 8px",text:"Overall for this page: "+((CATG[x.field.overall]||["Unknown"])[0])}),el("table",{},el("thead",{},el("tr",{},...["Metric","75th percentile","Rating"].map(t=>el("th",{text:t})))),tb))}
b.append(fcard);
const oc=el("div",{class:"glass card",style:"margin-top:16px"},el("h3",{text:"What to fix first"}));
if(!x.opportunities.length)oc.append(el("div",{class:"empty",text:"Google found no major speed problems in this run."}));else{const ul=el("ul",{class:"ul"});x.opportunities.forEach(o=>ul.append(el("li",{text:o.title+(o.display?" — "+o.display:"")+" (score "+o.score+")"})));oc.append(ul)}
b.append(oc,el("p",{style:"color:var(--mu);font-size:12px",text:x.note}));
const hb=el("tbody");res.forEach(r=>hb.append(el("tr",{},el("td",{text:when(r.fetched_at)}),el("td",{text:r.strategy}),el("td",{text:r.path}),el("td",{text:r.performance_score===null?"—":String(r.performance_score)}))));
b.append(el("div",{class:"glass card scroll",style:"margin-top:16px"},el("h3",{text:"Earlier tests"}),el("table",{},el("thead",{},el("tr",{},...["When","Device","Page","Score"].map(t=>el("th",{text:t})))),hb)))}

// ---------- AI SEO Assistant ----------
async function renderAI(){const b=$("aiBody");b.replaceChildren();const p=cur();if(!p){b.append(el("div",{class:"empty",text:"Add a website first."}));return}
if(D.aiCfg===undefined){try{D.aiCfg=await api("GET","/api/ai/status")}catch(e){D.aiCfg={configured:false}}if(curView!=="assistant")return}
if(!D.aiCfg.configured){renderStub("aiBody",{title:"AI SEO Assistant",lead:"Connect your account to get AI suggestions from your own audit results.",shows:["A prioritised action plan from your audit","Better titles and meta descriptions for a page","A JSON-LD schema draft for a page","Answers to your questions about the audit"],needs:"An Anthropic API key stored as a server secret (README: AI assistant). Nothing is sent to any AI service until it is set up."});return}
if(D.loading){b.append(el("div",{class:"skel"}));return}
if(!D.audit){b.append(el("div",{class:"glass card"},el("h3",{text:"AI SEO Assistant"}),el("div",{class:"empty",text:"No data available. Run a SEO Audit first: the assistant works only from your own audit results."}),el("p",{style:"margin:12px 0 0"},el("a",{class:"btn pri",href:"#audit",text:"Go to SEO Audit"}))));return}
const tk=el("select",{"aria-label":"What should the assistant do"});[["action_plan","Action plan from my audit"],["rewrite_meta","Rewrite title and description of a page"],["schema_draft","Draft schema markup (JSON-LD) for a page"],["ask","Ask a question about my audit"]].forEach(([v,t])=>tk.append(el("option",{value:v,text:t})));
const pg=el("select",{"aria-label":"Page"});D.audit.crawled.filter(c=>c.status===200&&c.title!==undefined).forEach(c=>pg.append(el("option",{value:c.url,text:c.url.replace(/^https?:\/\/[^/]+/,"")||"/"})));
const qu=el("input",{type:"text",maxlength:"500",placeholder:"Your question (max 500 characters)","aria-label":"Question"});
const out=el("div",{style:"margin-top:14px"});const go=el("button",{class:"btn pri",text:"Ask the assistant"});
const rows=el("div",{class:"bar",style:"margin:0"});
const sync=()=>{rows.replaceChildren(tk,...(tk.value==="rewrite_meta"||tk.value==="schema_draft"?[pg]:[]),...(tk.value==="ask"?[qu]:[]),go)};tk.onchange=sync;sync();
go.onclick=async()=>{go.disabled=true;go.textContent="Thinking…";out.replaceChildren(el("div",{class:"skel"}));try{const body={task:tk.value};if(tk.value==="rewrite_meta"||tk.value==="schema_draft")body.url=pg.value;if(tk.value==="ask")body.question=qu.value.trim();
const r=await api("POST",`/api/projects/${p.id}/ai`,body);out.replaceChildren(el("div",{class:"glass card"},el("pre",{style:"white-space:pre-wrap;word-break:break-word;margin:0;font:14px/1.6 inherit;font-family:inherit",text:r.answer}),el("p",{style:"color:var(--mu);font-size:12px;margin:10px 0 0",text:r.source+" · model "+r.model+". "+r.note}),el("p",{style:"margin:8px 0 0"},el("button",{class:"btn",text:"Copy",onclick:async()=>{try{await navigator.clipboard.writeText(r.answer);toast("Copied")}catch(e){toast("Copy not allowed here")}}}))))}catch(e){out.replaceChildren(el("div",{class:"empty",text:e.message}))}go.disabled=false;go.textContent="Ask the assistant"};
b.append(el("div",{class:"glass card"},el("h3",{text:"AI SEO Assistant for "+p.domain}),el("p",{style:"color:var(--mu);font-size:13px;margin:0 0 12px;max-width:80ch",text:"The assistant reads only your latest audit (counts, example issues, and the title/description/H1 of the page you pick) and sends that to the AI service. It never changes your website. Limit: 20 requests per day."}),rows),out)}

// ---------- integrations ----------
async function renderInteg(){const b=$("gcard");b.replaceChildren();const g=D.g||{};const p=cur();renderGsc();
const m=(location.hash.split("?g=")[1]||"");const msgs={denied:"Google access was not allowed.",bad_state:"The sign-in link expired. Try again.",token_failed:"Google did not accept the sign-in. Try again.",no_refresh:"Google did not give long-lasting access. Remove BabaSEO in your Google account permissions and connect again."};
const card=el("div",{class:"glass card",style:"margin-bottom:16px"},el("h3",{text:"Google (Search Console and Analytics, read-only)"}));if(msgs[m])card.append(el("p",{style:"color:var(--bad-t)",text:msgs[m]}));
if(!g.configured)card.append(el("span",{class:"badge b-wa",text:"Not set up on this server"}),el("p",{style:"color:var(--mu);font-size:13px",text:"The server owner must add Google keys first (README, section Google setup). Nothing is sent to Google until then."}));
else if(g.connected){card.append(el("span",{class:"badge b-ok",text:"Connected"}),el("p",{style:"color:var(--mu);font-size:13px",text:"BabaSEO can only read your numbers. Disconnecting revokes the access at Google and deletes the saved copy."}));const d=el("button",{class:"btn dng",text:"Disconnect Google"});d.onclick=async()=>{if(await confirmBox("Disconnect Google","This removes the connection and saved Google data.","Disconnect")){await api("POST","/api/google/disconnect");D.g=null;D.sites=null;loadAll(false)}};card.append(d)}
else{card.append(el("span",{class:"badge "+(g.needs_reconnect?"b-bad":"b-un"),text:g.needs_reconnect?"Sign-in expired":"Not connected"}));const c=el("button",{class:"btn pri",text:g.needs_reconnect?"Reconnect Google":"Connect Google",style:"margin-left:10px"});c.onclick=async()=>{try{const r=await api("POST","/api/google/connect");location.href=r.url}catch(e){toast(e.message)}};card.append(c)}
b.append(card);
if(g.connected&&p){const pc=el("div",{class:"glass card",style:"margin-bottom:16px"},el("h3",{text:"Properties for "+p.name}));b.append(pc);
try{if(!D.sites)D.sites=await api("GET","/api/google/sites")}catch(e){pc.append(el("p",{style:"color:var(--bad-t)",text:e.message}));return}
const gs=el("select",{"aria-label":"Search Console property"},el("option",{value:"",text:"None"}));D.sites.gsc.forEach(s=>gs.append(el("option",{value:s.siteUrl,text:s.siteUrl})));gs.value=p.gsc_site||"";
const ga=el("select",{"aria-label":"GA4 property"},el("option",{value:"",text:"None"}));D.sites.ga4.forEach(s=>ga.append(el("option",{value:s.property,text:s.displayName+" ("+s.property+")"})));ga.value=p.ga4_property||"";
const sv=el("button",{class:"btn pri",text:"Save properties"});sv.onclick=async()=>{try{const r=await api("PUT",`/api/projects/${p.id}/google`,{gsc_site:gs.value||null,ga4_property:ga.value||null});p.gsc_site=r.gsc_site;p.ga4_property=r.ga4_property;toast("Saved");loadAll(false)}catch(e){toast(e.message)}};
pc.append(el("label",{text:"Search Console property"}),gs,el("label",{text:"Google Analytics 4 property"}),ga,el("p",{style:"margin:12px 0 0"},sv))}}

// ---------- more modules ----------
function renderModules(){const b=$("modBody");b.replaceChildren();const rows=[["Rank Tracker","Daily Google positions, SERP features","A SERP data provider (paid, per check)"],["Backlink Intelligence","Backlinks, referring domains, anchors, new and lost links","A backlink data provider or imported data"],["Competitor Intelligence","Competitor keywords, traffic estimates, gaps","A data provider (figures would be estimates)"],["Keyword volume, difficulty, CPC","Keyword research metrics and ideas","A keyword data provider"],["Index Inspection","Is this URL indexed?","Search Console URL Inspection API (not built yet)"],["Local SEO, SERP Analyzer, Content Explorer","Local rankings and web-wide content data","A data provider"],["Ranking-change alerts","Email when positions move","Needs the Rank Tracker data provider first (audit alerts already exist)"],["API management, Billing, Teams","Usage limits, plans, team roles","Plans and limits exist. Billing and teams not built yet"]];
const tb=el("tbody");rows.forEach(r=>tb.append(el("tr",{},el("td",{text:r[0]}),el("td",{text:r[1]}),el("td",{},el("span",{class:"badge b-un",text:"Not available yet"})),el("td",{style:"white-space:normal",text:r[2]}))));
b.append(el("div",{class:"glass card scroll"},el("h3",{text:"Modules that need more than this version has"}),el("p",{style:"color:var(--mu);font-size:13px;margin:0 0 10px;max-width:80ch",text:"These are not faked. Each one needs data or a service that is not connected. They will appear here as real, working screens once connected."}),el("table",{},el("thead",{},el("tr",{},...["Module","What it does","Status","Needs"].map(t=>el("th",{text:t})))),tb)))}
