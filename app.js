/* =========================================================
   VinculoKronos · app.js
   Toda la lógica: acceso por código, contador de días, secciones,
   galería con dedicatorias temáticas, lightbox, compresión Base64,
   video de fondo, blip de audio y panel admin.
   ========================================================= */
import {
  initBackend, backend,
  dbGetAll, dbGet, dbPut, dbDelete,
  loadConfig, saveConfig, estimateBytes, CONFIG_KEY
} from "./firebase.js";

/* =========================================================
   1) CONFIGURACIÓN EDITABLE
   ========================================================= */

/** ▼▼ URL del VIDEO DE FONDO (.mp4 / .webm). Déjala vacía ("") para usar el
 *  canvas estelar. Si la URL falla al cargar, vuelve solo al canvas.
 *  Ej.: "https://tu-cdn.com/fondo.mp4"  ó  "./media/fondo.webm"            */
export const BG_VIDEO_URL = "";

/** Opacidad del video (0–1). Más bajo = más legible la interfaz. */
export const BG_VIDEO_OPACITY = 0.6;

/** Temática de dedicatoria por defecto: "gift" | "messenger" | "typewriter".
 *  Se puede cambiar desde el panel admin y por foto. */
export const DEFAULT_THEME = "typewriter";

/* Acceso admin: SHA-256 de usuario y clave (ya no hay texto plano en el código).
   Para generar otros hashes, en la consola del navegador:
   crypto.subtle.digest("SHA-256", new TextEncoder().encode("TEXTO"))
     .then(b => console.log([...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("")))
   Nota: es una barrera de interfaz en el cliente; la seguridad real de los
   datos la dan las reglas de Firestore (ver firebase.js). */
const ADMIN_USER_HASH = "03d34ae66a17595c8a60cb80b53827b487f42a55aee14add3baebfef61faa10b";
const ADMIN_PASS_HASH = "dc878b5837e0a05157f344b72fc5729fb50d75eb55ac5bf5c77d872e376eee1b";

const MAX_IMG_DIM = 1600;
const IMG_QUALITY = 0.8;

const THEMES = {
  gift:       { label: "REGALO", icon: "❁" },
  messenger:  { label: "CHAT",   icon: "✉" },
  typewriter: { label: "CARTA",  icon: "✎" }
};

/* Imagen referente por defecto (SVG holográfico embebido) */
const DEFAULT_LANDING_IMG = "data:image/svg+xml;utf8," + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600" viewBox="0 0 1200 600">
  <defs>
    <radialGradient id="bg" cx="50%" cy="48%" r="70%">
      <stop offset="0%" stop-color="#5a1838"/>
      <stop offset="55%" stop-color="#2a0e1e"/>
      <stop offset="100%" stop-color="#12060d"/>
    </radialGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f6dfae"/>
      <stop offset="100%" stop-color="#c99a52"/>
    </linearGradient>
    <linearGradient id="rose" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f6b8c3"/>
      <stop offset="100%" stop-color="#d9567a"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="600" fill="url(#bg)"/>
  <g fill="#f2a7b4">
    <circle cx="140" cy="110" r="2" opacity=".6"/><circle cx="300" cy="480" r="1.6" opacity=".5"/>
    <circle cx="980" cy="90" r="2.2" opacity=".6"/><circle cx="1080" cy="400" r="1.8" opacity=".5"/>
    <circle cx="220" cy="300" r="1.4" opacity=".4"/><circle cx="900" cy="520" r="2" opacity=".5"/>
    <circle cx="420" cy="70" r="1.6" opacity=".5"/><circle cx="760" cy="60" r="1.4" opacity=".4"/>
  </g>
  <g fill="url(#rose)" opacity=".5">
    <path transform="translate(170,180) scale(.9)" d="M0 10 C0 0 -14 0 -14 10 C-14 20 0 26 0 34 C0 26 14 20 14 10 C14 0 0 0 0 10Z"/>
    <path transform="translate(1020,220) scale(1.2)" d="M0 10 C0 0 -14 0 -14 10 C-14 20 0 26 0 34 C0 26 14 20 14 10 C14 0 0 0 0 10Z"/>
    <path transform="translate(340,420) scale(.7)" d="M0 10 C0 0 -14 0 -14 10 C-14 20 0 26 0 34 C0 26 14 20 14 10 C14 0 0 0 0 10Z"/>
    <path transform="translate(880,440) scale(.8)" d="M0 10 C0 0 -14 0 -14 10 C-14 20 0 26 0 34 C0 26 14 20 14 10 C14 0 0 0 0 10Z"/>
  </g>
  <g fill="none" stroke="url(#gold)" stroke-width="5">
    <circle cx="545" cy="270" r="92"/>
    <circle cx="655" cy="270" r="92"/>
  </g>
  <path transform="translate(600,218) scale(2.6)" fill="url(#rose)" d="M0 10 C0 0 -14 0 -14 10 C-14 20 0 26 0 34 C0 26 14 20 14 10 C14 0 0 0 0 10Z"/>
  <text x="600" y="446" text-anchor="middle" fill="#fff4ee" font-family="Georgia, serif" font-style="italic" font-size="52">Nuestra historia</text>
  <text x="600" y="492" text-anchor="middle" fill="#ecc98f" font-family="Georgia, serif" font-size="17" letter-spacing="9">PARA SIEMPRE</text>
