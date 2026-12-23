/* =============================================================================
   pantallas/buscar.js — Extras de la búsqueda: buscar con la voz, «Con <actor>»
   y «Dónde ver». (El buscador en sí está en comun.js → marco; filtrar, en Catalogo.)
   ============================================================================= */

// ---------------------------------------------------------------------
// Buscar con la voz (botón del micrófono en el buscador)
//   App Android (tele y móviles): el reconocimiento de voz de Google, a través de la app.
//   Navegador (tele LG…): el reconocimiento de voz del propio navegador, si lo tiene.
// Lo que se oye se escribe en el buscador como si se hubiera tecleado: en Inicio busca
// en todo, en cada sección en esa sección y en la Guía busca programas ("Betis").
// ---------------------------------------------------------------------
const ReconocimientoWeb = window.SpeechRecognition || window.webkitSpeechRecognition;

// (la app de escritorio no trae reconocimiento de voz: sin micrófono)
const HAY_VOZ = EN_APP ? !!Nativo.voz : !!ReconocimientoWeb;

function escucharVoz() {
  if (EN_APP) return Nativo.voz();                    // al terminar, Android llama a alOirVoz
  const r = new ReconocimientoWeb();
  r.lang = "es-ES";
  r.interimResults = false;
  r.onresult = e => window.alOirVoz(e.results[0][0].transcript);
  r.onerror = () => nota("No te he entendido. Prueba otra vez.");
  r.start();
  nota("Te escucho…");
}

window.alOirVoz = texto => {
  const q = $("#q");
  if (!q || !texto) return;
  q.value = texto.trim();
  q.dispatchEvent(new Event("input"));                // la misma búsqueda que al escribir
};

// ---------------------------------------------------------------------
// Al buscar, además de tu lista: «Con <actor>» (lo suyo que hay en tu lista) y
// «Dónde ver» (en qué plataformas legales está en España, aunque no esté en tu lista).
// Los datos los da Donde (datos/tmdb.js).
// ---------------------------------------------------------------------
/** Buscar un actor o director: "Brad Pitt" -> sus pelis y series que están en TU lista. */
async function pintarPersona(texto) {
  let r;
  try { r = await Donde.persona(texto); } catch (e) { return; }
  const caja = $("#persona");
  if (!r || !r.items.length || estado.q !== texto || !caja) return;
  const vistas = r.items.map(i => vista(i));
  caja.innerHTML = `<div class="fila-titulo">${icono("buscar")} Con ${esc(r.nombre)} <small class="nota-fila">${r.oficio} · en tu lista</small></div>
    <div class="carril"><div class="fila">${vistas.map(tarjeta).join("")}</div></div>`;
  activarTarjetas(caja, vistas); flechasEnFilas(caja);
}


/** Fila "Dónde ver «…»" al principio de los resultados de búsqueda. */
async function pintarDonde(texto) {
  const caja = $("#donde");
  if (!caja || !claveTmdb() || texto.trim().length < 3) return;
  pintarPersona(texto);
  let lista;
  try { lista = await Donde.buscar(texto); } catch (e) { return; }   // sin internet: no se enseña nada
  if (!lista.length || estado.q !== texto || !document.contains(caja)) return;
  caja.innerHTML = `<div class="fila-titulo">${icono("buscar")} Dónde ver «${esc(texto)}» <small class="nota-fila">también lo que no está en tu lista</small></div>
    <div class="carril"><div class="fila donde">${lista.map((x, i) => `<button class="donde-item" data-i="${i}">
      ${x.poster_path ? `<img src="https://image.tmdb.org/t/p/w185${x.poster_path}" alt="" loading="lazy">` : `<div class="sin-poster">${esc(iniciales(x.title || x.name))}</div>`}
      <b>${esc(x.title || x.name)}</b><small>${esc(((x.release_date || x.first_air_date || "").slice(0, 4)))} · ${x.media_type === "tv" ? "Serie" : "Película"}</small>
    </button>`).join("")}</div></div><div id="donde-detalle"></div>`;
  caja.querySelectorAll(".donde-item").forEach(b => b.onclick = () => verDonde(lista[+b.dataset.i]));
}

/** Detalle: en qué plataformas está (y si además está en tu lista). */
async function verDonde(x) {
  const det = $("#donde-detalle");
  const titulo = x.title || x.name, tipo = x.media_type;
  det.innerHTML = `<div class="donde-detalle"><div class="girando"></div></div>`;
  let p;
  try { p = await Donde.plataformas(tipo, x.id); } catch (e) { det.innerHTML = ""; return nota("No se pudo consultar. ¿Hay internet?"); }
  const grupos = [["flatrate", "Incluida en la suscripción"], ["free", "Gratis"], ["ads", "Gratis con anuncios"],
                  ["rent", "Alquiler"], ["buy", "Compra"]];
  const filas = grupos.filter(([k]) => p[k]?.length).map(([k, nombre]) => `<div class="donde-grupo"><span>${nombre}</span>
    <div class="logos">${p[k].map(pr => `<span class="plataforma">${pr.logo_path ? `<img src="https://image.tmdb.org/t/p/w92${pr.logo_path}" alt="">` : ""}${esc(pr.provider_name)}</span>`).join("")}</div></div>`).join("");
  // ¿Está también en tu lista?
  const n = normalizar(titulo), anio = (x.release_date || x.first_air_date || "").slice(0, 4);
  const enLista = Catalogo.items.find(i => i.t === (tipo === "tv" ? "Series" : "Películas")
    && normalizar(i.n).replace(/\s*\(\d{4}\)\s*$/, "") === n && (!anio || !i.a || String(i.a) === anio));
  det.innerHTML = `<div class="donde-detalle"><h3>${esc(titulo)} ${anio ? `<small>(${anio})</small>` : ""}</h3>
    ${enLista ? `<button class="boton principal" id="en-lista">${icono("play")}Está en tu lista</button>` : ""}
    ${filas || `<p class="datos">No está en ninguna plataforma en España ahora mismo${enLista ? "" : " (ni en tu lista)"}.</p>`}
    <p class="fuente">Datos de plataformas: JustWatch, a través de TMDB.</p></div>`;
  if (enLista) $("#en-lista").onclick = () => ir("#/ficha/" + encodeURIComponent(enLista.c));
  det.scrollIntoView({ block: "nearest", behavior: "smooth" });
}
