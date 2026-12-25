/* BabaSEO Cloud 3D layer: card tilt/depth + ambient WebGL scene (lazy, low poly, 2 draw calls).
   No data is drawn here. The scene is decoration only; every chart value comes from the API. */
(function(){"use strict";
const root=document.documentElement,rm=matchMedia("(prefers-reduced-motion: reduce)");
function webgl(){try{const c=document.createElement("canvas");return !!(window.WebGLRenderingContext&&(c.getContext("webgl",{failIfMajorPerformanceCaveat:true})))}catch(e){return false}}
const low=()=>root.classList.contains("lowfx");
const stat={tilt:false,scene:"off",fps:0,draws:0};window.__fx=stat;
function applyMotion(){root.classList.toggle("nofx",rm.matches)}applyMotion();(rm.addEventListener?rm.addEventListener("change",()=>{applyMotion();sceneCheck()}):0);
// atmosphere (CSS only, always present, cheap)
const at=document.createElement("div");at.className="atmos";at.setAttribute("aria-hidden","true");at.append(document.createElement("i"),document.createElement("i"),document.createElement("i"));document.body.prepend(at);
// ---- tilt ----
let cur=null,raf=0,px=0,py=0;
const fine=matchMedia("(hover:hover) and (pointer:fine)");
function frame(){raf=0;if(!cur)return;const r=cur.getBoundingClientRect(),x=(px-r.left)/r.width,y=(py-r.top)/r.height;if(x<0||x>1||y<0||y>1){leave();return}
const max=Math.min(7,Math.max(2.5,900/Math.max(r.width,1)));cur.style.setProperty("--ry",((x-.5)*2*max).toFixed(2)+"deg");cur.style.setProperty("--rx",((.5-y)*2*max*.7).toFixed(2)+"deg");cur.style.setProperty("--mx",(x*100).toFixed(1)+"%");cur.style.setProperty("--my",(y*100).toFixed(1)+"%")}
function leave(){if(!cur)return;cur.classList.remove("hot");cur.style.setProperty("--rx","0deg");cur.style.setProperty("--ry","0deg");cur=null}
document.addEventListener("pointermove",e=>{if(e.pointerType==="touch"||root.classList.contains("nofx")||low()||!fine.matches)return;const t=e.target.closest&&e.target.closest(".tilt");
if(t!==cur){leave();cur=t;if(cur){cur.classList.add("hot");stat.tilt=true}}px=e.clientX;py=e.clientY;if(cur&&!raf)raf=requestAnimationFrame(frame)},{passive:true});
document.addEventListener("pointerleave",leave);window.addEventListener("blur",leave);
// press feedback for touch (no tilt, only a gentle lift)
document.addEventListener("touchstart",e=>{const t=e.target.closest&&e.target.closest(".tilt");if(t){t.classList.add("hot");setTimeout(()=>t.classList.remove("hot"),220)}},{passive:true});
// ---- ambient scene ----
let R=null;
function sceneCheck(){const want=!rm.matches&&!low()&&innerWidth>=700&&webgl()&&!document.hidden;if(want&&!R)startScene();else if(!want&&R)stopScene(false);
stat.scene=R?"webgl":(rm.matches?"off(reduced-motion)":low()?"off(low-end)":innerWidth<700?"off(mobile)":webgl()?"idle":"fallback(no WebGL)")}
function loadThree(){if(window.THREE)return Promise.resolve();return new Promise((res,rej)=>{const s=document.createElement("script");s.src="/vendor/three.min.js";s.onload=res;s.onerror=rej;document.head.append(s)})}
function startScene(){R={dead:false};const mine=R;loadThree().then(()=>{if(R!==mine||mine.dead)return;const T=THREE,cv=document.createElement("canvas");cv.id="amb";cv.setAttribute("aria-hidden","true");document.body.prepend(cv);
let ren;try{ren=new T.WebGLRenderer({canvas:cv,antialias:false,alpha:true,powerPreference:"low-power"})}catch(e){cv.remove();R=null;stat.scene="fallback(WebGL failed)";return}
ren.setPixelRatio(Math.min(devicePixelRatio||1,1.5));ren.setClearColor(0x000000,0);
const sc=new T.Scene(),cam=new T.PerspectiveCamera(45,1,.1,100);cam.position.z=14;
// 26 floating low-poly crystals in ONE instanced mesh (1 draw call)
const N=26,geo=new T.IcosahedronGeometry(1,0),mat=new T.MeshStandardMaterial({color:0xffffff,transparent:true,opacity:.34,roughness:.25,metalness:.1,flatShading:true});
const im=new T.InstancedMesh(geo,mat,N),col=new T.Color(),pal=[0x2563EB,0x22B8A7,0xFF8066,0xBFD4F2],d=new T.Object3D(),S=[];
for(let i=0;i<N;i++){const s=.25+Math.random()*.75,o={x:(Math.random()-.5)*26,y:(Math.random()-.5)*15,z:-4-Math.random()*9,s,r:Math.random()*6,v:.05+Math.random()*.15,p:Math.random()*6};S.push(o);im.setColorAt(i,col.setHex(pal[i%4]))}
im.instanceColor.needsUpdate=true;sc.add(im);
// 70 soft particles, 1 draw call
const pg=new T.BufferGeometry(),pp=new Float32Array(70*3);for(let i=0;i<70;i++){pp[i*3]=(Math.random()-.5)*30;pp[i*3+1]=(Math.random()-.5)*18;pp[i*3+2]=-2-Math.random()*10}
pg.setAttribute("position",new T.BufferAttribute(pp,3));const pm=new T.PointsMaterial({color:0x2563EB,size:.07,transparent:true,opacity:.35,sizeAttenuation:true,depthWrite:false});const pts=new T.Points(pg,pm);sc.add(pts);
sc.add(new T.AmbientLight(0xffffff,.9));const dl=new T.DirectionalLight(0xffffff,.8);dl.position.set(4,6,8);sc.add(dl);
function size(){const w=innerWidth,h=innerHeight;ren.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix()}size();
let mx=0,my=0;const mv=e=>{mx=(e.clientX/innerWidth-.5);my=(e.clientY/innerHeight-.5)};addEventListener("pointermove",mv,{passive:true});
const rs=()=>{if(innerWidth<700){stopScene(false);stat.scene="off(mobile)"}else size()};addEventListener("resize",rs);
let last=0,t0=performance.now(),frames=0,fl=t0,id=0;
function tick(now){id=requestAnimationFrame(tick);if(now-last<33)return;last=now;const t=now/1000;
for(let i=0;i<N;i++){const o=S[i];d.position.set(o.x+Math.sin(t*o.v+o.p)*.8,o.y+Math.cos(t*o.v*1.3+o.p)*.7,o.z);d.rotation.set(t*o.v+o.r,t*o.v*.7+o.r,0);d.scale.setScalar(o.s);d.updateMatrix();im.setMatrixAt(i,d.matrix)}
im.instanceMatrix.needsUpdate=true;cam.position.x+=(mx*1.6-cam.position.x)*.04;cam.position.y+=(-my*1.0-cam.position.y)*.04;cam.lookAt(0,0,-4);ren.render(sc,cam);
frames++;if(now-fl>2000){stat.fps=Math.round(frames*1000/(now-fl));stat.draws=ren.info.render.calls;frames=0;fl=now;if(stat.fps&&stat.fps<18){low()||root.classList.add("lowfx");stopScene(false);stat.scene="off(auto: slow device)"}}}
id=requestAnimationFrame(tick);requestAnimationFrame(()=>cv.classList.add("on"));
mine.stop=()=>{cancelAnimationFrame(id);removeEventListener("pointermove",mv);removeEventListener("resize",rs);geo.dispose();mat.dispose();pg.dispose();pm.dispose();im.dispose();ren.dispose();if(ren.forceContextLoss)ren.forceContextLoss();cv.remove()};
stat.scene="webgl"}).catch(()=>{R=null;stat.scene="fallback(three.js failed to load)"})}
function stopScene(){if(!R)return;R.dead=true;if(R.stop)R.stop();R=null}
document.addEventListener("visibilitychange",sceneCheck);addEventListener("pagehide",stopScene);
// start after the first paint so it never delays the dashboard
(window.requestIdleCallback||setTimeout)(sceneCheck,{timeout:1500});
})();