</svg>
`);

/* =========================================================
   2) UTILIDADES
   ========================================================= */
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const isDataUri = s => typeof s === "string" && s.startsWith("data:");
const reducedMQ = window.matchMedia("(prefers-reduced-motion: reduce)");
const reduced = () => reducedMQ.matches;

function escapeHtml(s){return String(s).replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[m]));}
function escapeAttr(s){return escapeHtml(s);}

async function sha256(str){
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,"0")).join("");
}

function formatDate(d){
  if(!d) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if(m){
    const dt = new Date(+m[1], +m[2]-1, +m[3]);
    return dt.toLocaleDateString("es", { day:"numeric", month:"long", year:"numeric" });
  }
  return String(d);
}
const fmtBytes = b => b >= 1048576 ? (b/1048576).toFixed(2) + " MB" : Math.round(b/1024) + " KB";

function setMsg(el, text, kind = "info"){
  el.textContent = text;
  el.className = "msg " + kind;
}

/* ---------- Blip de audio ---------- */
let audioCtx = null;
function blip(freq = 660){
  try{
    if(!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if(audioCtx.state === "suspended") audioCtx.resume();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = "sine"; o.frequency.value = freq;
    g.gain.value = 0.0001;
    o.connect(g).connect(audioCtx.destination);
    const now = audioCtx.currentTime;
    g.gain.exponentialRampToValueAtTime(0.05, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    o.start(now); o.stop(now + 0.13);
  }catch{}
}

/* =========================================================
   3) PRESTACIONES: pausa por visibilidad / movimiento reducido
   ========================================================= */
function syncVisibility(){
  document.documentElement.classList.toggle("is-paused", document.hidden);
  Stars.sync();
  BgVideo.sync();
}
document.addEventListener("visibilitychange", syncVisibility);
if(reducedMQ.addEventListener) reducedMQ.addEventListener("change", ()=>{ Stars.sync(); BgVideo.sync(); });

/* =========================================================
   4) FONDO ESTELAR (canvas)
   - Nebulosa en CSS (no se redibuja)
   - Estrellas agrupadas en 6 niveles de alpha → 6 fills por frame
   - 30 fps, DPR ≤ 2, `mousemove` solo guarda un número (sin leer layout)
   ========================================================= */
const Stars = (() => {
  const canvas = $("stars");
  const ctx = canvas.getContext("2d");
  const TAU = Math.PI * 2, FRAME = 1000 / 30;
  const COLORS = ["255,190,205", "240,205,150"];       // rosa · champán
  let cw = 0, ch = 0, dots = [], hearts = [], raf = 0, last = 0, t = 0;
  let tx = 0, ty = 0, cx = 0, cy = 0, running = false, resizeTimer = 0;

  function build(){
    const n = clamp(Math.floor(cw * ch / 16000), 24, 110);
    dots = Array.from({ length: n }, (_, i) => ({
      x: Math.random() * cw, y: Math.random() * ch,
      z: Math.random() * 0.8 + 0.2, r: Math.random() * 1.5 + 0.4,
      tw: Math.random() * TAU, vy: 3 + Math.random() * 7, c: i % 2
    }));
    const h = clamp(Math.floor(cw / 85), 6, 16);
    hearts = Array.from({ length: h }, () => ({
      x: Math.random() * cw, y: Math.random() * ch,
      s: 7 + Math.random() * 13, vy: 7 + Math.random() * 12,
      ph: Math.random() * TAU, z: Math.random() * 0.6 + 0.4
    }));
  }
  function resize(){
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cw = window.innerWidth; ch = window.innerHeight;
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    build(); draw();
  }
  function heartPath(x, y, s){
    ctx.moveTo(x, y + s * 0.3);
    ctx.bezierCurveTo(x, y, x - s * 0.5, y, x - s * 0.5, y + s * 0.3);
    ctx.bezierCurveTo(x - s * 0.5, y + s * 0.6, x, y + s * 0.8, x, y + s);
    ctx.bezierCurveTo(x, y + s * 0.8, x + s * 0.5, y + s * 0.6, x + s * 0.5, y + s * 0.3);
    ctx.bezierCurveTo(x + s * 0.5, y, x, y, x, y + s * 0.3);
  }
  function draw(){
    ctx.clearRect(0, 0, cw, ch);
    const ox = cx * 14, oy = cy * 14;

    // destellos (2 fills por frame: uno rosa y otro champán)
    for(let c = 0; c < 2; c++){
      ctx.fillStyle = `rgba(${COLORS[c]},0.5)`;
      ctx.beginPath();
      for(const s of dots){
        if(s.c !== c) continue;
        const px = s.x + ox * s.z, py = s.y + oy * s.z, r = s.r * s.z * (0.7 + 0.3 * Math.sin(t * 2 + s.tw));
        ctx.moveTo(px + r, py);
        ctx.arc(px, py, r, 0, TAU);
      }
      ctx.fill();
    }

    // corazones: lejanos y cercanos (2 fills)
    for(let k = 0; k < 2; k++){
      ctx.fillStyle = k ? "rgba(242,167,180,0.26)" : "rgba(242,167,180,0.12)";
      ctx.beginPath();
      for(const h of hearts){
        if((h.z > 0.7) !== !!k) continue;
        const px = h.x + Math.sin(t * 0.6 + h.ph) * 14 + ox * h.z;
        heartPath(px, h.y + oy * h.z, h.s * h.z);
      }
      ctx.fill();
    }
  }
  function step(dt){
    for(const s of dots){
      s.y -= s.vy * s.z * dt;
      if(s.y < -10){ s.y = ch + 10; s.x = Math.random() * cw; }
    }
    for(const h of hearts){
      h.y -= h.vy * h.z * dt;
      if(h.y < -30){ h.y = ch + 30; h.x = Math.random() * cw; }
    }
  }
  function loop(now){
    if(!running) return;
    raf = requestAnimationFrame(loop);
    if(now - last < FRAME) return;
    const dt = Math.min(now - last, 100);
    last = now;
    t += dt / 1000;
    step(dt / 1000);
    cx += (tx - cx) * 0.06;
    cy += (ty - cy) * 0.06;
    draw();
  }
  function start(){ if(running) return; running = true; last = performance.now(); raf = requestAnimationFrame(loop); }
  function stop(){ running = false; cancelAnimationFrame(raf); }
  function sync(){
    if(document.hidden || reduced()){ stop(); if(reduced()) draw(); }
    else start();
  }
  function init(){
    resize();
    window.addEventListener("resize", ()=>{ clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 120); });
    window.addEventListener("mousemove", e=>{
      tx = (e.clientX / cw - 0.5) * 2;
      ty = (e.clientY / ch - 0.5) * 2;
    }, { passive: true });
    sync();
  }
  return { init, sync };
})();

/* =========================================================
   5) VIDEO DE FONDO (con fallback al canvas)
   ========================================================= */
const BgVideo = (() => {
  const layer = $("bgLayer"), video = $("bgVideo");
  let active = false;

  function fail(reason){
    if(!active && !video.getAttribute("src")) return;
    console.warn("[VinculoKronos] Video de fondo no disponible, se usa el canvas estelar.", reason || "");
    active = false;
    layer.classList.remove("on");
    document.body.classList.remove("has-video");
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
  function init(){
    const url = (BG_VIDEO_URL || "").trim();
    if(!url) return;                                   // sin video → solo canvas
    layer.style.setProperty("--bg-video-opacity", String(BG_VIDEO_OPACITY));
    video.muted = true; video.defaultMuted = true; video.loop = true; video.playsInline = true;
    video.addEventListener("error", ()=>fail("error de carga"));
    video.addEventListener("canplay", ()=>{
      if(!video.getAttribute("src")) return;
      active = true;
      layer.classList.add("on");
      document.body.classList.add("has-video");
      sync();
    }, { once: true });
    video.src = url;
    video.load();
  }
  function sync(){
    if(!video.getAttribute("src")) return;
    if(document.hidden || reduced()) video.pause();
    else if(active){ const p = video.play(); if(p && p.catch) p.catch(()=>{}); }
  }
  return { init, sync };
})();

/* =========================================================
   6) HUD: bordes que se trazan + hover magnético
   ========================================================= */
const HUD_LINES = '<span class="hud-lines" aria-hidden="true"><i class="ln t"></i><i class="ln r"></i><i class="ln b"></i><i class="ln l"></i></span>';
function decorate(root = document){
  root.querySelectorAll("[data-trace]:not([data-traced])").forEach(el=>{
    el.dataset.traced = "1";
    el.insertAdjacentHTML("beforeend", HUD_LINES);
  });
}

/* Magnético: mide el rect UNA vez al entrar; en pointermove solo hace
   aritmética y escribe 2 variables CSS dentro de un rAF (sin reflow). */
const Magnetic = (() => {
  const SEL = ".btn, .opt, .corner-btn, .chip, [data-magnetic]";
  const STRENGTH = 0.28, MAX = 10;
  let active = null, rect = null, px = 0, py = 0, raf = 0;

  function apply(){
    raf = 0;
    if(!active) return;
    if(!rect) rect = active.getBoundingClientRect();
    const dx = clamp((px - (rect.left + rect.width / 2)) * STRENGTH, -MAX, MAX);
    const dy = clamp((py - (rect.top + rect.height / 2)) * STRENGTH, -MAX, MAX);
    active.style.setProperty("--mx", dx.toFixed(1) + "px");
    active.style.setProperty("--my", dy.toFixed(1) + "px");
  }
  function release(){
    if(active){
      active.style.removeProperty("--mx");
      active.style.removeProperty("--my");
    }
    active = null; rect = null;
  }
  function init(){
    if(!window.matchMedia("(hover:hover) and (pointer:fine)").matches) return;
    document.addEventListener("pointerover", e=>{
      if(e.pointerType !== "mouse" || reduced()) return;
      const el = e.target.closest && e.target.closest(SEL);
      if(el === active) return;
      release();
      if(el && !el.disabled){ active = el; rect = el.getBoundingClientRect(); }
    }, { passive: true });
    document.addEventListener("pointermove", e=>{
      if(!active || e.pointerType !== "mouse") return;
      px = e.clientX; py = e.clientY;
      if(!raf) raf = requestAnimationFrame(apply);
    }, { passive: true });
    document.addEventListener("pointerout", e=>{
      if(active && !active.contains(e.relatedTarget)) release();
    }, { passive: true });
    document.addEventListener("scroll", ()=>{ rect = null; }, { passive: true, capture: true });
  }
  return { init };
})();

/* =========================================================
   7) DATOS: seed, config, imágenes
   ========================================================= */
let appCfg = { landingImg: "", defaultTheme: "" };

async function seedIfEmpty(){
  const existing = await dbGetAll();
  if(existing.length > 0) return;
  await dbPut({
    code:"LX-7F3A", a:"Ana", b:"Luis", since:"2019-06-14",
    story:"Nos conocimos en una cafetería del centro. Desde entonces no nos hemos soltado la mano.",
    photos:[],
    dedications:[
      { from:"Ana",  text:"Gracias por cada día juntos.", date:"2024-06-14" },
      { from:"Luis", text:"Eres mi persona favorita.",    date:"2024-06-15" }
    ],
    tune:{ title:"Nuestra canción", url:"https://www.youtube.com/" }
  });
}

async function applyLandingImage(){
  const src = appCfg.landingImg || DEFAULT_LANDING_IMG;
  $("landingRefImg").src = src;
  const prev = $("adminLandingPreview");
  if(prev) prev.src = src;
}

/* ---------- Compresión en cliente: canvas → Base64 (JPEG) ---------- */
async function loadDrawable(file){
  if("createImageBitmap" in window){
    try{
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { el: bmp, w: bmp.width, h: bmp.height, close: ()=>bmp.close() };
    }catch{ /* cae al método clásico */ }
  }
  return new Promise((resolve, reject)=>{
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload  = ()=>resolve({ el: img, w: img.naturalWidth, h: img.naturalHeight, close: ()=>URL.revokeObjectURL(url) });
    img.onerror = ()=>{ URL.revokeObjectURL(url); reject(new Error("No se pudo cargar la imagen")); };
    img.src = url;
  });
}
function encodeJpeg(src, maxDim, quality){
  let w = src.w, h = src.h;
  if(w > maxDim || h > maxDim){
    if(w >= h){ h = Math.round(h * maxDim / w); w = maxDim; }
    else      { w = Math.round(w * maxDim / h); h = maxDim; }
  }
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  g.fillStyle = "#1a0a14";                 // fondo para PNG con transparencia
  g.fillRect(0, 0, w, h);
  g.imageSmoothingQuality = "high";
  g.drawImage(src.el, 0, 0, w, h);
  return c.toDataURL("image/jpeg", quality);
}
const COMPRESS_STEPS = [[1600,.8],[1600,.7],[1400,.62],[1200,.55],[1000,.5],[800,.45],[640,.4]];

/** Comprime y, si no cabe en `maxBytes`, reintenta más agresivo (menos px y calidad). */
async function compressToBudget(file, maxBytes, { maxDim = MAX_IMG_DIM, quality = IMG_QUALITY } = {}){
  const src = await loadDrawable(file);
  try{
    const steps = [[maxDim, quality], ...COMPRESS_STEPS.filter(([d, q]) => d <= maxDim && q < quality)];
    let best = null, n = 0;
    for(const [dim, q] of steps){
      n++;
      const dataUrl = encodeJpeg(src, dim, q);
      best = { dataUrl, bytes: dataUrl.length, attempts: n, over: dataUrl.length > maxBytes };
      if(!best.over) break;
    }
    return best;
  }finally{ src.close(); }
}

/* =========================================================
   8) ESTADO Y VISTAS
   ========================================================= */
let currentCouple     = null;
let currentCoupleData = null;
let currentGallery    = [];
let editingPhotos     = [];
let unlocked          = false;

const views = {
  menu:             $("view-menu"),
  "couple-menu":    $("view-couple-menu"),
  "couple-section": $("view-couple-section"),
  admin:            $("view-admin")
};
const wipeEl = $("wipe");
Object.values(views).forEach(v=>{
  v.addEventListener("animationend", e=>{ if(e.target === v && e.animationName === "viewGlitch") v.classList.remove("glitch-in"); });
});
wipeEl.addEventListener("animationend", ()=>wipeEl.classList.remove("go"));

function show(viewId){
  const next = views[viewId];
  if(!next || next.classList.contains("active")) return;
  Object.values(views).forEach(v=>v.classList.remove("active"));
  next.classList.add("active");
  next.scrollTop = 0;
  if(!reduced()){
    next.classList.remove("glitch-in");
    wipeEl.classList.remove("go");
    requestAnimationFrame(()=>{
      next.classList.add("glitch-in");
      requestAnimationFrame(()=>wipeEl.classList.add("go"));
    });
  }
}

/* =========================================================
   9) TEMÁTICAS DE DEDICATORIA
   Cada tema devuelve { finish(), stop() }:
     finish → salta al estado final · stop → cancela timers/rAF
   ========================================================= */
function createRunner(){
  const timers = new Set();
  let raf = 0, dead = false;
  return {
    get dead(){ return dead; },
    timeout(fn, ms){
      const id = setTimeout(()=>{ timers.delete(id); if(!dead) fn(); }, ms);
      timers.add(id);
    },
    raf(fn){ cancelAnimationFrame(raf); raf = requestAnimationFrame(fn); },
    cancel(){ dead = true; timers.forEach(clearTimeout); timers.clear(); cancelAnimationFrame(raf); }
  };
}

/* --- typewriter: carácter por carácter con rAF --- */
function themeTypewriter(host, { text }){
  const R = createRunner();
  host.innerHTML = `<p class="tw"><span class="tw-done"></span><span class="tw-caret"></span><span class="tw-rest"></span></p>`;
  const p = host.firstElementChild;
  const doneN = document.createTextNode("");
  const restN = document.createTextNode(text);
  p.querySelector(".tw-done").appendChild(doneN);
  p.querySelector(".tw-rest").appendChild(restN);

  const offs = [0], times = [0];
  let acc = 0, idx = 0;
  for(const ch of text){                       // por code point (emoji seguros)
    idx += ch.length; offs.push(idx);
    acc += 32 + (/[.!?…]/.test(ch) ? 220 : /[,;:]/.test(ch) ? 110 : ch === "\n" ? 140 : 0);
    times.push(acc);
  }
  if(acc > 9000){ const k = 9000 / acc; for(let i = 0; i < times.length; i++) times[i] *= k; }
  const N = offs.length - 1;
  let shown = 0, elapsed = 0, last = 0, finished = false;

  function render(n){
    shown = n;
    doneN.data = text.slice(0, offs[n]);
    restN.data = text.slice(offs[n]);
  }
  function end(){ if(finished) return; finished = true; render(N); p.classList.add("done"); }
  function tick(now){
    if(R.dead) return;
    if(!last) last = now;
    elapsed += Math.min(now - last, 100);        // no “salta” al volver de otra pestaña
    last = now;
    let n = shown;
    while(n < N && times[n + 1] <= elapsed) n++;
    if(n !== shown) render(n);
    if(shown >= N){ end(); return; }
    R.raf(tick);
  }
  if(reduced() || N === 0) end(); else R.raf(tick);
  return { finish(){ R.cancel(); end(); }, stop(){ R.cancel(); } };
}

/* --- messenger: «escribiendo…» y luego la burbuja --- */
function splitMessage(text){
  let parts = text.split(/\n+/).map(s=>s.trim()).filter(Boolean);
  if(!parts.length) parts = [text];
  if(parts.length > 6) parts = [...parts.slice(0, 5), parts.slice(5).join("\n")];
  return parts;
}
function themeMessenger(host, { text, from, date }){
  const R = createRunner();
  const parts = splitMessage(text);
  const initial = (from || "♥").trim().charAt(0).toUpperCase() || "♥";
  host.innerHTML =
    `<div class="msgr">
       <div class="msgr-head"><span class="msgr-avatar">${escapeHtml(initial)}</span><span>${escapeHtml(from || "")}</span></div>
       ${parts.map(t=>`<div class="msgr-item"><div class="msgr-typing" aria-hidden="true"><i></i><i></i><i></i></div><div class="msgr-bubble">${escapeHtml(t)}</div></div>`).join("")}
       <div class="msgr-meta">♥ Entregado con amor${date ? " · " + escapeHtml(date) : ""}</div>
     </div>`;
  const root = host.firstElementChild;
  const items = [...root.querySelectorAll(".msgr-item")];
  let k = 0;

  function showAll(){
    items.forEach(it=>{ it.classList.remove("typing"); it.classList.add("shown"); });
    root.classList.add("done");
  }
  function next(){
    if(k >= items.length){ root.classList.add("done"); return; }
    const it = items[k], len = parts[k].length;
    it.classList.add("typing");
    R.timeout(()=>{
      it.classList.remove("typing");
      it.classList.add("shown");
      blip(520 + k * 70);
      k++;
      R.timeout(next, 280);
    }, clamp(500 + len * 18, 800, 1900));
  }
  if(reduced()) showAll(); else R.timeout(next, 350);
  return { finish(){ R.cancel(); showAll(); }, stop(){ R.cancel(); } };
}

/* --- gift: caja holográfica que se abre --- */
function themeGift(host, { text, from }){
  const R = createRunner();
  const sparks = Array.from({ length: 8 }, (_, i)=>{
    const a = (i / 8) * Math.PI * 2, d = 70 + (i % 3) * 18;
    return `<i style="--dx:${Math.round(Math.cos(a) * d)}px;--dy:${Math.round(Math.sin(a) * d - 20)}px"></i>`;
  }).join("");
  host.innerHTML =
    `<div class="gift" data-state="sealed">
       <div class="gift-stage">
         <button type="button" class="gift-box" aria-label="Abrir regalo">
           <span class="gift-rays"></span>
           <span class="gift-spark">${sparks}</span>
           <span class="gift-body"><i></i></span>
           <span class="gift-lid"><i></i><b></b></span>
         </button>
         <div class="gift-hint">Toca para abrir tu regalo</div>
       </div>
       <div class="gift-msg">
         ${from ? `<div class="gift-from">♥ De ${escapeHtml(from)}</div>` : ""}
         <p class="gift-text">${escapeHtml(text)}</p>
       </div>
     </div>`;
  const root = host.firstElementChild;
  const box = root.querySelector(".gift-box");
  let state = "sealed";

  function setState(s){ state = s; root.dataset.state = s; }
  function open(){
    if(state !== "sealed") return;
    if(reduced()){ setState("open"); return; }
    setState("opening");
    blip(990);
    R.timeout(()=>{ setState("open"); blip(1320); }, 900);
  }
  box.addEventListener("click", open);
  return { finish(){ R.cancel(); setState("open"); }, stop(){ R.cancel(); } };
}

const THEME_IMPL = { typewriter: themeTypewriter, messenger: themeMessenger, gift: themeGift };

function resolveTheme(photo){
  if(photo && THEME_IMPL[photo.theme]) return photo.theme;
  if(THEME_IMPL[appCfg.defaultTheme]) return appCfg.defaultTheme;
  return THEME_IMPL[DEFAULT_THEME] ? DEFAULT_THEME : "typewriter";
}
function mountDedication(host, opts){
  if(host._fx){ host._fx.stop(); host._fx = null; }
  const theme = THEME_IMPL[opts.theme] ? opts.theme : "typewriter";
  host.dataset.theme = theme;
  host._fx = THEME_IMPL[theme](host, { ...opts, theme });
  return host._fx;
}
function unmountDedication(host){
  if(host._fx){ host._fx.stop(); host._fx = null; }
  host.textContent = "";
}

/* =========================================================
   10) ACCESO POR CÓDIGO
   ========================================================= */
$("enterForm").addEventListener("submit", async e=>{
  e.preventDefault();
  const code = $("enterCode").value.trim().toUpperCase();
  const msg  = $("enterMsg");
  if(!code){ setMsg(msg, "Escribe tu código de vínculo ♥", "error"); return; }
  if(code === CONFIG_KEY){ setMsg(msg, "Ese código no es válido", "error"); return; }

  try{
    const c = await dbGet(code);
    if(!c){ setMsg(msg, "No encontramos ese vínculo, revisa el código ♥", "error"); blip(220); return; }
    currentCoupleData = c;
    setMsg(msg, "Bienvenidos ♥", "ok");
    renderCoupleMenu(c);
    setTimeout(()=>{
      show("couple-menu");
      $("enterCode").value = "";
      setMsg(msg, "", "info");
    }, 350);
    blip(880);
  }catch(err){
    setMsg(msg, "Algo salió mal, inténtalo de nuevo", "error");
    console.error(err);
  }
});

/* ---------- Menú interno + contador de días ---------- */
let counterRaf = 0;
function renderCoupleMenu(c){
  $("cmNames").textContent = `${c.a} & ${c.b}`;
  $("cmCode").textContent  = `Código · ${c.code}`;
  const el = $("cmCounter");
  cancelAnimationFrame(counterRaf);

  if(!c.since){ el.textContent = "♥ Nuestra historia continúa"; return; }
  const days = Math.max(0, Math.floor((Date.now() - new Date(c.since)) / 86400000));
  const label = n => `♥ ${n.toLocaleString("es")} ${n === 1 ? "día" : "días"} juntos`;
  if(reduced() || days < 2){ el.textContent = label(days); return; }

  const t0 = performance.now(), dur = 900;
  const step = now=>{
    const p = clamp((now - t0) / dur, 0, 1);
    el.textContent = label(Math.round(days * (1 - Math.pow(1 - p, 3))));
    if(p < 1) counterRaf = requestAnimationFrame(step);
  };
  counterRaf = requestAnimationFrame(step);
}

/* =========================================================
   11) SECCIONES
   ========================================================= */
let gridFx = null;   // dedicatoria abierta en la galería (solo una a la vez)
function clearGridFx(){
  if(gridFx){ gridFx.fx.stop(); gridFx = null; }
}

function renderSection(section){
  const c = currentCoupleData;
  if(!c) return;
  clearGridFx();
  $("csNames").textContent = `${c.a} & ${c.b}`;
  const content = $("csContent");
  content.innerHTML = "";
  content.className = "stagger";

  const title = document.createElement("h3");
  title.className = "section-title";

  if(section === "photos"){
    currentGallery = (c.photos || []).filter(p=>p.img);
    title.textContent = `Galería de recuerdos (${currentGallery.length})`;
    content.appendChild(title);

    const grid = document.createElement("div");
    grid.className = "memories stagger";
    if(currentGallery.length === 0){
      grid.innerHTML = `<div class="memory"><div class="mt">Aún no hay fotos, pronto llegarán ♥</div></div>`;
    }else{
      currentGallery.forEach((p, i)=>{
        const card = document.createElement("article");
        card.className = "memory shim";
        card.setAttribute("data-trace", "");
        card.style.setProperty("--i", String(Math.min(i, 12)));
        const theme = THEMES[resolveTheme(p)];
        card.innerHTML =
          `<div class="mt">${escapeHtml(p.t || "Recuerdo")}</div>
           <div class="md">${escapeHtml(p.d || "")}</div>
           <button type="button" class="thumb-btn" data-open="${i}" aria-label="Ampliar ${escapeAttr(p.t || "recuerdo")}"></button>
           ${p.dedication ? `<div class="ded-slot" data-slot="${i}"><button type="button" class="reveal-btn" data-action="reveal" data-idx="${i}">${theme.icon} Abrir dedicatoria</button></div>` : ""}`;
        // la imagen se asigna por DOM (evita parsear Base64 enorme dentro de innerHTML)
        const img = new Image();
        img.alt = ""; img.decoding = "async"; img.loading = "lazy";
        img.src = p.img;
        card.querySelector(".thumb-btn").appendChild(img);
        grid.appendChild(card);
      });
    }
    content.appendChild(grid);
  }

  if(section === "dedications"){
    title.textContent = "Dedicatorias";
    content.appendChild(title);
    if((c.dedications || []).length === 0){
      const b = document.createElement("div");
      b.className = "block";
      b.innerHTML = `<p>Aún no hay dedicatorias.</p>`;
      content.appendChild(b);
    }else{
      c.dedications.forEach(dd=>{
        const b = document.createElement("div");
        b.className = "block dedication";
        b.setAttribute("data-trace", "");
        b.innerHTML =
          `<div class="ded-from">— ${escapeHtml(dd.from || "Alguien que te quiere")}${dd.date ? ` · ${escapeHtml(dd.date)}` : ""}</div>
           <p>${escapeHtml(dd.text || "")}</p>`;
        content.appendChild(b);
      });
    }
  }

  if(section === "story"){
    title.textContent = "Nuestra historia";
    content.appendChild(title);
    const b = document.createElement("div");
    b.className = "block";
    b.setAttribute("data-trace", "");
    b.innerHTML = `<p>${escapeHtml(c.story || "—")}</p>`;
    content.appendChild(b);
  }

  if(section === "tune"){
    title.textContent = "Nuestra canción";
    content.appendChild(title);
    const b = document.createElement("div");
    b.className = "block tune-card";
    b.setAttribute("data-trace", "");
    if(c.tune && (c.tune.title || c.tune.url)){
      b.innerHTML =
        `${c.tune.title ? `<div class="tune-title">${escapeHtml(c.tune.title)}</div>` : ""}
         ${c.tune.url ? `<a class="btn" href="${escapeAttr(c.tune.url)}" target="_blank" rel="noopener noreferrer">♫ ESCUCHAR</a>` : ""}`;
    }else{
      b.innerHTML = `<p>Aún no hay una canción elegida.</p>`;
    }
    content.appendChild(b);
  }
  decorate(content);
}

/* Abre la dedicatoria con su temática dentro de la tarjeta de la galería */
function revealInGrid(idx){
  const p = currentGallery[idx];
  const slot = document.querySelector(`.ded-slot[data-slot="${idx}"]`);
  if(!p || !slot || !currentCoupleData) return;
  if(gridFx){ gridFx.fx.finish(); }              // la anterior pasa a su estado final
  const fx = mountDedication(slot, {
    text: p.dedication, theme: resolveTheme(p),
    from: currentCoupleData.a, date: p.d
  });
  gridFx = { slot, fx };
}

/* =========================================================
   12) LIGHTBOX (imagen + título + fecha + dedicatoria temática)
   ========================================================= */
const lb = {
  el: $("lightbox"), img: $("lightboxImg"), title: $("lbTitle"), date: $("lbDate"),
  ded: $("lbDedication"), count: $("lbCount"), bar: $("lbThemeBar"),
  prev: $("lbPrev"), next: $("lbNext"), stage: $("lbStage")
};
const LB = { list: [], i: 0, theme: DEFAULT_THEME, open: false, token: 0, lastFocus: null };

function openLightbox(list, index){
  if(!list || !list.length) return;
  LB.list = list;
  LB.i = clamp(index, 0, list.length - 1);
  LB.open = true;
  LB.lastFocus = document.activeElement;
  lb.el.classList.add("active");
  lb.el.setAttribute("aria-hidden", "false");
  renderLightbox(true);
  setTimeout(()=>{ const x = lb.el.querySelector(".lb-close"); if(x) x.focus({ preventScroll: true }); }, 60);
}

async function renderLightbox(first){
  const p = LB.list[LB.i];
  const my = ++LB.token;
  unmountDedication(lb.ded);
  lb.title.textContent = p.t || "Recuerdo";
  lb.date.textContent  = formatDate(p.d);
  lb.img.alt = p.t || "Recuerdo";

  const multi = LB.list.length > 1;
  lb.prev.classList.toggle("hidden", !multi);
  lb.next.classList.toggle("hidden", !multi);
  lb.count.classList.toggle("hidden", !multi);
  lb.count.textContent = `${LB.i + 1} / ${LB.list.length}`;

  if(!first) lb.img.classList.add("swap");
  const probe = new Image();
  probe.src = p.img;
  try{ await probe.decode(); }catch{}
  if(my !== LB.token) return;                    // el usuario ya cambió de foto/cerró
  lb.img.src = p.img;
  lb.img.classList.remove("swap");

  // precarga vecinas
  if(multi){
    [-1, 1].forEach(d=>{
      const n = LB.list[(LB.i + d + LB.list.length) % LB.list.length];
      if(n && n.img){ const im = new Image(); im.src = n.img; }
    });
  }

  LB.theme = resolveTheme(p);
  const hasDed = !!(p.dedication && p.dedication.trim());
  lb.bar.classList.toggle("hidden", !hasDed);
  if(hasDed) playLBDedication();
  else lb.ded.innerHTML = `<div class="lb-empty">Sin dedicatoria en este recuerdo</div>`;
}

function playLBDedication(){
  const p = LB.list[LB.i];
  if(!p || !p.dedication) return;
  lb.bar.querySelectorAll("[data-theme-pick]").forEach(ch=>{
    ch.setAttribute("aria-pressed", String(ch.dataset.themePick === LB.theme));
  });
  mountDedication(lb.ded, {
    text: p.dedication, theme: LB.theme,
    from: currentCoupleData ? currentCoupleData.a : "", date: formatDate(p.d)
  });
}

function lbStep(dir){
  if(!LB.open || LB.list.length < 2) return;
  LB.i = (LB.i + dir + LB.list.length) % LB.list.length;
  renderLightbox(false);
  blip(dir > 0 ? 700 : 620);
}

function closeLightbox(){
  if(!LB.open) return;
  LB.open = false;
  LB.token++;
  unmountDedication(lb.ded);
  lb.el.classList.remove("active");
  lb.el.setAttribute("aria-hidden", "true");
  if(LB.lastFocus && LB.lastFocus.focus) LB.lastFocus.focus({ preventScroll: true });
  setTimeout(()=>{ if(!LB.open) lb.img.removeAttribute("src"); }, 350);
}

/* swipe táctil */
(() => {
  let sx = 0, sy = 0, tracking = false;
  lb.stage.addEventListener("pointerdown", e=>{
    if(e.pointerType !== "touch") return;
    tracking = true; sx = e.clientX; sy = e.clientY;
  }, { passive: true });
  lb.stage.addEventListener("pointerup", e=>{
    if(!tracking) return;
    tracking = false;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if(Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) lbStep(dx < 0 ? 1 : -1);
  }, { passive: true });
  lb.stage.addEventListener("pointercancel", ()=>{ tracking = false; }, { passive: true });
})();

/* =========================================================
   13) CLICKS DELEGADOS + TECLADO
   ========================================================= */
const gate = $("adminGate");

document.addEventListener("click", e=>{
  const t = e.target;

  if(t === lb.el){ closeLightbox(); return; }       // clic fuera del visor

  const openBtn = t.closest("[data-open]");
  if(openBtn){ openLightbox(currentGallery, Number(openBtn.dataset.open)); blip(660); return; }

  const pick = t.closest("[data-theme-pick]");
  if(pick){ LB.theme = pick.dataset.themePick; playLBDedication(); blip(740); return; }

  const delBtn = t.closest(".photo-card .del");
  if(delBtn){
    e.stopPropagation();
    const idx = Number(delBtn.dataset.idx);
    if(!Number.isNaN(idx)){ editingPhotos.splice(idx, 1); renderAdminPhotos(); }
    return;
  }

  const btn = t.closest("[data-action], [data-csection]");
  if(!btn) return;

  const csection = btn.dataset.csection;
  if(csection){
    renderSection(csection);
    show("couple-section");
    blip();
    return;
  }

  switch(btn.dataset.action){
    case "home":         clearGridFx(); currentCoupleData = null; show("menu"); return;
    case "couple-back":  clearGridFx(); show("couple-menu"); return;
    case "lb-close":     closeLightbox(); return;
    case "lb-prev":      lbStep(-1); return;
    case "lb-next":      lbStep(1); return;
    case "lb-replay":    playLBDedication(); blip(740); return;
    case "reveal":       revealInGrid(Number(btn.dataset.idx)); blip(880); return;
    default:             blip();
  }
});

document.addEventListener("keydown", e=>{
  if(e.key === "Escape"){
    if(LB.open){ closeLightbox(); return; }
    if(gate.classList.contains("active")) gate.classList.remove("active");
    return;
  }
  if(!LB.open) return;
  if(e.key === "ArrowLeft")  { lbStep(-1); return; }
  if(e.key === "ArrowRight") { lbStep(1);  return; }
  if(e.key === "Tab"){                              // foco atrapado dentro del visor
    const f = [...lb.el.querySelectorAll("button:not(.hidden)")].filter(b=>b.offsetParent !== null);
    if(!f.length) return;
    const first = f[0], lastEl = f[f.length - 1];
    if(e.shiftKey && document.activeElement === first){ e.preventDefault(); lastEl.focus(); }
    else if(!e.shiftKey && document.activeElement === lastEl){ e.preventDefault(); first.focus(); }
  }
});

/* =========================================================
   14) ADMIN: acceso
   ========================================================= */
const gateForm = $("gateForm");
$("adminCornerBtn").addEventListener("click", ()=>{
  if(unlocked){ openAdmin(); return; }
  openGate();
});
function openGate(){
  $("gateMsg").textContent = "";
  gate.classList.add("active");
  setTimeout(()=>$("gateUser").focus(), 100);
  blip(1320);
}
$("gateCancel").addEventListener("click", ()=>gate.classList.remove("active"));

gateForm.addEventListener("submit", async e=>{
  e.preventDefault();
  const user = $("gateUser").value;
  const pass = $("gatePass").value;
  const msg  = $("gateMsg");
  const uHash = await sha256(user);
  const pHash = await sha256(pass);

  if(uHash === ADMIN_USER_HASH && pHash === ADMIN_PASS_HASH){
    unlocked = true;
    gate.classList.remove("active");
    $("gateUser").value = "";
    $("gatePass").value = "";
    openAdmin();
    blip(1760);
  }else{
    setMsg(msg, "Acceso denegado", "error");
    blip(220);
  }
});

/* =========================================================
   15) ADMIN: panel CRUD
   ========================================================= */
const adminList     = $("adminList");
const coupleForm    = $("coupleForm");
const fCode         = $("fCode");
const fSince        = $("fSince");
const fA            = $("fA");
const fB            = $("fB");
const fStory        = $("fStory");
const fDedications  = $("fDedications");
const fTuneTitle    = $("fTuneTitle");
const fTuneUrl      = $("fTuneUrl");
const adminMsg      = $("adminMsg");
const adminPhotosEl = $("adminPhotos");
const photoFile     = $("photoFile");
const landingFile   = $("landingFile");
const landingUrlInp = $("landingUrlInput");
const landingMsg    = $("landingMsg");
const themeSel      = $("defaultThemeSel");
const themeMsg      = $("themeMsg");

function renderStoreInfo(){
  const el = $("storeInfo");
  const lines = [`${backend.label}`];
  if(backend.mode === "firebase"){
    lines.push(backend.splitImages
      ? "Fotos Base64: 1 documento por foto (límite ≈ 900 KB c/u)."
      : "Fotos Base64 dentro del documento: el vínculo completo debe pesar < ~1 MB.");
  }else{
    lines.push("" + (backend.reason || "Sin límite de 1 MB, pero los datos viven solo en este navegador."));
    lines.push("Para sincronizar en la nube pega tus credenciales en firebase.js.");
  }
  el.innerHTML = lines.map(escapeHtml).join("<br>");
  el.className = "msg " + (backend.mode === "firebase" ? "ok" : "info");
  $("storeBadge").textContent = "ALMACÉN · " + backend.label;
}

async function openAdmin(){
  if(!unlocked){ openGate(); return; }
  show("admin");
  renderStoreInfo();
  themeSel.value = THEME_IMPL[appCfg.defaultTheme] ? appCfg.defaultTheme : DEFAULT_THEME;
  await applyLandingImage();
  clearForm();
}

async function renderAdminList(){
  let all = [];
  try{ all = await dbGetAll(); }catch(err){ console.error(err); setMsg(adminMsg, "NO SE PUDO LEER LA LISTA", "error"); }
  all.sort((x, y)=> x.code.localeCompare(y.code));
  adminList.innerHTML = "";
  if(all.length === 0){
    adminList.innerHTML = `<div class="admin-item"><span class="who">Sin vínculos registrados</span></div>`;
    return;
  }
  all.forEach(c=>{
    const item = document.createElement("div");
    item.className = "admin-item" + (currentCouple === c.code ? " selected" : "");
    item.innerHTML = `<span class="code">${escapeHtml(c.code)}</span>
                      <span class="who">${escapeHtml(c.a || "")} & ${escapeHtml(c.b || "")} · ${(c.photos || []).length} fotos</span>`;
    item.addEventListener("click", async ()=>{
      try{
        setMsg(adminMsg, "CARGANDO VÍNCULO...", "info");
        const full = await dbGet(c.code);
        if(!full) return;
        currentCouple = c.code;
        fillForm(full);
        renderAdminList();
      }catch(err){ console.error(err); setMsg(adminMsg, "ERROR AL CARGAR", "error"); }
    });
    adminList.appendChild(item);
  });
}

function fillForm(c){
  fCode.value        = c.code || "";
  fSince.value       = c.since || "";
  fA.value           = c.a || "";
  fB.value           = c.b || "";
  fStory.value       = c.story || "";
  fDedications.value = (c.dedications || []).map(d=>`${d.from || ""} | ${d.text || ""} | ${d.date || ""}`).join("\n");
  fTuneTitle.value   = (c.tune && c.tune.title) || "";
  fTuneUrl.value     = (c.tune && c.tune.url) || "";
  fCode.disabled     = true;
  editingPhotos      = (c.photos || []).map(p=>({ ...p }));
  renderAdminPhotos();
  adminMsg.textContent = "";
}

function clearForm(){
  currentCouple = null;
  coupleForm.reset();
  fCode.disabled = false;
  editingPhotos = [];
  renderAdminPhotos();
  adminMsg.textContent = "";
  renderAdminList();
}

/* ---------- Grid de fotos (admin) ---------- */
function renderAdminPhotos(){
  adminPhotosEl.innerHTML = "";
  if(editingPhotos.length === 0){
    adminPhotosEl.innerHTML = `<div class="photo-empty">SIN FOTOS</div>`;
    updateSizeMeter();
    return;
  }
  const frag = document.createDocumentFragment();
  editingPhotos.forEach((p, idx)=>{
    const bytes = isDataUri(p.img) ? p.img.length : 0;
    const cls = bytes > backend.maxPhotoBytes ? "over" : bytes > backend.maxPhotoBytes * 0.8 ? "big" : "";
    const card = document.createElement("div");
    card.className = "photo-card";
    card.innerHTML = `
      <div class="thumb-slot"></div>
      <div class="kb ${cls}">${bytes ? fmtBytes(bytes) : "URL externa"}</div>
      <button type="button" class="del" data-idx="${idx}" title="Eliminar" aria-label="Eliminar foto">×</button>
      <input type="text" class="photo-title" data-idx="${idx}" placeholder="Título" value="${escapeAttr(p.t || "")}">
      <input type="text" class="photo-date" data-idx="${idx}" placeholder="Fecha (YYYY-MM-DD)" value="${escapeAttr(p.d || "")}">
      <select class="sel photo-theme" data-idx="${idx}" aria-label="Temática de esta foto">
        <option value="">TEMÁTICA · por defecto</option>
        ${Object.entries(THEMES).map(([k, v])=>`<option value="${k}"${p.theme === k ? " selected" : ""}>${v.icon} ${v.label}</option>`).join("")}
      </select>
      <textarea class="photo-dedication" data-idx="${idx}" placeholder="Dedicatoria para esta foto...">${escapeHtml(p.dedication || "")}</textarea>`;
    const slot = card.querySelector(".thumb-slot");
    if(p.img){
      const im = new Image();
      im.className = "thumb"; im.alt = ""; im.decoding = "async"; im.src = p.img;
      slot.replaceWith(im);
    }else{
      slot.outerHTML = `<div class="noimg">SIN IMAGEN</div>`;
    }
    frag.appendChild(card);
  });
  adminPhotosEl.appendChild(frag);
  updateSizeMeter();
}

adminPhotosEl.addEventListener("input", e=>{
  const idx = Number(e.target.dataset.idx);
  if(Number.isNaN(idx) || !editingPhotos[idx]) return;
  if(e.target.classList.contains("photo-title"))          editingPhotos[idx].t = e.target.value;
  else if(e.target.classList.contains("photo-date"))      editingPhotos[idx].d = e.target.value;
  else if(e.target.classList.contains("photo-dedication"))editingPhotos[idx].dedication = e.target.value;
});
adminPhotosEl.addEventListener("change", e=>{
  if(!e.target.classList.contains("photo-theme")) return;
  const idx = Number(e.target.dataset.idx);
  if(editingPhotos[idx]) editingPhotos[idx].theme = e.target.value;
});

/* ---------- Medidor de peso Base64 ---------- */
function buildCoupleData(){
  const code = fCode.value.trim().toUpperCase();
  const dedications = fDedications.value.split("\n").map(line=>{
    const parts = line.split("|").map(s=>s.trim());
    if(!parts[0] && !parts[1]) return null;
    return { from: parts[0] || "", text: parts[1] || "", date: parts[2] || "" };
  }).filter(Boolean);
  const tune = (fTuneTitle.value.trim() || fTuneUrl.value.trim())
    ? { title: fTuneTitle.value.trim(), url: fTuneUrl.value.trim() }
    : null;
  return {
    code,
    a: fA.value.trim(),
    b: fB.value.trim(),
    since: fSince.value,
    story: fStory.value.trim(),
    photos: editingPhotos.map(p=>({
      t: p.t || "", d: p.d || "", img: p.img || "",
      dedication: p.dedication || "", theme: p.theme || ""
    })),
    dedications,
    tune
  };
}

let sizeLevel = "ok";
function updateSizeMeter(){
  const meter = $("sizeMeter"), bar = $("sizeBar"), txt = $("sizeText");
  const sizes = editingPhotos.map(p=>isDataUri(p.img) ? p.img.length : 0);
  const total = sizes.reduce((a, b)=>a + b, 0);
  const max = sizes.length ? Math.max(...sizes) : 0;
  const lines = [];
  let level = "ok", ratio = 0;

  if(backend.mode === "firebase" && backend.splitImages){
    ratio = max / backend.maxPhotoBytes;
    lines.push(`${editingPhotos.length} FOTOS · TOTAL ${fmtBytes(total)} · MAYOR ${fmtBytes(max)} de ${fmtBytes(backend.maxPhotoBytes)} por documento`);
    if(max > backend.maxPhotoBytes){
      level = "over";
      lines.push("Una foto supera el límite de Firestore (~1 MB por documento). Elimínala y vuelve a subirla: se comprimirá más.");
    }else if(ratio > 0.8){
      level = "warn";
      lines.push("Hay fotos cerca del límite por documento.");
    }
    if(total > 8 * 1048576 && level !== "over"){
      level = "warn";
      lines.push("Más de 8 MB de Base64 en este vínculo: tardará en cargar. Usa menos fotos, comprime más o migra las imágenes a Firebase Storage.");
    }
  }else if(backend.mode === "firebase"){
    const doc = estimateBytes(buildCoupleData());
    ratio = doc / backend.docLimit;
    lines.push(`DOCUMENTO ≈ ${fmtBytes(doc)} de ~1 MB (límite de Firestore)`);
    if(doc > backend.docLimit){
      level = "over";
      lines.push("Supera ~1 MB: no se podrá guardar. Quita fotos, comprime más, activa SPLIT_IMAGES en firebase.js (una foto por documento) o usa Firebase Storage.");
    }else if(ratio > 0.8){
      level = "warn";
      lines.push("Cerca del límite de 1 MB. Considera SPLIT_IMAGES = true (chunking) o Firebase Storage.");
    }
  }else{
    ratio = total / (30 * 1048576);
    lines.push(`${editingPhotos.length} FOTOS · TOTAL ${fmtBytes(total)} · almacén local (IndexedDB)`);
    if(total > 30 * 1048576){
      level = "warn";
      lines.push("Mucho peso para el almacenamiento del navegador; puede alcanzar su cuota.");
    }
  }
  sizeLevel = level;
  meter.className = "size-meter" + (level === "ok" ? "" : " " + level);
  bar.style.setProperty("--p", clamp(ratio, 0, 1).toFixed(3));
  txt.innerHTML = lines.map(escapeHtml).join("<br>");
}
["fStory", "fDedications", "fTuneTitle", "fTuneUrl"].forEach(id=>{
  $(id).addEventListener("input", ()=>{ if(backend.mode === "firebase" && !backend.splitImages) updateSizeMeter(); });
});

$("newCoupleBtn").addEventListener("click", ()=>{ clearForm(); fCode.focus(); blip(); });

/* ---------- Subida múltiple de fotos (compresión a Base64) ---------- */
$("uploadPhotosBtn").addEventListener("click", ()=>photoFile.click());
photoFile.addEventListener("change", async e=>{
  const files = Array.from(e.target.files || []);
  if(files.length === 0) return;

  let ok = 0, fail = 0, recompressed = 0;
  for(let i = 0; i < files.length; i++){
    const file = files[i];
    setMsg(adminMsg, `PROCESANDO ${i + 1}/${files.length} · ${file.name}`, "info");
    try{
      const r = await compressToBudget(file, backend.maxPhotoBytes);
      if(r.over){ fail++; console.warn("Foto demasiado pesada incluso comprimida:", file.name, r.bytes); continue; }
      if(r.attempts > 1) recompressed++;
      editingPhotos.push({ t: file.name.replace(/\.[^.]+$/, ""), d: "", img: r.dataUrl, dedication: "", theme: "" });
      ok++;
      updateSizeMeter();
      await new Promise(res=>setTimeout(res, 0));       // cede el hilo para no congelar la UI
    }catch(err){
      console.error("Error con", file.name, err);
      fail++;
    }
  }
  renderAdminPhotos();

  let text = `${ok} FOTO${ok === 1 ? "" : "S"} AÑADIDA${ok === 1 ? "" : "S"}`;
  if(recompressed) text += ` · ${recompressed} COMPRIMIDA${recompressed === 1 ? "" : "S"} MÁS PARA CABER`;
  if(fail) text += ` · ${fail} NO SE PUDO${fail === 1 ? "" : "N"} AÑADIR (demasiado pesadas o ilegibles)`;
  setMsg(adminMsg, text, fail ? "error" : "ok");
  e.target.value = "";
  blip(880);
});

/* ---------- Imagen referente ---------- */
$("uploadLandingBtn").addEventListener("click", ()=>landingFile.click());
landingFile.addEventListener("change", async e=>{
  const file = e.target.files[0];
  if(!file) return;
  setMsg(landingMsg, "PROCESANDO IMAGEN REFERENTE...", "info");
  try{
    const budget = backend.mode === "firebase" ? 800_000 : 2_000_000;
    const r = await compressToBudget(file, budget, { maxDim: 1920, quality: 0.85 });
    if(r.over){ setMsg(landingMsg, "LA IMAGEN NO CABE EN EL LÍMITE: usa una más pequeña", "error"); e.target.value = ""; return; }
    const cfg = await loadConfig();
    cfg.landingImg = r.dataUrl;
    await saveConfig(cfg);
    appCfg = await loadConfig();
    await applyLandingImage();
    setMsg(landingMsg, `IMAGEN REFERENTE GUARDADA · ${fmtBytes(r.bytes)}`, "ok");
    blip(880);
  }catch(err){
    setMsg(landingMsg, "ERROR AL PROCESAR IMAGEN", "error");
    console.error(err);
  }
  e.target.value = "";
});

$("applyLandingUrlBtn").addEventListener("click", async ()=>{
  const url = landingUrlInp.value.trim();
  if(!url){ setMsg(landingMsg, "PEGA UNA URL PRIMERO", "error"); return; }
  if(!/^https?:\/\//i.test(url)){ setMsg(landingMsg, "LA URL DEBE EMPEZAR POR http:// O https://", "error"); return; }
  try{
    const cfg = await loadConfig();
    cfg.landingImg = url;
    await saveConfig(cfg);
    appCfg = await loadConfig();
    await applyLandingImage();
    landingUrlInp.value = "";
    setMsg(landingMsg, "URL DE REFERENCIA APLICADA", "ok");
    blip(880);
  }catch(err){
    setMsg(landingMsg, "ERROR AL GUARDAR URL", "error");
    console.error(err);
  }
});

/* ---------- Temática por defecto ---------- */
themeSel.addEventListener("change", async ()=>{
  try{
    const cfg = await loadConfig();
    cfg.defaultTheme = themeSel.value;
    await saveConfig(cfg);
    appCfg = await loadConfig();
    setMsg(themeMsg, `TEMÁTICA POR DEFECTO: ${THEMES[themeSel.value].label}`, "ok");
    blip(880);
  }catch(err){
    setMsg(themeMsg, "ERROR AL GUARDAR LA TEMÁTICA", "error");
    console.error(err);
  }
});

/* ---------- Guardar vínculo ---------- */
coupleForm.addEventListener("submit", async e=>{
  e.preventDefault();
  const data = buildCoupleData();
  if(!data.code){ setMsg(adminMsg, "CÓDIGO OBLIGATORIO", "error"); return; }
  if(data.code === CONFIG_KEY){ setMsg(adminMsg, "CÓDIGO RESERVADO", "error"); return; }

  updateSizeMeter();
  if(sizeLevel === "over"){
    setMsg(adminMsg, "NO SE GUARDÓ: el peso de las imágenes supera el límite. Mira el medidor de peso.", "error");
    return;
  }

  try{
    const existing = await dbGet(data.code);
    if(!existing && currentCouple){
      setMsg(adminMsg, "NO SE PUEDE CAMBIAR EL CÓDIGO", "error");
      return;
    }
    setMsg(adminMsg, "GUARDANDO...", "info");
    await dbPut(data);
    setMsg(adminMsg, "VÍNCULO GUARDADO", "ok");
    currentCouple = data.code;
    fCode.disabled = true;
    await renderAdminList();
    blip(880);
  }catch(err){
    const detail = err && (err.code === "IMG_TOO_LARGE" || err.code === "DOC_TOO_LARGE") ? " · " + err.message : "";
    setMsg(adminMsg, "ERROR AL GUARDAR" + detail, "error");
    console.error(err);
  }
});

/* ---------- Eliminar ---------- */
$("deleteCoupleBtn").addEventListener("click", async ()=>{
  if(!currentCouple){ setMsg(adminMsg, "NADA SELECCIONADO", "error"); return; }
  if(!confirm(`¿Eliminar el vínculo ${currentCouple} y todas sus fotos?`)) return;
  try{
    await dbDelete(currentCouple);
    clearForm();
    setMsg(adminMsg, "VÍNCULO ELIMINADO", "ok");
    blip(220);
  }catch(err){
    setMsg(adminMsg, "ERROR AL ELIMINAR", "error");
    console.error(err);
  }
});

/* =========================================================
   16) ARRANQUE
   ========================================================= */
(async function boot(){
  decorate(document);
  $("landingRefImg").src = DEFAULT_LANDING_IMG;      // visible desde el primer frame
  BgVideo.init();
  Stars.init();
  Magnetic.init();
  syncVisibility();

  try{
    await initBackend();
    renderStoreInfo();
    await seedIfEmpty();
  }catch(err){
    console.warn("[VinculoKronos] No se pudo preparar el almacén de datos:", err);
  }
  try{ appCfg = await loadConfig(); }catch(err){ console.warn("[VinculoKronos] Sin configuración global:", err); }
  await applyLandingImage();
})();
