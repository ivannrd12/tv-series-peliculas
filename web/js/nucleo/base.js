/* =============================================================================
   nucleo/base.js — Lo que usa todo lo demás. Se carga el primero.

   · Dónde corre la web: dentro de la app Android (móvil o tele), en la app de escritorio
     (Windows y Linux) o en un navegador. La app pone "window.Nativo" (ver puente.js).
   · BD: guardar datos en el propio aparato (IndexedDB).
   · Utilidades de texto, horas e iconos.
   · Ajustes del aparato (idioma de audio, avisos…).

   ORGANIZACIÓN DE LA WEB (cada archivo empieza explicando lo suyo):
     nucleo/      base (este) e iconos
     datos/       sin pantallas: catálogo, perfil, sincronización, guía, lista M3U,
                  carátulas (TMDB), avisos, capítulos nuevos
     pantallas/   lo que se ve: inicio, secciones, ficha, guía, ajustes…
                  + navegación (rutas, historial) y teclado (mando de la tele)
     reproduccion/ abrir vídeos: en Android lo hace la app; web.js para navegadores
     puente.js    lo que la app Android llama en la web (window.al…)
     arranque.js  se carga el último y pone todo en marcha
   ============================================================================= */

// ---------------------------------------------------------------------
// Dónde corre
// ---------------------------------------------------------------------
const EN_APP = !!window.Nativo;                 // dentro de una app (Android, iPhone o escritorio)
const EN_ESCRITORIO = EN_APP && !!Nativo.escritorio;   // app de Windows / Linux (escritorio/)
const EN_IPHONE = EN_APP && !!Nativo.iphone;            // app de iPhone (iphone/)
// En la app los huecos de las barras del sistema ya los deja Android: la web no reserva otros (en el iPhone sí: los dice Safari)
if (EN_APP && !EN_IPHONE) document.documentElement.classList.add("en-app");

// El almacén de la app tiene un tope (unos 5 MB). Si se llena, los partidos guardados («dep:…», que se vuelven a bajar solos) dejan
// sitio: si no, dejarían de guardarse los ajustes, el orden elegido, lo que no funciona…
const guardarEnAlmacen = Storage.prototype.setItem;
Storage.prototype.setItem = function (k, v) {
  try { guardarEnAlmacen.call(this, k, v); } catch (e) {
    if (this !== localStorage || String(k).startsWith("dep:")) throw e;             // (deportes.js ya se arregla solo)
    for (const x of Object.keys(localStorage)) if (/^dep:(?!temp:)/.test(x)) localStorage.removeItem(x);
    guardarEnAlmacen.call(this, k, v);
  }
};

// Para probar en un navegador como si fuera la tele: ?tele=1 (y ?tele=0 para quitarlo)
if (/[?&]tele=1/.test(location.search)) localStorage.setItem("tele", "1");
if (/[?&]tele=0/.test(location.search)) localStorage.removeItem("tele");

const ES_TELE = /SmartTV|SMART-TV|Tizen|Web0S|webOS|BRAVIA|HbbTV/i.test(navigator.userAgent)
  || localStorage.getItem("tele") === "1" || (EN_APP && Nativo.esTele());
// "Aparato personal" con la app: el móvil Android o el PC (descargas, avisos, grabar…)
const ES_MOVIL = EN_APP && !ES_TELE;
/** El mando es el móvil: maneja la tele y el ordenador (al revés no tiene sentido). */
const HAY_MANDO = ES_MOVIL && !EN_ESCRITORIO;
const HAY_EMISOR = ES_MOVIL && !!Nativo.emitir;           // puede pasarle el vídeo a una tele sin Telón (pantallas/transmitir.js)
const ESTE_APARATO = EN_ESCRITORIO ? "este ordenador" : EN_IPHONE ? "este iPhone" : "este móvil";

// "Modo tele": la pantalla está pensada para una tele (se desplaza la página entera, letra grande…)
const modoTele = () => document.documentElement.classList.contains("tele");
// Se está manejando con flechas: la tele siempre; en el ordenador, desde que se pulsa una flecha hasta que se mueve el ratón
const conTeclado = () => modoTele() || document.documentElement.classList.contains("teclado");
if (EN_ESCRITORIO) document.documentElement.classList.add("escritorio");
if (ES_TELE) document.documentElement.classList.add("tele");

const VERSION_APP = "3";

