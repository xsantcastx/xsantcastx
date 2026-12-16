(()=>{
// Idioma: cada página fija su <html lang>. El español es el original; el inglés usa q_en.js (TE, QE).
const EN=document.documentElement.lang.startsWith("en");
const tr=(es,en)=>EN?en:es;
const BASE=new URL(".",(document.querySelector("link[rel=manifest]")||{}).href||location.href);// /carnet/ desde /carnet/ y /carnet/en/
try{if(!EN&&localStorage.getItem("dgtB_lang")==="en"){location.replace("/carnet/en");return}}catch(e){}
const HE=EN&&typeof QE!=="undefined"&&typeof TE!=="undefined";
const qt=i=>HE&&QE[i]?QE[i][0]:Q[i][1];// enunciado
const qo=i=>HE&&QE[i]?QE[i][1]:Q[i][2];// opciones (mismo orden)
const qe=i=>HE&&QE[i]?QE[i][2]:Q[i][4];// explicación
const qk=i=>HE&&QE[i]?QE[i][3]:Q[i][5];// truco
const tn=k=>HE&&TE[k]?TE[k]:T[k];// nombre del tema
const KEYS=Object.keys(T);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const SIGN={
max:t=>`<circle cx="60" cy="60" r="54" fill="#fff" stroke="#d0281b" stroke-width="12"/><text x="60" y="76" font-size="44" font-weight="800" text-anchor="middle" fill="#111">${t}</text>`,
min:t=>`<circle cx="60" cy="60" r="56" fill="#0a5ab4"/><text x="60" y="76" font-size="44" font-weight="800" text-anchor="middle" fill="#fff">${t}</text>`,
acons:t=>`<rect x="6" y="6" width="108" height="108" rx="10" fill="#0a5ab4"/><rect x="18" y="18" width="84" height="84" rx="6" fill="none" stroke="#fff" stroke-width="3"/><text x="60" y="76" font-size="42" font-weight="800" text-anchor="middle" fill="#fff">${t}</text>`,
fin:t=>`<circle cx="60" cy="60" r="55" fill="#fff" stroke="#888" stroke-width="3"/><text x="60" y="76" font-size="44" font-weight="800" text-anchor="middle" fill="#999">${t}</text><g stroke="#555" stroke-width="5"><line x1="30" y1="100" x2="100" y2="30"/><line x1="22" y1="90" x2="90" y2="22"/><line x1="38" y1="108" x2="108" y2="38"/></g>`,
stop:()=>`<polygon points="37,4 83,4 116,37 116,83 83,116 37,116 4,83 4,37" fill="#d0281b"/><polygon points="40,11 80,11 109,40 109,80 80,109 40,109 11,80 11,40" fill="none" stroke="#fff" stroke-width="3"/><text x="60" y="73" font-size="34" font-weight="800" text-anchor="middle" fill="#fff">STOP</text>`,
ceda:()=>`<polygon points="6,12 114,12 60,108" fill="#d0281b"/><polygon points="26,24 94,24 60,84" fill="#fff"/>`,
noentry:()=>`<circle cx="60" cy="60" r="56" fill="#d0281b"/><rect x="20" y="50" width="80" height="20" fill="#fff"/>`,
noparkstop:()=>`<circle cx="60" cy="60" r="54" fill="#0a5ab4" stroke="#d0281b" stroke-width="12"/><g stroke="#d0281b" stroke-width="11"><line x1="26" y1="26" x2="94" y2="94"/><line x1="94" y1="26" x2="26" y2="94"/></g>`,
nopark:()=>`<circle cx="60" cy="60" r="54" fill="#0a5ab4" stroke="#d0281b" stroke-width="12"/><line x1="26" y1="26" x2="94" y2="94" stroke="#d0281b" stroke-width="11"/>`,
cerrado:()=>`<circle cx="60" cy="60" r="54" fill="#fff" stroke="#d0281b" stroke-width="12"/>`,
peligro:()=>`<polygon points="60,8 114,106 6,106" fill="#fff" stroke="#d0281b" stroke-width="10" stroke-linejoin="round"/><text x="60" y="94" font-size="54" font-weight="800" text-anchor="middle" fill="#111">!</text>`,
obras:()=>`<polygon points="60,8 114,106 6,106" fill="#ffc400" stroke="#d0281b" stroke-width="10" stroke-linejoin="round"/><text x="60" y="94" font-size="54" font-weight="800" text-anchor="middle" fill="#111">!</text>`};
const sign=s=>s?`<div class="sign"><svg viewBox="0 0 120 120" role="img" aria-label="${tr("Señal","Sign")}">${SIGN[s[0]](s[1]||"")}</svg></div>`:"";
const ID=i=>"p"+i;
// ---- estado ----
const LS="dgtB_v1";
let S={v:1,ans:{},sims:[],upd:0};
try{const l=JSON.parse(localStorage.getItem(LS)||"null");if(l&&l.v)S=l}catch(e){}
const syncEl=document.getElementById("sync");
function saveLocal(){try{localStorage.setItem(LS,JSON.stringify(S))}catch(e){}}
let pubT;function save(){S.upd=Date.now();saveLocal();if(localStorage.getItem("dgtB_online")==="1"&&S.g&&S.g.alias){clearTimeout(pubT);pubT=setTimeout(publishNow,4000)}}
function myScore(){const G=g();return{alias:G.alias,xp:G.xp,level:lvl(G.xp).n,best:G.best,weekXp:weekXP()}}
const online=()=>import(new URL("online.js",BASE).href);// funciona igual desde /carnet/en/
async function publishNow(){if(!navigator.onLine)return;try{const m=await online();if(await m.user())await m.publish(myScore())}catch(e){}}
syncEl.textContent=tr("Tu progreso se guarda solo en este móvil. Sin cuentas, sin anuncios.","Your progress is saved only on this phone. No accounts, no ads.");
if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});
// Selector de idioma (enlaces estáticos en la cabecera): recuerda la elección.
document.querySelectorAll("a[data-lang]").forEach(a=>a.addEventListener("click",()=>{try{localStorage.setItem("dgtB_lang",a.dataset.lang)}catch(e){}}));
// Repetición espaciada (tipo Leitner). ans[k]=[aciertos,fallos,últimaOK,racha,rondaPendiente]
// Fallada: vuelve en la siguiente ronda. Aciertos seguidos: vuelve a las 2, 4 y 8 rondas.
// Una fallada solo se da por dominada con 3 aciertos seguidos en rondas distintas; luego reaparece de vez en cuando como control.
const GAP=[1,2,4,8,16,32];
function record(i,ok){const k=ID(i),a=S.ans[k]||[0,0,0,0,0];const st=strk(a);a[ok?0:1]++;a[2]=ok?1:0;a[3]=ok?st+1:0;
const r=S.round||0;a[4]=ok?r+(a[1]>0?GAP[Math.min(a[3],5)]:3*a[3]):r+1;S.ans[k]=a}
function strk(a){return a[3]!=null?a[3]:(a[2]?1:0)}
const need=a=>a[1]>0?3:2;
const pend=i=>{const a=S.ans[ID(i)];return a&&a[1]>0&&strk(a)<3};
const mast=i=>{const a=S.ans[ID(i)];return a&&strk(a)>=need(a)};
const due=i=>{const a=S.ans[ID(i)];return !a||(a[4]||0)<=(S.round||0)+1};// +1: se elige antes de empezar la ronda
function adaptive(pool,n){
const st=i=>strk(S.ans[ID(i)]);
const P=shuffle(pool.filter(i=>pend(i)&&due(i))).sort((a,b)=>st(a)-st(b)).slice(0,7);// fallos que tocan hoy
const C=shuffle(pool.filter(i=>mast(i)&&S.ans[ID(i)][1]>0&&due(i))).slice(0,2);// control de fallos ya dominados
const U=shuffle(pool.filter(i=>!S.ans[ID(i)]));// nuevas
const W=shuffle(pool.filter(i=>S.ans[ID(i)]&&!pend(i)&&!mast(i)&&due(i)));
const rest=shuffle(pool.filter(i=>S.ans[ID(i)])).sort((a,b)=>(S.ans[ID(a)][4]||0)-(S.ans[ID(b)][4]||0));
const out=[...P];for(const L of [C,U,W,rest])for(const i of L){if(out.length>=n)break;if(!out.includes(i))out.push(i)}
return shuffle(out)}
function topicStats(t){let ok=0,ko=0,seen=0,n=0;Q.forEach((q,i)=>{if(q[0]!==t)return;n++;const a=S.ans[ID(i)];if(a){seen++;ok+=a[0];ko+=a[1]}});return{ok,ko,seen,n,pct:ok+ko?Math.round(ok*100/(ok+ko)):null}}
function readiness(){const last=S.sims.slice(-5),passed=last.filter(s=>s.e<=3).length;const streak=(()=>{let c=0;for(let i=S.sims.length-1;i>=0&&S.sims[i].e<=3;i--)c++;return c})();
const avg=last.length?last.reduce((a,s)=>a+s.e,0)/last.length:null;const ready=streak>=5&&avg<=2;return{last,passed,streak,avg,ready}}
// ---- motivación: XP, niveles, rachas, insignias ----
const LV=EN?[[0,"Total noob"],[40,"Clueless pedestrian"],[120,"Cyclist"],[260,"Apprentice"],[500,"Co-pilot"],[850,"Rookie driver"],[1300,"Safe driver"],[1900,"Expert driver"],[2700,"Master of the wheel"],[3800,"Road legend"]]
:[[0,"Noob total"],[40,"Peatón despistado"],[120,"Ciclista"],[260,"Aprendiz"],[500,"Copiloto"],[850,"Conductor novel"],[1300,"Conductor seguro"],[1900,"Conductor experto"],[2700,"Maestro del volante"],[3800,"Leyenda de la carretera"]];
const BADGES=EN?[["first","🚦","First start","Answer your first question"],["c5","🔥","On a roll","5 correct in a row"],["c10","☄️","On fire!","10 correct in a row"],["c20","🚀","Unstoppable","20 correct in a row"],["d3","📅","Consistent","Practise 3 days in a row"],["d7","🗓️","Perfect week","Practise 7 days in a row"],["sim1","📝","First mock exam","Finish a mock exam"],["apto","✅","Pass!","Pass a mock exam"],["zero","💎","Zero mistakes","A mock exam with no mistakes"],["m50","🧠","Elephant memory","Master 50 questions"],["m150","🏅","Road encyclopedia","Master 150 questions"],["ready","🏁","Ready for the DGT","Hit the readiness goal"]]
:[["first","🚦","Primer arranque","Responde tu primera pregunta"],["c5","🔥","En racha","5 aciertos seguidos"],["c10","☄️","¡En llamas!","10 aciertos seguidos"],["c20","🚀","Imparable","20 aciertos seguidos"],["d3","📅","Constante","3 días seguidos practicando"],["d7","🗓️","Semana perfecta","7 días seguidos practicando"],["sim1","📝","Primer simulacro","Termina un simulacro"],["apto","✅","¡Apto!","Aprueba un simulacro"],["zero","💎","Cero fallos","Simulacro sin ningún fallo"],["m50","🧠","Memoria de elefante","Domina 50 preguntas"],["m150","🏅","Enciclopedia vial","Domina 150 preguntas"],["ready","🏁","Listo para la DGT","Cumple la meta del medidor"]];
const ROAST=EN?["Seriously? Not even an e-scooter would pull that 🛴","Oops… the examiner is already taking notes 📝","With that answer they'll send you back to driving school on foot 🚶","Level {lv}: {name}. And it shows 😅","Wrong! But relax, the trick below has your back 👇","That was scarier than a roundabout at rush hour 🌀","Even the satnav got lost on that one 🗺️","Breathe. Read the trick. Come back stronger 💪","Did you just guess? Because luck hates you 🎲","Noob detected 🚨 Read the explanation and on to the next one"]
:["¿En serio? Eso no lo hace ni un patinete 🛴","Uy… el examinador ya está apuntando cosas 📝","Con esa respuesta te devuelven a la autoescuela andando 🚶","Nivel {lv}: {name}. Se nota 😅","¡Error! Pero tranquilo, el truco de abajo te salva 👇","Eso ha sido más peligroso que una rotonda en hora punta 🌀","Hasta el GPS se ha perdido con esa 🗺️","Respira. Lee el truco. Vuelve más fuerte 💪","¿Lo has adivinado al azar? Porque el azar te odia 🎲","Noob detectado 🚨 Lee la explicación y a por la siguiente"];
const BRAG=EN?["Nice! 👌","Correct! The examiner is smiling 😎","Now that's driving! 🚗","Smooth! 🎯","That's it! 💪"]:["¡Bien! 👌","¡Correcto! El examinador sonríe 😎","¡Así se conduce! 🚗","¡Fino! 🎯","¡Eso es! 💪"];
const LOSE=EN?["You just lost a {n}-answer streak. That hurt more than a speeding fine 💸","Bye-bye {n}-answer streak… back to square one 🔄"]:["Has perdido una racha de {n}. Te ha dolido más que una multa 💸","Adiós racha de {n}… vuelta a empezar 🔄"];
const pick=(a,o)=>{let t=a[Math.floor(Math.random()*a.length)];for(const k in o||{})t=t.replaceAll("{"+k+"}",o[k]);return t};
const SIMFAIL=EN?["FAIL. The examiner just ordered a double espresso ☕ Go over your mistakes and come back.","Failed. Not today, but with the tricks below the next one's yours 💥","Oof… the DGT is inviting you to pay another exam fee. Review and rematch!"]:["NO APTO. El examinador ha pedido un café doble ☕ Repasa tus fallos y vuelve.","Suspenso. Hoy no, pero con los trucos de abajo el próximo cae 💥","Uf… con esto la DGT te invita a otra tasa. ¡Repaso y revancha!"];
const SIMPASS=EN?["PASS! The examiner wants your autograph ✍️","Passed! That's how it's done 🏁","You can almost smell that licence! 🪪"]:["¡APTO! El examinador quiere tu autógrafo ✍️","¡Aprobado! Así se hace 🏁","¡Ese carnet ya huele! 🪪"];
function g(){if(!S.g)S.g={xp:0,combo:0,best:0,day:null,days:0,b:{}};return S.g}
const today=()=>{const d=new Date();return d.getFullYear()+"-"+(d.getMonth()+1)+"-"+d.getDate()};
const yday=()=>{const d=new Date(Date.now()-864e5);return d.getFullYear()+"-"+(d.getMonth()+1)+"-"+d.getDate()};
function lvl(xp){let i=0;while(i+1<LV.length&&xp>=LV[i+1][0])i++;const nx=LV[i+1];return{i,n:i,name:LV[i][1],from:LV[i][0],to:nx?nx[0]:null,pct:nx?Math.round((xp-LV[i][0])*100/(nx[0]-LV[i][0])):100}}
function dayStreak(){const G=g();return G.day===today()||G.day===yday()?G.days:0}
const fx=[];// eventos para celebrar
function award(id){const G=g();if(G.b[id])return;G.b[id]=Date.now();const b=BADGES.find(x=>x[0]===id);fx.push(["badge",b])}
function wkId(d=new Date()){const t=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()));const day=t.getUTCDay()||7;t.setUTCDate(t.getUTCDate()+4-day);const y=t.getUTCFullYear();return y+"-W"+String(Math.ceil(((t-Date.UTC(y,0,1))/864e5+1)/7)).padStart(2,"0")}
function weekXP(){const G=g();return G.wk&&G.wk.id===wkId()?G.wk.xp:0}
function addXP(n){const G=g(),before=lvl(G.xp).n;G.xp+=n;G.wk={id:wkId(),xp:weekXP()+n};const L=lvl(G.xp);if(L.n>before)fx.push(["level",L])}
function touchDay(){const G=g(),t=today();if(G.day===t)return;G.days=G.day===yday()?G.days+1:1;G.day=t;if(G.days>=2)fx.push(["day",G.days]);if(G.days>=3)award("d3");if(G.days>=7)award("d7")}
function gain(ok,live){const G=g();touchDay();award("first");
if(live){if(!ok&&!(G.combo>=5)){const L=lvl(G.xp);fx.push(["roast",pick(ROAST,{lv:L.n,name:L.name})])}else if(ok&&Math.random()<.35&&![5,10,15,20,30,50].includes(G.combo+1))fx.push(["brag",pick(BRAG)])}
if(ok){G.combo++;G.best=Math.max(G.best,G.combo);addXP(10+Math.min(G.combo,10));
if(live&&[5,10,15,20,30,50].includes(G.combo))fx.push(["combo",G.combo]);
if(G.combo>=5)award("c5");if(G.combo>=10)award("c10");if(G.combo>=20)award("c20")}else{if(live&&G.combo>=5)fx.push(["lost",G.combo]);G.combo=0;addXP(2)}
const m=Q.filter((_,i)=>mast(i)).length;if(m>=50)award("m50");if(m>=150)award("m150")}
function vib(p){try{navigator.vibrate&&navigator.vibrate(p)}catch(e){}}
const RM=matchMedia("(prefers-reduced-motion: reduce)").matches;
function toast(html,cls){let w=document.getElementById("toasts");if(!w){w=document.createElement("div");w.id="toasts";w.setAttribute("aria-live","polite");document.body.appendChild(w)}
while(w.children.length>=2)w.firstChild.remove();const t=document.createElement("div");t.className="toast "+(cls||"");t.innerHTML=html;w.appendChild(t);setTimeout(()=>{t.classList.add("out");setTimeout(()=>t.remove(),400)},2600)}
function confetti(n){if(RM)return;const c=document.createElement("canvas");c.className="confetti";document.body.appendChild(c);const x=c.getContext("2d");const W=c.width=innerWidth,H=c.height=innerHeight;
const col=["#ffc400","#0a5ab4","#138a43","#d0281b","#ffffff"];const P=Array.from({length:n||120},()=>({x:W/2+(Math.random()-.5)*W*.3,y:H*.35,vx:(Math.random()-.5)*12,vy:-Math.random()*14-4,r:Math.random()*6+4,c:col[Math.floor(Math.random()*5)],a:Math.random()*6,va:(Math.random()-.5)*.4}));
let f=0;(function step(){x.clearRect(0,0,W,H);P.forEach(p=>{p.vy+=.35;p.vx*=.99;p.x+=p.vx;p.y+=p.vy;p.a+=p.va;x.save();x.translate(p.x,p.y);x.rotate(p.a);x.fillStyle=p.c;x.fillRect(-p.r/2,-p.r/4,p.r,p.r/2);x.restore()});if(++f<150)requestAnimationFrame(step);else c.remove()})()}
function levelUp(L){const o=document.createElement("div");o.className="lvup";o.innerHTML=`<div class="lvcard"><div class="lvn">${tr("Nivel","Level")} ${L.n}</div><div class="lvname">${esc(L.name)}</div><p>${tr("¡Has subido de nivel!","You levelled up!")}</p><button class="pri">${tr("¡Vamos!","Let's go!")}</button></div>`;
document.body.appendChild(o);o.querySelector("button").onclick=()=>{o.classList.add("out");setTimeout(()=>o.remove(),300)};o.querySelector("button").focus();confetti(160);vib([30,40,30,40,80])}
function celebrate(){while(fx.length){const [k,v]=fx.shift();
if(k==="combo"){toast(EN?`<span class="flame">🔥</span> <b>${v} in a row!</b> ${v>=10?"You're on fire":"You're on a roll"}`:`<span class="flame">🔥</span> <b>¡${v} seguidas!</b> ${v>=10?"Estás en llamas":"Vas en racha"}`,"hot");if(v>=10)confetti(70)}
else if(k==="lost")toast(pick(LOSE,{n:v}),"cool");
else if(k==="roast")toast(esc(v),"roast");
else if(k==="brag")toast(esc(v),"ok");
else if(k==="day")toast(EN?`<span class="flame">🔥</span> <b>${v} days in a row</b> practising`:`<span class="flame">🔥</span> <b>${v} días seguidos</b> practicando`,"hot");
else if(k==="badge")toast(`<span class="bico">${v[1]}</span> <b>${tr("Insignia","Badge")}: ${esc(v[2])}</b><br><small>${esc(v[3])}</small>`,"gold");
else if(k==="level")levelUp(v)}}
function playerCard(){const G=g(),L=lvl(G.xp),ds=dayStreak();
return `<div class="player"><div class="pl-top"><div class="pl-badge">${L.n}</div><div class="pl-info"><div class="pl-lv">${tr("Nivel","Level")} ${L.n} · <b>${esc(L.name)}</b></div><div class="xpbar"><i style="width:${L.pct}%"></i></div><div class="note">${G.xp} XP${L.to?(EN?` · ${L.to-G.xp} to “${esc(LV[L.i+1][1])}”`:` · ${L.to-G.xp} para «${esc(LV[L.i+1][1])}»`):tr(" · nivel máximo"," · max level")}</div></div></div>
<div class="stats"><div class="st${ds?" on":""}"><span class="flame">🔥</span><b>${ds}</b><small>${EN?(ds==1?"day in a row":"days in a row"):`día${ds==1?"":"s"} seguido${ds==1?"":"s"}`}</small></div><div class="st${G.combo>=5?" on":""}"><span>⚡</span><b>${G.combo}</b><small>${tr("racha actual","current streak")}</small></div><div class="st"><span>🏆</span><b>${G.best}</b><small>${tr("mejor racha","best streak")}</small></div></div>
${localStorage.getItem("dgtB_online")==="1"&&G.alias?`<button class="ghost signin" data-a="rank">🏆 ${tr("Juegas como","Playing as")} <b>${esc(G.alias)}</b> · ${tr("ver ranking","see ranking")}</button>`:`<button class="pri signin" data-a="rank">🏆 ${tr("Entrar con Google y salir en el ranking","Sign in with Google and join the ranking")}</button>`}
<details class="badges"><summary>${EN?`Badges: ${Object.keys(G.b).length} of ${BADGES.length}`:`Insignias: ${Object.keys(G.b).length} de ${BADGES.length}`}</summary><div class="bgrid">${BADGES.map(b=>`<div class="bd${G.b[b[0]]?" got":""}" title="${esc(b[3])}"><span>${b[1]}</span><b>${esc(b[2])}</b><small>${esc(b[3])}</small></div>`).join("")}</div></details></div>`}
function gauge(){const r=readiness();const big=document.getElementById("gbig"),sub=document.getElementById("gsub");
let pct=Math.min(100,r.streak*20);if(r.ready){if(!g().b.ready){award("ready");setTimeout(celebrate,300)}big.textContent=tr("¡Listo!","Ready!");sub.textContent=EN?"5 mock exams passed in a row with an average of "+r.avg.toFixed(1)+" mistakes. You can book your exam.":"5 simulacros seguidos aprobados con una media de "+r.avg.toFixed(1)+" fallos. Puedes pedir cita para el examen."}
else if(!S.sims.length){big.textContent=tr("Aún no","Not yet");sub.textContent=tr("Haz tu primer simulacro. Objetivo: 5 aprobados seguidos con una media de 2 fallos o menos.","Take your first mock exam. Goal: pass 5 in a row averaging 2 mistakes or fewer.")}
else if(r.streak>=3){big.textContent=tr("Casi listo","Almost ready");sub.textContent=EN?r.streak+" passed in a row. "+(5-r.streak)+" more to reach the goal."+(r.avg>2?" Get your average down to 2 mistakes or fewer.":""):r.streak+" aprobados seguidos. Te faltan "+(5-r.streak)+" para la meta."+(r.avg>2?" Baja la media de fallos a 2 o menos.":"")}
else{big.textContent=tr("Aún no","Not yet");sub.textContent=EN?"Current streak: "+r.streak+" pass"+(r.streak==1?"":"es")+" in a row. Goal: 5 in a row averaging 2 mistakes or fewer.":"Racha actual: "+r.streak+" aprobado"+(r.streak==1?"":"s")+" seguido"+(r.streak==1?"":"s")+". Meta: 5 seguidos con media de 2 fallos o menos."}
document.getElementById("gbar").style.width=pct+"%";
document.getElementById("gdots").innerHTML=Array.from({length:5},(_,i)=>{const s=r.last[i];return s?`<span class="dot ${s.e<=3?"p":"f"}" title="${s.e} ${tr("fallos","mistakes")}">${s.e}</span>`:`<span class="dot">·</span>`}).join("")}
const app=document.getElementById("app");
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const T_MIX=tr("Práctica rápida","Quick practice"),T_WRONG=tr("Repaso de fallos","Mistakes review");
let Z=null;// sesión actual
function home(){Z=null;document.body.classList.remove("inq");gauge();
const wrong=Q.filter((_,i)=>pend(i)).length,mastered=Q.filter((_,i)=>mast(i)).length;
const totalSeen=Object.keys(S.ans).length;
const H1=EN?`${playerCard()}<div class="acts">
<button class="pri" data-a="sim"><b>Mock exam</b><span>30 questions · 30 minutes · max 3 mistakes</span></button>
<button data-a="mix"><b>Quick practice</b><span>10 questions: your pending mistakes first, then new questions</span></button>
<button data-a="rank"><b>🏆 Leaderboard</b><span>Compete with everyone: this week and all time</span></button>
<button data-a="wrong" ${wrong?"":"disabled"}><b>Review my mistakes</b><span>${wrong?wrong+" pending mistake"+(wrong==1?"":"s")+" (cleared after 3 correct answers in a row in different rounds)":"You have no pending mistakes"}</span></button>
</div>
<h2>Practise by topic</h2>`:`${playerCard()}<div class="acts">
<button class="pri" data-a="sim"><b>Simulacro de examen</b><span>30 preguntas · 30 minutos · máximo 3 fallos</span></button>
<button data-a="mix"><b>Práctica rápida</b><span>10 preguntas: primero tus fallos pendientes, luego preguntas nuevas</span></button>
<button data-a="rank"><b>🏆 Ranking</b><span>Compite con todos: esta semana y de siempre</span></button>
<button data-a="wrong" ${wrong?"":"disabled"}><b>Repasar mis fallos</b><span>${wrong?wrong+" fallos pendientes (se quitan tras 3 aciertos seguidos en rondas distintas)":"No tienes fallos pendientes"}</span></button>
</div>
<h2>Practicar por tema</h2>`;
app.innerHTML=H1+`<div class="topics">${KEYS.map(k=>{const s=topicStats(k);const weak=s.pct!==null&&s.ok+s.ko>=5&&s.pct<85;
return `<button class="tp${weak?" weak":""}" data-t="${k}"><b>${esc(tn(k))}</b><div class="row"><span>${Q.filter((q,i)=>q[0]===k&&mast(i)).length}/${s.n} ${tr("dominadas","mastered")}</span><span>${s.pct===null?tr("sin datos","no data"):s.pct+tr("% aciertos","% correct")}${weak?tr(" · a reforzar"," · needs work"):""}</span></div><div class="bar"><i style="width:${s.pct||0}%"></i></div></button>`}).join("")}</div>
<h2>${tr("Tus simulacros","Your mock exams")}</h2>
<p class="note">${S.sims.length?S.sims.slice(-10).reverse().map(s=>`${new Date(s.d).toLocaleDateString(EN?"en-GB":"es-ES")}: ${s.e} ${EN?"mistake":"fallo"}${s.e==1?"":"s"} ${s.e<=3?"✓":"✗"}`).join(" · "):tr("Todavía no has hecho ninguno.","You haven't taken any yet.")}</p>`+(EN?`
<p class="note">Question bank: ${Q.length} original questions in ${KEYS.length} topics. You've seen ${totalSeen} and mastered ${mastered}. A question you've got wrong needs 3 correct answers in a row in different rounds to count as mastered. The real DGT exam has 30 questions with 3 options each; the DGT is gradually introducing video questions on hazard perception, which you practise here with described situations.</p>
<h2>Install the app on your phone</h2>
<div class="qcard install">${window.__bip?`<button class="pri" id="inst">Install now</button>`:""}
<p><b>Android (Samsung, Xiaomi…) with Chrome or Samsung Internet:</b> open the menu (⋮ or ☰) and tap “Install app” or “Add to Home screen”.</p>
<p><b>iPhone or iPad with Safari:</b> tap the Share button (the square with the arrow pointing up) and choose “Add to Home Screen”.</p>
<p class="note">Once installed it works offline. It's free, with no ads and no sign-up.</p></div>
<h2>Backup</h2>
<p class="note">Your progress lives only on this device. If you switch phones or clear your browser data, save a backup first and load it on the new one.</p>
<div class="acts"><button id="exp"><b>Save backup</b><span>Download a file with your progress</span></button><button id="imp"><b>Load backup</b><span>Restore your progress from a file</span></button></div>
<input type="file" id="impf" accept=".json,application/json" hidden>
<p class="note">Original questions written for practice; this is not an official DGT app. Always check the current rules at dgt.es.</p>`:`
<p class="note">Banco: ${Q.length} preguntas originales en ${KEYS.length} temas. Has visto ${totalSeen} y dominas ${mastered}. Una pregunta que has fallado necesita 3 aciertos seguidos en rondas distintas para darse por dominada. El examen real de la DGT tiene 30 preguntas de 3 opciones; la DGT está introduciendo poco a poco preguntas con vídeo sobre percepción del riesgo, que aquí se practican con situaciones descritas.</p>
<h2>Instala la app en tu móvil</h2>
<div class="qcard install">${window.__bip?`<button class="pri" id="inst">Instalar ahora</button>`:""}
<p><b>Android (Samsung, Xiaomi…) con Chrome o Samsung Internet:</b> abre el menú (⋮ o ☰) y pulsa «Instalar aplicación» o «Añadir a pantalla de inicio».</p>
<p><b>iPhone o iPad con Safari:</b> pulsa el botón Compartir (el cuadrado con la flecha hacia arriba) y elige «Añadir a pantalla de inicio».</p>
<p class="note">Una vez instalada funciona sin internet. Es gratis, sin anuncios y sin registro.</p></div>
<h2>Copia de seguridad</h2>
<p class="note">Tu progreso vive solo en este dispositivo. Si cambias de móvil o borras los datos del navegador, guarda antes una copia y cárgala en el nuevo.</p>
<div class="acts"><button id="exp"><b>Guardar copia</b><span>Descarga un archivo con tu progreso</span></button><button id="imp"><b>Cargar copia</b><span>Recupera tu progreso desde un archivo</span></button></div>
<input type="file" id="impf" accept=".json,application/json" hidden>
<p class="note">Preguntas originales redactadas para practicar; no es una app oficial de la DGT. Comprueba siempre la normativa vigente en dgt.es.</p>`);
const ib=document.getElementById("inst");if(ib)ib.onclick=async()=>{const e=window.__bip;if(!e)return;e.prompt();await e.userChoice;window.__bip=null;home()};
document.getElementById("exp").onclick=()=>{const b=new Blob([JSON.stringify(S)],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(b);a.download=tr("progreso-dgt-","dgt-progress-")+new Date().toISOString().slice(0,10)+".json";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
const f=document.getElementById("impf");document.getElementById("imp").onclick=()=>f.click();
f.onchange=async()=>{try{const d=JSON.parse(await f.files[0].text());if(!d||!d.v||typeof d.ans!=="object"||!Array.isArray(d.sims))throw 0;S=d;saveLocal();home();syncEl.textContent=tr("Copia cargada correctamente.","Backup loaded successfully.")}catch(e){syncEl.textContent=tr("Ese archivo no es una copia válida.","That file isn't a valid backup.")}};
app.querySelectorAll("[data-a]").forEach(b=>b.onclick=()=>{const a=b.dataset.a;
if(a==="sim")startSim();else if(a==="rank")rankScreen("week");else if(a==="mix")startPractice(adaptive(Q.map((_,i)=>i),10),T_MIX,"mix");
else startPractice(shuffle(Q.map((_,i)=>i).filter(pend)).slice(0,15),T_WRONG,"wrong")});
app.querySelectorAll("[data-t]").forEach(b=>b.onclick=()=>{const t=b.dataset.t;
const idx=Q.map((q,i)=>i).filter(i=>Q[i][0]===t);
// prioriza no vistas y falladas
startPractice(adaptive(idx,10),tn(t),t)})}
function score(i){const a=S.ans[ID(i)];if(!a)return 0;return a[2]===0?-1:1+a[0]}
// kind: clave del tema, "mix" o "wrong" (para «Otra ronda» en cualquier idioma)
function startPractice(list,title,kind){S.round=(S.round||0)+1;Z={mode:"p",list,title,kind,i:0,perm:list.map(()=>shuffle([0,1,2])),ch:Array(list.length).fill(null),done:Array(list.length).fill(false)};qview();scrollTo(0,0)}
function startSim(){S.round=(S.round||0)+1;// reparto proporcional por temas
const by={};Q.forEach((q,i)=>(by[q[0]]=by[q[0]]||[]).push(i));let pool=[];KEYS.forEach(k=>{const n=Math.max(1,Math.round(by[k].length/Q.length*30));pool.push(...shuffle(by[k].slice()).slice(0,n))});
pool=shuffle(pool);if(pool.length>30)pool=pool.slice(0,30);while(pool.length<30){const r=Math.floor(Math.random()*Q.length);if(!pool.includes(r))pool.push(r)}
Z={mode:"s",list:pool,title:tr("Simulacro","Mock exam"),i:0,perm:pool.map(()=>shuffle([0,1,2])),ch:Array(30).fill(null),end:Date.now()+30*60e3};qview();scrollTo(0,0);tick()}
function tick(){if(!Z||Z.mode!=="s"||Z.fin)return;const left=Z.end-Date.now();const el=document.getElementById("tm");
if(left<=0){finishSim();return}if(el)el.textContent=Math.floor(left/60e3)+":"+String(Math.floor(left/1e3)%60).padStart(2,"0");setTimeout(tick,500)}
function qview(){document.body.classList.add("inq");const z=Z,qi=z.list[z.i],q=Q[qi],c=z.ch[z.i];const show=(z.mode==="p"&&z.done[z.i])||z.fin;
const O=qo(qi);const P=z.perm[z.i];const opts=P.map((j,pos)=>{const o=O[j];let cl="opt";if(show){if(j===q[3])cl+=" ok";else if(j===c)cl+=" ko"}else if(j===c)cl+=" sel";
return `<button class="${cl}" data-o="${j}" ${show?"disabled":""}><span class="k">${"abc"[pos]}</span><span>${esc(o)}</span></button>`}).join("");
const exp=show?`<div class="exp${c===q[3]?"":" bad"}"><b>${c===q[3]?tr("¡Correcto!","Correct!"):c===null?tr("Sin responder.","Not answered."):tr("Incorrecto.","Wrong.")}</b> ${EN?`The correct answer is ${"abc"[P.indexOf(q[3])]}.`:`La respuesta correcta es la ${"abc"[P.indexOf(q[3])]}.`} ${esc(qe(qi))}</div><div class="trick"><b>${tr("Truco para recordarlo:","Trick to remember it:")}</b> ${esc(qk(qi))}</div>`:"";
const top=z.mode==="s"?`<span>${EN?`Question ${z.i+1} of 30`:`Pregunta ${z.i+1} de 30`} · ${esc(tn(q[0]))}</span>${z.fin?`<span>${tr("Revisión","Review")}</span>`:`<span class="timer" id="tm"></span>`}`:`<span>${esc(z.title)} · ${z.i+1} ${tr("de","of")} ${z.list.length}</span><span>${g().combo>=3?`<span class="combo">🔥 ${g().combo}</span> `:""}${esc(tn(q[0]))}</span>`;
const grid=z.mode==="s"?`<div class="grid30">${z.list.map((x,j)=>{let cl="";if(z.fin)cl=z.ch[j]===Q[x][3]?"g":"r";else if(z.ch[j]!==null)cl="a";if(j===z.i)cl+=" cur";return `<button class="${cl}" data-j="${j}">${j+1}</button>`}).join("")}</div>`:"";
const last=z.i===z.list.length-1;let nav;
if(z.mode==="p")nav=`<button class="ghost" data-n="exit">${tr("Salir","Exit")}</button><button class="ghost" data-n="prev" ${z.i?"":"disabled"}>${tr("← Anterior","← Previous")}</button>${z.done[z.i]?`<button class="pri" data-n="${last?"pend":"next"}">${last?tr("Ver resultado","See result"):tr("Siguiente","Next")}</button>`:`<button class="pri" data-n="check" ${c===null?"disabled":""}>${tr("Comprobar","Check")}</button>`}`;
else if(z.fin)nav=`<button class="ghost" data-n="prev" ${z.i?"":"disabled"}>${tr("Anterior","Previous")}</button><button data-n="exit">${tr("Volver al inicio","Back to home")}</button><button class="pri" data-n="next" ${last?"disabled":""}>${tr("Siguiente","Next")}</button>`;
else nav=`<button class="ghost" data-n="prev" ${z.i?"":"disabled"}>${tr("Anterior","Previous")}</button><button data-n="send">${tr("Entregar examen","Submit exam")}</button><button class="pri" data-n="next" ${last?"disabled":""}>${tr("Siguiente","Next")}</button>`;
app.innerHTML=`<div class="quiz"><div class="qtop">${top}</div>${grid}<div class="qcard">${sign(q[6])}<h3>${esc(qt(qi))}</h3>${opts}${exp}</div><div class="nav">${nav}</div><p class="note" id="msg"></p></div>`;
if(z.mode==="s"&&!z.fin)tick();
app.querySelectorAll("[data-o]").forEach(b=>b.onclick=()=>{z.ch[z.i]=+b.dataset.o;qview()});
app.querySelectorAll("[data-j]").forEach(b=>b.onclick=()=>{z.i=+b.dataset.j;qview()});
app.querySelectorAll("[data-n]").forEach(b=>b.onclick=()=>{const n=b.dataset.n;
if(n==="exit")home();else if(n==="next"){z.i++;qview()}else if(n==="prev"){z.i--;qview()}
else if(n==="check"){z.done[z.i]=true;const ok=c===q[3];record(qi,ok);gain(ok,true);save();qview();vib(ok?25:[60,50,60]);const cd=app.querySelector(".qcard");if(cd&&!RM)cd.classList.add(ok?"pop":"shake");celebrate()}
else if(n==="pend")practiceResult();
else if(n==="send"){const blank=z.ch.filter(x=>x===null).length;if(blank&&!z.confirm){z.confirm=1;document.getElementById("msg").textContent=EN?`You have ${blank} question${blank==1?"":"s"} unanswered (they count as mistakes). Tap “Submit exam” again to finish.`:`Te quedan ${blank} sin responder (cuentan como fallo). Pulsa «Entregar examen» otra vez para terminar.`;return}finishSim()}})}
function practiceResult(){document.body.classList.remove("inq");const z=Z;const ok=z.list.filter((qi,j)=>z.ch[j]===Q[qi][3]).length;
const bad=z.list.map((qi,j)=>[qi,j]).filter(([qi,j])=>z.ch[j]!==Q[qi][3]);
app.innerHTML=`<div class="quiz"><div class="res ${ok>=z.list.length*.9?"p":"f"}"><div class="big">${ok}/${z.list.length}</div><div>${esc(z.title)}</div></div><div class="nav"><button data-n="home">${tr("Volver al inicio","Back to home")}</button><button data-n="rev">${tr("Revisar todas","Review all")}</button><button class="pri" data-n="again">${tr("Otra ronda","Another round")}</button></div>
${bad.length?`<h2>${tr("Tus fallos, con su truco","Your mistakes, with their tricks")}</h2>${bad.map(([qi,j])=>{const q=Q[qi];return `<div class="qcard" style="margin-bottom:12px"><h3>${esc(qt(qi))}</h3><div class="exp bad"><b>${tr("Respuesta correcta:","Correct answer:")}</b> ${esc(qo(qi)[q[3]])}<br>${esc(qe(qi))}</div><div class="trick"><b>${tr("Truco:","Trick:")}</b> ${esc(qk(qi))}</div></div>`}).join("")}`:""}</div>`;
app.querySelector('[data-n=rev]').onclick=()=>{z.i=0;qview();scrollTo(0,0)};
app.querySelector('[data-n=home]').onclick=home;app.querySelector('[data-n=again]').onclick=()=>{const t=T[z.kind]?z.kind:null;if(t){startPractice(adaptive(Q.map((q,i)=>i).filter(i=>Q[i][0]===t),10),tn(t),t)}else if(z.kind==="wrong")startPractice(shuffle(Q.map((_,i)=>i).filter(pend)).slice(0,15),T_WRONG,"wrong");else startPractice(adaptive(Q.map((_,i)=>i),10),T_MIX,"mix")}}
function finishSim(){const z=Z;if(z.fin)return;z.fin=true;let e=0;z.list.forEach((qi,j)=>{const ok=z.ch[j]===Q[qi][3];if(!ok)e++;record(qi,ok);gain(ok,false)});award("sim1");if(e<=3){award("apto");addXP(e?50:100)}if(!e)award("zero");
S.sims.push({d:Date.now(),e,p:e<=3?1:0,m:Math.round((30*60e3-(Math.max(0,z.end-Date.now())))/60e3)});if(S.sims.length>60)S.sims=S.sims.slice(-60);save();gauge();
const wrongT={};z.list.forEach((qi,j)=>{if(z.ch[j]!==Q[qi][3])wrongT[Q[qi][0]]=(wrongT[Q[qi][0]]||0)+1});
app.innerHTML=`<div class="quiz"><div class="res ${e<=3?"p":"f"}"><div class="big">${e<=3?tr("APTO","PASS"):tr("NO APTO","FAIL")}</div><div>${EN?`${e} mistake${e==1?"":"s"} out of 30 ${e<=3?"· well done!":"· the maximum is 3"}`:`${e} fallo${e==1?"":"s"} de 30 ${e<=3?"· ¡bien hecho!":"· el máximo es 3"}`}</div><div class="quip">${esc(e<=3?pick(SIMPASS):pick(SIMFAIL))}</div><div class="xpgain">+${(30-e)*10+(e<=3?(e?50:100):0)} ${tr("XP aprox.","XP approx.")}</div></div>
${e?`<p>${tr("Temas donde fallaste:","Topics where you slipped up:")} ${Object.entries(wrongT).map(([k,n])=>esc(tn(k))+" ("+n+")").join(", ")}.</p>`:`<p>${tr("¡Sin ningún fallo!","Not a single mistake!")}</p>`}
<div class="nav"><button data-n="home">${tr("Volver al inicio","Back to home")}</button><button data-n="rev">${tr("Revisar respuestas","Review answers")}</button><button class="pri" data-n="sim">${tr("Otro simulacro","Another mock exam")}</button></div></div>`;
app.querySelector('[data-n=home]').onclick=home;app.querySelector('[data-n=sim]').onclick=startSim;
if(e<=3)confetti(e?120:220);setTimeout(celebrate,e<=3?700:200);
app.querySelector('[data-n=rev]').onclick=()=>{const f=z.list.findIndex((qi,j)=>z.ch[j]!==Q[qi][3]);z.i=f<0?0:f;qview();scrollTo(0,0)}}
// ---- ranking online (opcional) ----
let rankTok=0;const within=(pr,ms)=>Promise.race([pr,new Promise((_,j)=>setTimeout(()=>j({code:"timeout"}),ms))]);
async function rankScreen(kind){Z=null;document.body.classList.add("inq");scrollTo(0,0);const tok=++rankTok;const gone=()=>tok!==rankTok||!app.querySelector(".quiz.rank");// el usuario ya salió
const shell=(inner)=>{app.innerHTML=`<div class="quiz rank"><div class="nav" style="margin:0 0 14px"><button class="ghost" data-r="home">${tr("← Inicio","← Home")}</button></div><h2 style="margin-top:0">🏆 ${tr("Ranking","Leaderboard")}</h2><div class="tabs"><button data-k="week" class="${kind==="week"?"on":""}">${tr("Esta semana","This week")}</button><button data-k="all" class="${kind==="all"?"on":""}">${tr("De siempre","All time")}</button></div>${inner}</div>`;
app.querySelector('[data-r=home]').onclick=home;app.querySelectorAll("[data-k]").forEach(b=>b.onclick=()=>rankScreen(b.dataset.k))};
if(!navigator.onLine){shell(`<p class="note">${tr("Sin conexión. El ranking necesita internet; tu progreso sigue guardado en el móvil.","You're offline. The leaderboard needs internet; your progress is still saved on your phone.")}</p>`);return}
shell(`<div class="spin" aria-label="${tr("Cargando","Loading")}"></div>`);
let m;try{m=await within(online(),15e3)}catch(e){if(gone())return;shell(`<p class="note">${tr("No se pudo cargar el ranking. Inténtalo más tarde.","Couldn't load the leaderboard. Try again later.")}</p>`);return}
let u=null,rows=[];try{u=await within(m.user(),15e3);rows=await within(m.top(kind),15e3)}catch(e){if(gone())return;shell(e&&e.code==="timeout"?`<p class="note">${tr("No se pudo conectar con el ranking. Revisa tu conexión e inténtalo más tarde; tu progreso sigue guardado en el móvil.","Couldn't reach the leaderboard. Check your connection and try again later; your progress is still saved on your phone.")}</p>`:`<p class="note">${tr("No se pudo cargar el ranking","Couldn't load the leaderboard")} (${esc(e.code||e.message||"error")}).</p>`);return}
if(gone())return;
const G=g();const me=u?u.uid:null;
let mine="";
if(!u)mine=EN?`<div class="qcard join"><p><b>Want to be on the leaderboard?</b> Sign in with Google and pick a nickname. Only your nickname, level and XP are published. Without signing in, the app works just the same.</p><button class="pri" data-r="in">Sign in with Google</button></div>`:`<div class="qcard join"><p><b>¿Quieres salir en el ranking?</b> Entra con Google y elige un apodo. Solo se publica tu apodo, tu nivel y tus XP. Sin entrar, la app funciona igual.</p><button class="pri" data-r="in">Entrar con Google</button></div>`;
else if(!G.alias)mine=aliasForm("");
else mine=`<div class="qcard me"><p>${tr("Juegas como","Playing as")} <b>${esc(G.alias)}</b> · ${tr("Nivel","Level")} ${lvl(G.xp).n} · ${kind==="week"?weekXP()+tr(" XP esta semana"," XP this week"):G.xp+" XP"}</p><div class="nav"><button class="ghost" data-r="alias">${tr("Cambiar apodo","Change nickname")}</button><button class="ghost" data-r="out">${tr("Salir","Sign out")}</button><button class="ghost" data-r="del">${tr("Quitarme del ranking","Remove me from the leaderboard")}</button></div></div>`;
const list=rows.length?`<ol class="board">${rows.map((r,i)=>`<li class="${r.id===me?"you":""}${i<3?" top"+(i+1):""}" style="animation-delay:${Math.min(i,15)*40}ms"><span class="pos">${i<3?["🥇","🥈","🥉"][i]:i+1}</span><span class="who"><b>${esc(r.alias)}</b><small>${tr("Nivel","Level")} ${r.level} · ${esc((LV[Math.min(r.level,LV.length-1)]||LV[0])[1])}</small></span><span class="pts">${kind==="week"?r.weekXp:r.xp}<small>XP</small></span></li>`).join("")}</ol>`:`<p class="note">${kind==="week"?tr("Nadie ha puntuado aún esta semana. ¡Sé el primero!","Nobody has scored yet this week. Be the first!"):tr("El ranking está vacío. ¡Sé el primero!","The leaderboard is empty. Be the first!")}</p>`;
shell(mine+list+`<p class="note">${tr("El ranking semanal empieza de cero cada lunes.","The weekly leaderboard resets every Monday.")}</p>`);
const on=(id,f)=>{const b=app.querySelector(`[data-r=${id}]`);if(b)b.onclick=f};
on("in",async()=>{try{await m.signIn();rankScreen(kind)}catch(e){if(e&&e.code!=="auth/popup-closed-by-user"&&e.code!=="auth/cancelled-popup-request")toast(tr("No se pudo entrar: ","Couldn't sign in: ")+esc(e.code||e.message),"roast")}});
on("out",async()=>{await m.signOut();rankScreen(kind)});
on("del",async()=>{try{await m.deleteMe();G.alias="";saveLocal();toast(tr("Te hemos quitado del ranking.","You've been removed from the leaderboard."),"cool");rankScreen(kind)}catch(e){toast(tr("No se pudo borrar.","Couldn't remove you."),"roast")}});
on("alias",()=>{app.querySelector(".me").outerHTML=aliasForm(G.alias);bindAlias()});
bindAlias();
function bindAlias(){const f=app.querySelector("#aliasf");if(!f)return;f.onsubmit=async ev=>{ev.preventDefault();const v=f.alias.value.trim();
if(!/^[\p{L}\p{N}_ .-]{3,20}$/u.test(v)){toast(tr("El apodo debe tener entre 3 y 20 letras o números.","Your nickname must be 3 to 20 letters or numbers."),"roast");return}
G.alias=v;saveLocal();try{await m.publish(myScore());confetti(80);toast(EN?`You're on the leaderboard, <b>${esc(v)}</b>!`:`¡Ya estás en el ranking, <b>${esc(v)}</b>!`,"gold")}catch(e){toast(tr("No se pudo guardar: ","Couldn't save: ")+esc(e.code||e.message),"roast")}rankScreen(kind)}}}
function aliasForm(v){return EN?`<form class="qcard" id="aliasf"><label for="alias"><b>Pick your nickname</b> (everyone will see it)</label><div class="nav"><input id="alias" name="alias" maxlength="20" minlength="3" required value="${esc(v)}" autocomplete="nickname" placeholder="e.g. RoundaboutKing"><button class="pri">Save</button></div></form>`:`<form class="qcard" id="aliasf"><label for="alias"><b>Elige tu apodo</b> (lo verán todos)</label><div class="nav"><input id="alias" name="alias" maxlength="20" minlength="3" required value="${esc(v)}" autocomplete="nickname" placeholder="p. ej. ReyDeLaRotonda"><button class="pri">Guardar</button></div></form>`}
if(localStorage.getItem("dgtB_online")==="1"&&navigator.onLine)setTimeout(publishNow,3000);
function render(){if(!Z)home();else gauge()}
home();
// sw.js vive en /carnet/: se resuelve desde el manifest para que valga también en /carnet/en/
if("serviceWorker" in navigator)addEventListener("load",()=>navigator.serviceWorker.register("/carnet/sw.js",{scope:"/carnet"}).catch(()=>{}));
window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();window.__bip=e;if(!Z)home()});
window.addEventListener("appinstalled",()=>{window.__bip=null;if(!Z)home()});
})();
