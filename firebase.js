/* =========================================================
   VinculoKronos · firebase.js
   Capa de datos: Firestore (nube) con FALLBACK automático a IndexedDB.

   ▸ SI NO PEGAS CREDENCIALES  → la app funciona igual, guardando en
     IndexedDB (solo en este navegador). Tus datos actuales de la base
     "vinculo_db" se conservan.
   ▸ SI PEGAS CREDENCIALES     → usa Firestore (SDK modular v10, cargado
     bajo demanda desde el CDN de Google). Si el SDK falla al iniciar,
     vuelve solo a IndexedDB y lo indica en el panel admin.

   IMPORTANTE (módulos ES): app.js importa este archivo, así que la app
   debe servirse por http(s) o localhost (Live Server, `python -m http.server`,
   Firebase Hosting…). Abrir index.html con doble clic (file://) no funciona.
   ========================================================= */

/* =========================================================
   1) TUS CREDENCIALES  ← pégalas aquí
   Firebase Console → Configuración del proyecto → Tus apps → Web (</>)
   ========================================================= */
export const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyAh1ZihdphATQlPAtMdhsEO3IYwW0zZFZM",
  authDomain:        "vinculoskronosprincipal.firebaseapp.com",
  projectId:         "vinculoskronosprincipal",
  storageBucket:     "vinculoskronosprincipal.firebasestorage.app",
  messagingSenderId: "102953905790",
  appId:             "1:102953905790:web:8fe7d4b02b94dca855b22f",
  measurementId:     "G-THZ2THE380"   // solo Analytics; la app no lo usa
};

/** Versión del SDK web cargada desde gstatic (cámbiala si lo necesitas). */
export const FIREBASE_SDK_VERSION = "10.12.5";

/* =========================================================
   2) ESTRUCTURA EN FIRESTORE
   vinculos/{code}                → datos del vínculo (sin imágenes pesadas)
   vinculos/{code}/imgs/{id}      → UNA foto Base64 por documento (≤ ~1 MB c/u)
   config/global                  → { landingImg, defaultTheme }

   SPLIT_IMAGES = true  → cada foto Base64 vive en su propio documento, así
     el límite de ~1 MB de Firestore aplica POR FOTO y no al vínculo entero.
     Las fotos no cambiadas no se vuelven a escribir (id por contenido).
   SPLIT_IMAGES = false → todo dentro del documento del vínculo; el total
     debe caber en ~1 MB (la app avisa y bloquea el guardado si se pasa).
   ========================================================= */
export const SPLIT_IMAGES = true;

export const COLLECTION        = "vinculos";
export const IMG_SUBCOLLECTION = "imgs";
export const CONFIG_COLLECTION = "config";
export const CONFIG_DOC        = "global";

/* Límites (bytes). Firestore: documento ≈ 1 MiB (1 048 576); dejamos margen. */
export const FIRESTORE_DOC_LIMIT = 1_000_000;
const MAX_PHOTO_BYTES_FIRESTORE  = 900_000;
const MAX_PHOTO_BYTES_LOCAL      = 2_500_000;

/*
  REGLAS SUGERIDAS DE FIRESTORE (Consola → Firestore → Reglas)
  ------------------------------------------------------------
  ⚠ El acceso admin de esta app (SHA-256) se valida en el NAVEGADOR: sirve
  para ocultar el panel, no para proteger la base de datos. Cualquiera con
  tu apiKey puede llamar a la API de Firestore. Para proteger de verdad las
  escrituras, añade Firebase Authentication y exige `request.auth != null`.

  Para empezar (modo prueba, lectura por código y escritura abierta):
    rules_version = '2';
    service cloud.firestore {
      match /databases/{db}/documents {
        match /{document=**} { allow read, write: if true; }
      }
    }
  Cámbialas antes de publicar la app.
*/

export const CONFIG_KEY = "__CONFIG__";   // registro reservado (modo local)

/* Estado visible para la UI (se muta en initBackend) */
export const backend = {
  mode: "local",                    // "firebase" | "local"
  label: "LOCAL · IndexedDB",
  reason: "",
  splitImages: false,
  maxPhotoBytes: MAX_PHOTO_BYTES_LOCAL,
  docLimit: Infinity
};

/* =========================================================
   Utilidades
   ========================================================= */
/** Bytes aproximados de un valor serializado (Base64 es ASCII → 1 char = 1 byte). */
export function estimateBytes(value){
  try{ return JSON.stringify(value).length; }catch{ return 0; }
}
const isDataUri = s => typeof s === "string" && s.startsWith("data:");