// Clave de TMDB (carátulas, sinopsis y «Dónde ver»). No está en el código (el repositorio es público):
// la mete al compilar herramientas/preparar-web.sh en js/nucleo/claves.js. En Ajustes se puede poner otra.
const TMDB_INCLUIDA = (window.CLAVES_TVSP && window.CLAVES_TVSP.tmdb) || "";
const claveTmdb = () => localStorage.getItem("tmdb") || TMDB_INCLUIDA;

// ---------------------------------------------------------------------
// BD: guardar y leer valores por clave en el aparato (IndexedDB)
// ---------------------------------------------------------------------
const BD = (() => {
  let abierta = null;
  function abrir() {
    if (!abierta) abierta = new Promise((ok, mal) => {
      const r = indexedDB.open("tvsp", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => { r.result.onclose = () => { abierta = null; }; ok(r.result); };
      r.onerror = () => { abierta = null; mal(r.error); };
    });
    return abierta;
  }
  async function una(modo, fn) {
    const db = await abrir();
    return new Promise((ok, mal) => {
      const tx = db.transaction("kv", modo), req = fn(tx.objectStore("kv"));
      tx.oncomplete = () => ok(req && req.result);
      tx.onerror = tx.onabort = () => mal(tx.error || req?.error || new Error("No se ha podido usar el almacén"));
    });
  }
  /** iOS corta el almacén cuando la app pasa a segundo plano, y tarda un poco en volver: se abre otra vez y se reintenta. */
  async function op(modo, fn) {
    for (const espera of EN_IPHONE ? [0, 250, 1500, 4000, -1] : [0, -1]) {
      try { return await una(modo, fn); }
      catch (e) {
        if (espera < 0 || e?.name === "QuotaExceededError" || e?.name === "DataCloneError") throw e;
        abierta = null;
        await new Promise(ok => setTimeout(ok, espera));
      }
    }
  }
  const ultima = {};          // (si al reintentar ya se ha guardado algo más nuevo con ese nombre, no se pisa)
  return {
    leer: clave => op("readonly", s => s.get(clave)),
    guardar: (clave, valor) => { const n = ultima[clave] = (ultima[clave] || 0) + 1; return op("readwrite", s => n === ultima[clave] ? s.put(valor, clave) : null); },
  };
})();

/** Petición con tiempo máximo. Con "datos" es un POST con JSON. Devuelve el JSON de la respuesta. */
async function pedir(url, datos, ms = 5000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: "no-store", ...(datos ? {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(datos) } : {}) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.json();
  } catch (e) {
    throw new Error(e.name === "AbortError" ? "no responde" : e.message);
  } finally { clearTimeout(t); }
}

