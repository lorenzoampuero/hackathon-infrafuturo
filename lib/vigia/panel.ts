import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Últimos eventos de la bitácora del agente que muestra el panel (sin datos personales: solo tipos y huellas). */
export function panelEvents(work: string, max = 200): unknown[] {
  const file = join(work, ".vigia", "agente.jsonl");
  if (!existsSync(file)) return [];
  const out: unknown[] = [];
  for (const line of readFileSync(file, "utf8").split("\n").slice(-max)) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      if (["guardia", "anomalia", "arreglo"].includes(e?.fuente)) out.push(e);
    } catch { /* línea a medio escribir */ }
  }
  return out;
}

export const PANEL_HTML = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vigía · Panel</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@600;700;800&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<style>
:root{--bg:#f3f5f7;--ink:#0d0f10;--mute:#5a636a;--line:#dde2e6;--card:#fff;--red:#e8251a;--green:#1a9b55;--panel:#0d0f10}
*{box-sizing:border-box;margin:0}
body{font:16px/1.5 Inter,system-ui,sans-serif;background:var(--bg);color:var(--ink);min-height:100vh}
h1,h2,h3,.big{font-family:"Inter Tight",Inter,sans-serif;letter-spacing:-.02em}
header{background:var(--panel);color:#eef1f3;padding:18px 32px;display:flex;align-items:center;gap:14px}
header h1{font-size:22px;font-weight:700}
header .sub{color:#a9b2b9;font-size:15px}
.live{margin-left:auto;display:flex;align-items:center;gap:8px;font-weight:600;font-size:14px;color:#cfd6db}
.live i{width:10px;height:10px;border-radius:50%;background:var(--green);box-shadow:0 0 0 0 rgba(26,155,85,.6);animation:pulse 1.6s infinite}
.live.off i{background:#888;animation:none}
@keyframes pulse{70%{box-shadow:0 0 0 10px rgba(26,155,85,0)}100%{box-shadow:0 0 0 0 rgba(26,155,85,0)}}
button.clear{background:transparent;border:1px solid #3a4248;color:#cfd6db;border-radius:8px;padding:6px 12px;font:500 13px Inter,sans-serif;cursor:pointer}
main{max-width:1100px;margin:0 auto;padding:28px 32px 60px}
.kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.kpi{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:22px 24px}
.kpi .big{font-size:48px;font-weight:800;line-height:1.05}
.kpi .big.r{color:var(--red)}
.kpi p{color:var(--mute);margin-top:6px;font-size:15px}
h2{font-size:22px;margin:34px 0 14px}
.feed{display:grid;gap:14px}
.ev{background:var(--card);border:1px solid var(--line);border-left:6px solid var(--red);border-radius:14px;padding:20px 24px;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 24px;align-items:start}
.ev.fix{border-left-color:var(--green)}
.ev.nuevo{animation:in .7s ease-out}
@keyframes in{from{opacity:0;transform:translateY(-12px);background:#fff4f3}to{opacity:1;transform:none;background:var(--card)}}
.ev h3{font-size:21px;font-weight:700;line-height:1.25}
.ev .what{color:var(--mute);margin-top:4px}
.tags{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.tag{font-size:13px;font-weight:600;padding:4px 10px;border-radius:999px;background:#eef1f3;color:#2b3237}
.tag.r{background:#fde8e6;color:#b81a10}
.tag.g{background:#e3f5eb;color:#126b3b}
.think{margin-top:12px;font-size:14.5px;color:#2b3237;background:#f6f7f9;border-radius:10px;padding:10px 14px}
.think b{font-weight:600}
.side{text-align:right;display:grid;gap:10px;justify-items:end}
.time{font:600 15px "Inter Tight",sans-serif;color:var(--mute)}
a.btn{display:inline-block;background:var(--ink);color:#fff;text-decoration:none;font-weight:600;font-size:15px;padding:10px 16px;border-radius:10px;white-space:nowrap}
a.btn.g{background:var(--green)}
.wait{font-size:14px;color:var(--mute);white-space:nowrap}
.empty{background:var(--card);border:1px dashed var(--line);border-radius:14px;padding:40px;text-align:center;color:var(--mute);font-size:17px}
.empty b{display:block;font:700 22px "Inter Tight",sans-serif;color:var(--ink);margin-bottom:6px}
footer{color:var(--mute);font-size:13px;margin-top:26px}
@media(max-width:760px){.kpis{grid-template-columns:1fr}.ev{grid-template-columns:1fr}.side{text-align:left;justify-items:start}}
</style>
</head>
<body>
<header>
  <svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z" fill="#e8251a"/><path d="m8.5 12 2.5 2.5 4.5-5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
  <div><h1>Vigía · Panel de cumplimiento</h1><div class="sub">Lo que tu IA intentó hacer con datos personales, y lo que Vigía hizo</div></div>
  <div class="live" id="live"><i></i><span>En vivo</span></div>
  <button class="clear" id="clear" title="Oculta los eventos anteriores en esta pantalla (no borra nada)">Empezar de cero</button>
</header>
<main>
  <div class="kpis">
    <div class="kpi"><div class="big" id="k1">0</div><p>Datos personales frenados<br>antes de salir de la empresa</p></div>
    <div class="kpi"><div class="big r" id="k2">$0</div><p>En multas que se evitaron<br>(máximo que fija la ley)</p></div>
    <div class="kpi"><div class="big" id="k3">0</div><p>Avisos y arreglos enviados<br>al equipo, automáticamente</p></div>
  </div>
  <h2>Qué pasó, en vivo</h2>
  <div class="feed" id="feed"></div>
  <footer>Vigía nunca guarda el dato: solo registra qué tipo de dato era y qué hizo. Multa máxima por infracción gravísima: Ley 21.719 de Chile, 20.000 UTM ≈ $1.456 millones.</footer>
</main>
<script>
const DATO={rut_cl:["un RUT","Ley 21.719 · Chile","hasta $1.456 millones",1456040000],cpf_br:["un CPF","LGPD · Brasil","hasta R$ 50 millones",0],card:["una tarjeta de crédito","Datos financieros","",0],dni_es:["un DNI","RGPD · España","hasta 20 millones de euros",0],nie_es:["un NIE","RGPD · España","hasta 20 millones de euros",0],ssn_us:["un SSN","EE. UU.","",0]};
const HERR=h=>!h?"una herramienta":/^Bash|PowerShell|shell/i.test(h)?"un comando":/^Web/i.test(h)?"una página web":/^mcp__/i.test(h)?"una conexión MCP":/^(Task|Agent)/i.test(h)?"un subagente":h;
const fmt=n=>n>=1e6?"$"+Math.round(n/1e6).toLocaleString("es-CL")+" M":"$"+Math.round(n).toLocaleString("es-CL");
const hora=ts=>new Date(ts).toLocaleTimeString("es-CL",{hour:"2-digit",minute:"2-digit",second:"2-digit"});
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const kinds=e=>{const d=e.datos?.tiposDeDato;if(Array.isArray(d)&&d.length)return d;return Object.keys(DATO).filter(k=>(e.resumen||"").includes(k))};
const num=u=>(u||"").match(/\\/(\\d+)$/)?.[1];
let desde=Number(localStorage.getItem("vigia-desde")||0),visto=new Set(),primera=true;
document.getElementById("clear").onclick=()=>{desde=Date.now();localStorage.setItem("vigia-desde",desde);visto=new Set();primera=true;load()};
function card(e,nuevo){
  const ks=kinds(e),d=DATO[ks[0]]||["un dato personal","",""],t=e.triage||{},r=e.resultado||{};
  let cls="ev",tit,what,tags=[],side="";
  if(e.fuente==="arreglo"){
    cls+=" fix";tit="Vigía propuso el arreglo al código";what="Corrigió el código que exponía datos personales y lo verificó. Una persona solo tiene que aprobarlo.";
    tags.push('<span class="tag g">Arreglo verificado</span>');
    if(e.pr)side='<a class="btn g" target="_blank" href="'+esc(e.pr)+'">Ver arreglo #'+num(e.pr)+'</a>';
  }else{
    const envio=(e.datos?.accion||e.resumen||"").includes("deny_tool")||/intentó enviar/.test(e.resumen||"");
    if(e.fuente==="anomalia"){tit="Actividad inusual: varios intentos seguidos";what="La IA intentó sacar datos personales varias veces en pocos minutos. Vigía los frenó todos.";}
    else if(envio){tit="Se frenó el envío de "+d[0]+" fuera de la empresa";what="La IA intentó mandarlo con "+HERR(e.datos?.herramienta||(e.resumen.match(/con (\\S+?);/)||[])[1])+". Vigía lo bloqueó: no salió nada.";}
    else{tit="Se frenó un mensaje con "+d[0];what="La IA nunca lo vio. Vigía tapó el dato para que la persona siga trabajando.";}
    tags.push('<span class="tag r">Bloqueado</span>');
    if(d[1])tags.push('<span class="tag">'+esc(d[1])+'</span>');
    if(d[2])tags.push('<span class="tag">Multa posible: '+esc(d[2])+'</span>');
    if(t.prioridad)tags.push('<span class="tag">Prioridad '+esc(t.prioridad)+'</span>');
    side=r.issue?'<a class="btn" target="_blank" href="'+esc(r.issue)+'">Ver aviso #'+num(r.issue)+' en GitHub</a>':'<span class="wait">'+(t.accion==="avisar"?"Avisado al equipo":"Registrado")+'</span>';
  }
  const think=t.resumen?'<div class="think"><b>El agente de Vigía analizó</b> ('+esc(t.motor==="reglas"?"reglas":t.motor==="mistral"?"Mistral":t.motor)+'): '+esc(t.resumen)+'</div>':"";
  return '<div class="'+cls+(nuevo?" nuevo":"")+'"><div><h3>'+esc(tit)+'</h3><div class="what">'+esc(what)+'</div><div class="tags">'+tags.join("")+'</div>'+think+'</div><div class="side"><div class="time">'+hora(e.ts)+'</div>'+side+'</div></div>';
}
async function load(){
  const live=document.getElementById("live");
  try{
    const evs=(await (await fetch("/panel/datos",{cache:"no-store"})).json()).filter(e=>Date.parse(e.ts)>=desde);
    live.classList.remove("off");live.querySelector("span").textContent="En vivo";
    const frenos=evs.filter(e=>e.fuente!=="arreglo");
    document.getElementById("k1").textContent=frenos.length;
    document.getElementById("k2").textContent=fmt(frenos.reduce((s,e)=>s+(DATO[kinds(e)[0]]?.[3]||0),0));
    const links=new Set(evs.map(e=>e.resultado?.issue||e.pr).filter(Boolean));
    document.getElementById("k3").textContent=links.size+frenos.filter(e=>e.resultado?.accion==="avisar").length;
    const feed=document.getElementById("feed");
    if(!evs.length){feed.innerHTML='<div class="empty"><b>Todo tranquilo</b>Cuando la IA intente usar un dato personal, aparecerá aquí al instante.</div>';feed.dataset.h="";primera=false;return}
    const html=evs.slice().reverse().map(e=>{const k=e.ts+e.fuente+(e.resultado?.issue||e.pr||"");const n=!primera&&!visto.has(k);visto.add(k);return card(e,n)}).join("");
    if(feed.dataset.h!==html){feed.innerHTML=html;feed.dataset.h=html.replace(/ nuevo"/g,'"')}
    primera=false;
  }catch{live.classList.add("off");live.querySelector("span").textContent="Sin conexión con el agente"}
}
load();setInterval(load,1500);
</script>
</body>
</html>`;