/* Hash de contenido (FNV-1a + djb2 + longitud) → id estable por imagen */
function hashStr(s){
  let h1 = 0x811c9dc5, h2 = 5381;
  for(let i = 0; i < s.length; i++){
    const c = s.charCodeAt(i);
    h1 ^= c; h1 = Math.imul(h1, 0x01000193);
    h2 = (Math.imul(h2, 33) + c) | 0;
  }
  return "i" + (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + s.length.toString(36);
}

/* =========================================================
   Inicialización
   ========================================================= */
let initPromise = null;
let fs = null;   // { db, doc, getDoc, getDocs, setDoc, deleteDoc, collection }

function isConfigured(){
  const c = FIREBASE_CONFIG;
  const ok = v => typeof v === "string" && v.trim() && !/^TU_|^YOUR_/i.test(v.trim());
  return ok(c.apiKey) && ok(c.projectId);
}

function useLocal(reason){
  backend.mode = "local";
  backend.label = "LOCAL · IndexedDB (solo este navegador)";
  backend.reason = reason;
  backend.splitImages = false;
  backend.maxPhotoBytes = MAX_PHOTO_BYTES_LOCAL;
  backend.docLimit = Infinity;
}

export function initBackend(){
  if(initPromise) return initPromise;
  initPromise = (async ()=>{
    if(!isConfigured()){
      useLocal("Firebase sin credenciales: se usa IndexedDB.");
      return backend;
    }
    try{
      const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/`;
      const [{ initializeApp }, fst] = await Promise.all([
        import(base + "firebase-app.js"),
        import(base + "firebase-firestore.js")
      ]);
      const app = initializeApp(FIREBASE_CONFIG);
      fs = {
        db: fst.getFirestore(app),
        doc: fst.doc, getDoc: fst.getDoc, getDocs: fst.getDocs,
        setDoc: fst.setDoc, deleteDoc: fst.deleteDoc, collection: fst.collection
      };
      backend.mode = "firebase";
      backend.label = `NUBE · Firestore (${FIREBASE_CONFIG.projectId})`;
      backend.reason = "";
      backend.splitImages = SPLIT_IMAGES;
      backend.maxPhotoBytes = SPLIT_IMAGES ? MAX_PHOTO_BYTES_FIRESTORE : FIRESTORE_DOC_LIMIT;
      backend.docLimit = FIRESTORE_DOC_LIMIT;
    }catch(err){
      console.error("[firebase.js] No se pudo iniciar Firebase:", err);
      useLocal("Fallo al iniciar Firebase (" + (err && err.message || err) + "): se usa IndexedDB.");
    }
    return backend;
  })();
  return initPromise;
}

/* =========================================================
   IndexedDB (fallback). Mantiene el nombre original para no perder datos.
   ========================================================= */
const DB_NAME = "vinculo_db";
const DB_STORE = "couples";
const DB_VERSION = 1;
let dbPromise = null;

function openDB(){
  if(dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject)=>{
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = e=>{
      const db = e.target.result;
      if(!db.objectStoreNames.contains(DB_STORE)){
        db.createObjectStore(DB_STORE, { keyPath: "code" });
      }
    };
    req.onsuccess = ()=>resolve(req.result);
    req.onerror   = ()=>reject(req.error);
  });
  return dbPromise;
}
async function idbReq(mode, fn){
  const db = await openDB();
  return new Promise((resolve, reject)=>{
    const tx = db.transaction(DB_STORE, mode);
    const req = fn(tx.objectStore(DB_STORE));
    tx.oncomplete = ()=>resolve(req ? req.result : undefined);
    tx.onerror    = ()=>reject(tx.error);
    tx.onabort    = ()=>reject(tx.error);
  });
}
const idbGetAll = ()      => idbReq("readonly",  s=>s.getAll());
const idbGet    = code    => idbReq("readonly",  s=>s.get(code));
const idbPut    = data    => idbReq("readwrite", s=>{ s.put(data); return null; });
const idbDelete = code    => idbReq("readwrite", s=>{ s.delete(code); return null; });

/* =========================================================
   Firestore
   ========================================================= */
const vDoc = code => fs.doc(fs.db, COLLECTION, code);
const iDoc = (code, id) => fs.doc(fs.db, COLLECTION, code, IMG_SUBCOLLECTION, id);

async function fsGet(code){
  const snap = await fs.getDoc(vDoc(code));
  if(!snap.exists()) return undefined;
  const data = snap.data();
  const out = { ...data, code };
  const photos = Array.isArray(out.photos) ? out.photos : [];

  if(data._split){
    const imgSnap = await fs.getDocs(fs.collection(fs.db, COLLECTION, code, IMG_SUBCOLLECTION));
    const map = new Map();
    imgSnap.forEach(d => map.set(d.id, d.data().img));
    out.photos = photos.map(p=>{
      const q = { ...p };
      if(q._i) q.img = map.get(q._i) || "";
      delete q._i;
      return q;
    });
  }
  delete out._split;
  return out;
}

async function fsGetAll(){
  // Solo documentos principales (ligeros). Las fotos split vienen con img "".
  const snap = await fs.getDocs(fs.collection(fs.db, COLLECTION));
  const list = [];
  snap.forEach(d=>{
    const data = d.data();
    const out = { ...data, code: d.id };
    out.photos = (Array.isArray(out.photos) ? out.photos : []).map(p=>{ const q = { ...p }; delete q._i; return q; });
    delete out._split;
    list.push(out);
  });
  return list;
}

async function fsPut(data){
  const code = data.code;
  const photos = Array.isArray(data.photos) ? data.photos : [];

  /* ---- Validación de tamaño ANTES de escribir nada ---- */
  if(backend.splitImages){
    photos.forEach((p, i)=>{
      if(isDataUri(p.img) && p.img.length > MAX_PHOTO_BYTES_FIRESTORE){
        const e = new Error(`La foto ${i+1} pesa ${(p.img.length/1024).toFixed(0)} KB y supera el límite por documento de Firestore.`);
        e.code = "IMG_TOO_LARGE"; throw e;
      }
    });
  }else{
    const size = estimateBytes(data);
    if(size > FIRESTORE_DOC_LIMIT){
      const e = new Error(`El vínculo pesa ${(size/1024).toFixed(0)} KB y supera el límite de ~1 MB por documento de Firestore.`);
      e.code = "DOC_TOO_LARGE"; throw e;
    }
  }

  if(!backend.splitImages){
    await fs.setDoc(vDoc(code), JSON.parse(JSON.stringify(data)));
    return;
  }

  /* ---- Modo split: una foto por documento, con id por contenido ---- */
  const prevSnap = await fs.getDoc(vDoc(code));
  const prevIds = new Set(
    prevSnap.exists() ? (prevSnap.data().photos || []).map(p=>p._i).filter(Boolean) : []
  );
  const keepIds = new Set();

  const mainPhotos = [];
  for(const p of photos){
    const q = { ...p };
    if(isDataUri(q.img)){
      const id = hashStr(q.img);
      keepIds.add(id);
      if(!prevIds.has(id)){
        await fs.setDoc(iDoc(code, id), { img: q.img });
      }
      q._i = id;
      q.img = "";
    }
    mainPhotos.push(q);
  }

  const main = JSON.parse(JSON.stringify({ ...data, photos: mainPhotos, _split: true }));
  await fs.setDoc(vDoc(code), main);

  // limpia imágenes que ya no se usan
  for(const id of prevIds){
    if(!keepIds.has(id)){
      try{ await fs.deleteDoc(iDoc(code, id)); }catch(e){ console.warn("No se pudo borrar imagen huérfana", id, e); }
    }
  }
}

async function fsDelete(code){
  const snap = await fs.getDoc(vDoc(code));
  if(snap.exists()){
    const ids = (snap.data().photos || []).map(p=>p._i).filter(Boolean);
    for(const id of new Set(ids)){
      try{ await fs.deleteDoc(iDoc(code, id)); }catch(e){ console.warn("No se pudo borrar imagen", id, e); }
    }
  }
  await fs.deleteDoc(vDoc(code));
}

/* =========================================================
   API pública (misma firma que la versión IndexedDB original)
   ========================================================= */
export async function dbGetAll(){
  await initBackend();
  const list = backend.mode === "firebase" ? await fsGetAll() : await idbGetAll();
  return list.filter(c => c.code !== CONFIG_KEY);
}
export async function dbGet(code){
  await initBackend();
  return backend.mode === "firebase" ? fsGet(code) : idbGet(code);
}
export async function dbPut(data){
  await initBackend();
  return backend.mode === "firebase" ? fsPut(data) : idbPut(data);
}
export async function dbDelete(code){
  await initBackend();
  return backend.mode === "firebase" ? fsDelete(code) : idbDelete(code);
}

/* ---------- Configuración global: { landingImg, defaultTheme } ---------- */
let cfgCache = null;
const DEFAULT_CFG = () => ({ code: CONFIG_KEY, landingImg: "", defaultTheme: "" });

export async function loadConfig(force = false){
  await initBackend();
  if(cfgCache && !force) return { ...cfgCache };
  let cfg = null;
  if(backend.mode === "firebase"){
    try{
      const snap = await fs.getDoc(fs.doc(fs.db, CONFIG_COLLECTION, CONFIG_DOC));
      cfg = snap.exists() ? snap.data() : null;
    }catch(err){ console.warn("[firebase.js] No se pudo leer config/global:", err); }
  }else{
    cfg = await idbGet(CONFIG_KEY);
  }
  cfgCache = { ...DEFAULT_CFG(), ...(cfg || {}), code: CONFIG_KEY };
  return { ...cfgCache };
}

export async function saveConfig(cfg){
  await initBackend();
  const clean = { ...DEFAULT_CFG(), ...cfg, code: CONFIG_KEY };
  if(backend.mode === "firebase"){
    const { code, ...rest } = clean;
    await fs.setDoc(fs.doc(fs.db, CONFIG_COLLECTION, CONFIG_DOC), rest);
  }else{
    await idbPut(clean);
  }
  cfgCache = clean;
}
