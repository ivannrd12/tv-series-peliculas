/* =============================================================================
   reproduccion/web.js — Reproductor dentro de la página, para cuando NO hay app
   Android (navegadores; base para la tele LG).

   Vídeo HTML5 + hls.js para los directos .m3u8 (se descarga solo si hace falta).
   Directos: se prueban las variantes HLS del canal y luego la dirección original.
   Lo que el navegador no sepa abrir (MKV, Dolby…) se avisa: en Android no pasa
   porque lo reproduce la app.
   ============================================================================= */

function crearReproductor() {
  let r = $(".reproductor");
  if (r) return r;
  r = document.createElement("div");
  r.className = "reproductor oculto";
  r.innerHTML = `<video playsinline preload="auto"></video>
    <div class="aviso" id="aviso"></div>
    <div class="controles">
      <div class="arriba">
        <button class="boton-icono" id="r-volver" title="Volver">${icono("volver")}</button>
        <div style="flex:1;min-width:0"><div class="t" id="r-titulo"></div><div class="s" id="r-sub"></div></div>
        <button class="boton-icono" id="r-fav" title="Favorito">${icono("estrella")}</button>
      </div>
      <div class="centro">
        <button id="r-ant" title="Anterior">${icono("atras10")}</button>
        <button id="r-play" class="grande">${icono("pausa")}</button>
        <button id="r-sig" title="Siguiente">${icono("adelante10")}</button>
      </div>
      <div class="abajo">
        <div class="linea-tiempo"><span id="r-pos">0:00</span><input type="range" id="r-barra" min="0" max="1000" value="0"><span id="r-dur">0:00</span></div>
        <div class="fila-botones">
          <span class="vivo oculto" id="r-vivo">EN DIRECTO</span>
          <button class="boton-icono oculto" id="r-next" title="Siguiente episodio">${icono("siguiente")}</button>
          <span style="flex:1"></span>
          <button class="boton-icono oculto" id="r-pip" title="Ventana flotante">${icono("mini")}</button>
          <button class="boton-icono" id="r-full" title="Pantalla completa">${icono("completa")}</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(r);
  const v = $("video", r), ctl = $(".controles", r);
  const mostrar = () => { ctl.classList.remove("oculto-suave"); clearTimeout(rep.ocultar);
    rep.ocultar = setTimeout(() => !v.paused && ctl.classList.add("oculto-suave"), 3500); };
  r.addEventListener("pointermove", mostrar);
  r.addEventListener("click", e => { if (e.target === ctl || e.target === v) {
    ctl.classList.contains("oculto-suave") ? mostrar() : ctl.classList.add("oculto-suave"); } });
  $("#r-volver", r).onclick = cerrarReproductor;
  // Ventana flotante (Picture in Picture), si el navegador la tiene
  if (document.pictureInPictureEnabled && !ES_TELE) $("#r-pip", r).classList.remove("oculto");
  $("#r-pip", r).onclick = () => {
    if (document.pictureInPictureElement) document.exitPictureInPicture();
    else v.requestPictureInPicture?.().catch(() => nota("Este vídeo no se puede poner en ventana flotante"));
  };
  $("#r-play", r).onclick = () => v.paused ? v.play() : v.pause();
  $("#r-ant", r).onclick = () => rep.datos?.directo ? zapear(-1) : saltar(-10);
  $("#r-sig", r).onclick = () => rep.datos?.directo ? zapear(1) : saltar(10);
  $("#r-next", r).onclick = () => rep.datos?.siguiente && reproducir(rep.datos.siguiente, -1);
  $("#r-fav", r).onclick = async () => {
    const f = Perfil.alternarFav(rep.datos.clave_fav);
    $("#r-fav", r).innerHTML = icono(f ? "estrella_llena" : "estrella");
  };
  $("#r-full", r).onclick = () => document.fullscreenElement ? document.exitFullscreen() : r.requestFullscreen?.();
  const barra = $("#r-barra", r);
  barra.addEventListener("change", () => irA(duracion() * barra.value / 1000));
  v.addEventListener("play", () => { $("#r-play", r).innerHTML = icono("pausa"); mostrar(); });
  v.addEventListener("pause", () => { $("#r-play", r).innerHTML = icono("play"); mostrar(); });
  v.addEventListener("playing", () => aviso(""));
  v.addEventListener("waiting", () => aviso("cargando"));
  v.addEventListener("timeupdate", actualizarTiempo);
  v.addEventListener("ended", () => rep.datos?.siguiente ? reproducir(rep.datos.siguiente, -1) : cerrarReproductor());
  document.addEventListener("keydown", e => {
    if (r.classList.contains("oculto")) return;
    mostrar();                                   // cualquier tecla enseña los controles
    if (e.key === " " || e.key === "Enter" || e.key === "MediaPlayPause" || e.keyCode === 179) {
      e.preventDefault(); $("#r-play", r).click(); }
    else if ((TECLAS_ATRAS.includes(e.key) || e.keyCode === 4) && !ES_TELE) { e.preventDefault(); cerrarReproductor(); }
    else if (e.key === "MediaRewind" || e.keyCode === 227) saltar(-30);
    else if (e.key === "MediaFastForward" || e.keyCode === 228) saltar(30);
    else if (e.key === "ArrowLeft") $("#r-ant", r).click();
    else if (e.key === "ArrowRight") $("#r-sig", r).click();
    else if (e.key === "ArrowUp" && rep.datos?.directo) zapear(-1);
    else if (e.key === "ArrowDown" && rep.datos?.directo) zapear(1);
    else if (e.key === "f") $("#r-full", r).click();
  });
  return r;
}

/** Muestra el reproductor con su propia entrada en el historial: Atrás lo cierra. */
function abrirCapa(r) {
  r.classList.remove("oculto"); document.documentElement.classList.add("viendo-web");
  if (conTeclado()) document.activeElement?.blur?.();
  if (!history.state?.rep) {
    history.replaceState({ ...history.state, sitio: guardarSitio() }, "");   // para volver luego al mismo sitio
    history.pushState({ rep: 1 }, "", location.href);
  }
}

function aviso(tipo, texto = "") {
  const a = $("#aviso");
  a.innerHTML = tipo === "cargando" ? `<div class="girando"></div>${esc(texto)}` : esc(texto);
}

function prepararControles(d) {
  $("#r-titulo").textContent = d.titulo;
  $("#r-sub").textContent = d.directo ? (d.ahora ? `Ahora: ${d.ahora}` + (d.despues ? `  ·  Después: ${d.despues}` : "") : d.sub) : d.sub;
  $("#r-fav").innerHTML = icono(d.fav ? "estrella_llena" : "estrella");
  $("#r-vivo").classList.toggle("oculto", !d.directo);
  $("#r-next").classList.toggle("oculto", !d.siguiente);
  $(".linea-tiempo").classList.toggle("oculto", d.directo);
  $("#r-ant").innerHTML = icono(d.directo ? "volver" : "atras10");
  $("#r-sig").innerHTML = d.directo ? `<span style="display:inline-block;transform:scaleX(-1)">${icono("volver")}</span>` : icono("adelante10");
}

async function reproducirWeb(clave, inicio = 0, canales = null) {
  const r = crearReproductor(), v = $("video", r);
  abrirCapa(r);
  if (canales) rep.canales = canales;
  const d = datosReproduccion(clave);
  if (!d) { aviso("", "⚠ No encontrado en el catálogo"); return; }
  if (inicio === -1) inicio = d.pos || 0;
  rep.datos = Object.assign(d, { clave });
  prepararControles(d);
  clearInterval(rep.guardar);
  for (const url of urlsDe(d.url, d.directo).map(u => Cuenta.completar(u))) {
    aviso("cargando", "Conectando…");
    if (await abrirFuente(v, url, d.directo)) {
      if (rep.datos?.clave !== clave) return;                    // mientras, se eligió otra cosa
      aviso("");
      if (!d.directo) {
        if (inicio > 0) v.currentTime = inicio;
        rep.guardar = setInterval(guardarProgreso, 10_000);
      }
      return;
    }
    if (rep.datos?.clave !== clave) return;
  }
  aviso("", "⚠ Este vídeo no se puede reproducir en este aparato.");
}

/** hls.js (600 KB) solo se descarga si de verdad hace falta. */
function cargarHlsJs() {
  if (window.Hls) return Promise.resolve();
  return new Promise((ok, mal) => { const sc = document.createElement("script");
    sc.src = "hls.min.js"; sc.onload = ok; sc.onerror = mal; document.head.appendChild(sc); });
}

/** Abre una dirección en el vídeo. Devuelve true si empieza a verse en unos segundos. */
async function abrirFuente(v, url, directo) {
  if (rep.hls) { rep.hls.destroy(); rep.hls = null; }
  const esHls = extension(url) === "m3u8";
  if (esHls && !v.canPlayType("application/vnd.apple.mpegurl")) {
    try { await cargarHlsJs(); } catch (e) { /* sin hls.js */ }
  }
  return new Promise(ok => {
    let hecho = false;
    const fin = bien => { if (hecho) return; hecho = true; clearTimeout(t);
      v.removeEventListener("playing", si); v.removeEventListener("error", no); ok(bien); };
    const si = () => fin(true), no = () => fin(false);
    const t = setTimeout(() => fin(false), 12_000);
    v.addEventListener("playing", si); v.addEventListener("error", no);
    if (esHls && window.Hls?.isSupported()) {
      // Pelis: hasta 2,5 min por delante para aguantar bajones de la Wi‑Fi; directo: corto, cerca del directo
      rep.hls = new Hls(directo ? { liveSyncDurationCount: 2, maxBufferLength: 30 }
        : { maxBufferLength: 150, maxMaxBufferLength: 300, backBufferLength: 30 });
      let fallos = 0;
      rep.hls.on(Hls.Events.ERROR, (_e, x) => {
        if (!x.fatal) return;
        if (++fallos <= 5 && x.type === Hls.ErrorTypes.NETWORK_ERROR) { aviso("cargando", "Reconectando…"); setTimeout(() => rep.hls?.startLoad(), 1500); }
        else if (fallos <= 5 && x.type === Hls.ErrorTypes.MEDIA_ERROR) rep.hls.recoverMediaError();
        else fin(false);
      });
      rep.hls.on(Hls.Events.FRAG_BUFFERED, () => { if (fallos) { fallos = 0; aviso(""); } });
      rep.hls.loadSource(url); rep.hls.attachMedia(v);
    } else v.src = url;
    v.play().catch(() => {});
  });
}

const posActual = () => $(".reproductor video")?.currentTime || 0;
const duracion = () => $(".reproductor video")?.duration || 0;

function actualizarTiempo() {
  const d = rep.datos; if (!d || d.directo) return;
  const pos = posActual(), dur = duracion();
  if (!isFinite(dur)) return;
  $("#r-pos").textContent = tiempo(pos);
  $("#r-dur").textContent = tiempo(dur);
  const barra = $("#r-barra");
  if (dur && document.activeElement !== barra) barra.value = Math.round(1000 * pos / dur);
}

function irA(segundos) {
  const v = $(".reproductor video");
  if (!rep.datos || rep.datos.directo) return;
  v.currentTime = Math.max(0, Math.min(segundos, (v.duration || segundos) - 2));
}
const saltar = s => irA(posActual() + s);

function zapear(paso) {
  const lista = rep.canales, actual = rep.datos?.clave;
  if (!lista.length) return;
  reproducir(lista[(lista.indexOf(actual) + paso + lista.length) % lista.length], 0);
}

function guardarProgreso() {
  const d = rep.datos, dur = duracion();
  if (!d || d.directo || !dur || !isFinite(dur) || posActual() < 1) return;
  Perfil.guardarProgreso(d.clave, posActual(), dur);
}

function cerrarReproductor() {
  const r = $(".reproductor"); if (!r) return;
  guardarProgreso();
  clearInterval(rep.guardar);
  const v = $("video", r); v.pause();
  if (rep.hls) { rep.hls.destroy(); rep.hls = null; }
  v.removeAttribute("src"); v.load();
  r.classList.add("oculto"); document.documentElement.classList.remove("viendo-web");
  if (document.fullscreenElement) document.exitFullscreen();
  if (history.state?.rep) { history.back(); return; }   // quita su entrada (repinta en popstate)
  repintarSinMover();
}
window.addEventListener("pagehide", guardarProgreso);