// ---------------------------------------------------------------------
// Texto
// ---------------------------------------------------------------------
/** "Película Ñ" -> "pelicula n": sin mayúsculas ni acentos, para buscar y comparar. */
const normalizar = t => (t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Letras que hay que cambiar para pasar de una palabra a otra (corta en cuanto pasa de "max"). */
function distancia(a, b, max) {
  let fila = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const nueva = [i];
    let menor = i;
    for (let j = 1; j <= b.length; j++) {
      nueva[j] = Math.min(fila[j] + 1, nueva[j - 1] + 1, fila[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (nueva[j] < menor) menor = nueva[j];
    }
    if (menor > max) return max + 1;
    fila = nueva;
  }
  return fila[b.length];
}

/** Para meter texto en HTML sin romperlo. */
function esc(t) {
  return String(t ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/** "La 1 HD" -> "L1" (para las tarjetas sin imagen). */
function iniciales(t) {
  return (t.split(/\s+/).filter(p => /^[\p{L}\p{N}]/u.test(p)).slice(0, 2).map(p => p[0]).join("") || "TV").toUpperCase();
}
/** Un color fijo para cada nombre (fondo de las tarjetas sin imagen). */
function colorDe(t) { let h = 0; for (const c of t) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }

/** Algo guardado en este aparato. Si está estropeado (o no es lo que tocaba), se quita y vale «defecto»: por un dato roto no se queda la app en blanco. */
function leerJSON(clave, defecto = null) {
  let v = null;
  try { v = JSON.parse(localStorage.getItem(clave)); } catch (e) { try { localStorage.removeItem(clave); } catch (e2) { /* sin almacén */ } }
  return v === null || (defecto !== null && (typeof v !== typeof defecto || Array.isArray(v) !== Array.isArray(defecto))) ? defecto : v;
}

const TIPOS = { T: "TV", D: "Deportes", P: "Películas", S: "Series" };
const extension = url => ((url || "").split("?")[0].match(/\.(\w{2,4})$/) || [, ""])[1].toLowerCase();

// ---------------------------------------------------------------------
// Horas
// ---------------------------------------------------------------------
/** 5405 -> "1:30:05" */
function tiempo(s) {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`;
}
/** Segundos desde 1970 -> "21:30" */
const hora = seg => new Date(seg * 1000).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });

/** Cuántos días faltan: 0 hoy, 1 mañana, -1 ayer. Por el calendario, no dividiendo entre 24 horas: el día que cambia la hora tiene 23 o 25. */
function diasHasta(d) { const n = x => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 864e5; return n(new Date(d)) - n(new Date()); }
/** "Hoy", "Mañana", "Ayer" o, si es otro día, con la forma que se diga. */
function nombreDia(d, forma) { return { 0: "Hoy", 1: "Mañana", "-1": "Ayer" }[diasHasta(d)] || new Date(d).toLocaleDateString("es-ES", forma); }

/** "Ahora", "Hoy 21:00", "Mañana 18:30" o "vie 19 21:00" */
function cuando(ini, fin) {
  const ahora = Date.now() / 1000;
  if (ini <= ahora && fin > ahora) return "Ahora";
  return `${nombreDia(ini * 1000, { weekday: "short", day: "numeric" })} ${hora(ini)}`;
}

// ---------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------
const $ = (sel, el = document) => el.querySelector(sel);
const app = document.getElementById("app");

/** Icono (iconos.js) del color del texto. */
function icono(nombre, extra = "") {
  const cuerpo = ICONOS[nombre] || "";
  return `<svg class="i ${extra}" viewBox="0 0 256 256" aria-hidden="true"><path d="${cuerpo}"/></svg>`;
}

/** Abre un enlace fuera de la app (YouTube…): en Android lo abre la app que toque. */
function abrirFuera(url) { if (EN_APP) location.href = url; else window.open(url, "_blank", "noopener"); }

// ---------------------------------------------------------------------
// Eventos: para que una parte se entere de lo que pasa en otra sin depender de ella.
//   Eventos.escuchar("guia", () => …)   ·   Eventos.lanzar("guia")
// Los que hay:
//   "perfil"        se ha abierto un perfil (o ha cambiado por la sincronización)
//   "sincronizado"  la sincronización ha traído cambios a este aparato
//   "catalogo"      hay lista nueva cargada
//   "guia"          hay guía de programación nueva
//   "meta"          han llegado carátulas/sinopsis nuevas
// ---------------------------------------------------------------------
const Eventos = {
  oyentes: {},
  escuchar(nombre, fn) { (this.oyentes[nombre] ||= []).push(fn); },
  lanzar(nombre, datos) {
    for (const fn of this.oyentes[nombre] || []) {
      try { fn(datos); } catch (e) { console.error(`Evento ${nombre}:`, e); }
    }
  },
};

// ---------------------------------------------------------------------
// Ajustes de este aparato (no se sincronizan: cada aparato tiene los suyos)
// ---------------------------------------------------------------------
const Ajustes = {
  valores: Object.assign({
    audio: "es", subs: "no", siguiente: true,                  // reproducción
    retroceso: true, minutos: 10, stats: false,                 // directo
    ocultarCaidos: true, caratulas: true,                       // contenido
    avisoAntes: 10, avisoAntesProgramas: 10,                    // avisos: minutos antes de un partido y de un programa (móvil y ordenador)
    resultados: true,                                           // ver cómo van los partidos (marcadores.js)
    abierto: "ocupada",                                         // canales en abierto: emisión gratuita (datos/abierto.js)
    vigilarCuenta: false,                                       // avisar si usan la cuenta fuera de casa (móvil)
    deportes: true,                                             // datos de fútbol (deportes.js, ESPN)
    avisoPartido: false, avisosGol: false, avisoFinal: false, avisoRivales: false,   // de tus equipos, en este aparato (avisos.js, Goles.java, nativo/goles.js)
    desarrollador: false,                                       // Ajustes: enseñar también lo técnico
    pantallaCompleta: true,                                     // escritorio: el vídeo se abre a pantalla completa
    menuOculto: true,                                           // tele y ordenador: el menú de la izquierda se esconde solo
    tamano: localStorage.getItem("tamano") || "normal",         // tamaño de la interfaz (tele)
  }, (a => a.avisosGol && a.avisoFinal === undefined ? { ...a, avisoFinal: true, avisoRivales: true } : a)(      // hasta la 3.17, un solo ajuste para los tres
    leerJSON("ajustes", {}))),
  poner(k, v) { this.valores[k] = v; localStorage.setItem("ajustes", JSON.stringify(this.valores)); },
};
