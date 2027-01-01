/* =============================================================================
   pantallas/transmitir.js — Ver en una tele SIN Telón lo que se elige en el móvil.

   Lo lleva el móvil (en Android, Emisor.java): pide el vídeo al proveedor una sola vez y se lo pasa a la tele por la Wi‑Fi, también con la pantalla
   apagada. Aquí: empezar (Transmitir.poner), la barrita que sale encima del menú mientras dura y la ventanita para manejarlo.
   Cómo va lo dice la app en alEmision: { activa, que: abriendo|cargando|viendo|pausa|fin|fuera|parada|error, texto, tele, clave, titulo, sub,
   directo, pos, dura, volumen, audios, audio }.
   Las teles y los ordenadores con Telón no pasan por aquí: se les dice qué poner y lo piden ellos (enviarATele, en teles.js).
   ============================================================================= */
const Transmitir = {
  estado: null,
  ahora() { return this.estado?.activa ? this.estado : null; },

  /** Poner algo en esa tele. inicio: segundos (-1: donde se dejó). */
  async poner(clave, inicio, t) {
    const d = datosReproduccion(clave);
    if (!d) return;
    if (inicio === -1) inicio = d.pos || 0;
    const bajada = enElAparato(clave), aparte = Fuentes.aparte(clave);
    if (!bajada && !aparte && !this.ahora() && !(await permitirConexion(clave))) return;
    const { urls, gratis, gi = -1 } = bajada ? { urls: [bajada], gratis: true } : d.directo ? Abierto.urlsCanal(clave, d.url, false) : { urls: urlsDe(d.url, false), gratis: aparte };
    const x = Catalogo.episodios.get(clave), img = Catalogo.imagen((x ? x.serie : Catalogo.porClave.get(clave))?.l);
    const sub = d.directo ? "" : capituloCorto(d.sub || "");
    this.puesto = { clave, siguiente: d.siguiente, titulo: d.titulo, sub, gratis: !!gratis && gi < 0 };
    this.estado = { activa: true, que: "abriendo", tele: t.nombre, clave, titulo: d.titulo, sub, directo: d.directo, pos: inicio, dura: -1, audios: [], texto: "" };
    if (!this.puesto.gratis) Conexion.avisarViendo(sub ? `${d.titulo} · ${sub.split(", ")[0]}` : d.titulo);
    this.pintar(); if (!$(".dialogo-capa")) this.abrir();
    Nativo.emitir(JSON.stringify({ tele: t, clave, titulo: d.titulo, sub, imagen: /^http/.test(img || "") ? img : "", urls, gi, libre: !!gratis, directo: d.directo, inicio,
      idioma: Ajustes.valores.audio === "orig" ? "" : Ajustes.valores.audio, soltado: gratis ? 0 : Conexion.soltada(), casa: gratis ? [] : Conexion.puntos() }));
  },
  orden(o, v = 0) { Nativo.emisionOrden(o, v); },

  recibir(e) {
    const antes = this.estado; this.estado = e;
    if (e.que === "fin" && e.activa) {                              // un capítulo que se acaba: el siguiente, si está puesto así en Ajustes
      const s = this.puesto?.clave === e.clave && this.puesto.siguiente, t = s && Ajustes.valores.siguiente && Teles.lista.find(x => x.nombre === e.tele);
      if (t && !this._sig) { this._sig = true; setTimeout(() => { this._sig = false; }, 9000); this.poner(s, 0, t); return; }
    }
    if (!e.activa) {
      this.estado = null; if (Conexion.viendoAqui && !this.puesto?.gratis) Conexion.avisarViendo(""); this.puesto = null;
      if ($(".tr-control")) cerrarDialogo();
      if (e.que === "error" || e.que === "fuera") nota(e.texto || "Se ha dejado de transmitir", 7000);
      publicarSeguirViendo(); if (antes?.activa && !$(".dialogo-capa")) repintarSinMover();
    } else if (e.que !== "abriendo" && !!e.cuenta !== Conexion.viendoAqui) Conexion.avisarViendo(e.cuenta ? this.nombre(e) : "");      // (se mandó desde el reproductor, o ha acabado en la emisión gratuita)
    if (e.activa && e.que === "viendo" && antes?.que !== "viendo" && antes?.que !== "pausa") this.bateria();
    this.pintar();
  },

  /** La primera vez que se ve: que Android no lo pare con la pantalla apagada. */
  bateria() {
    const b = Nativo.bateria?.() || "bien";
    if (b === "bien" || localStorage.getItem("aviso-bateria")) return;
    localStorage.setItem("aviso-bateria", "1");
    setTimeout(() => abrirDialogo(`<h3>Que no se corte con la pantalla apagada</h3>
      <p>El móvil le está pasando el vídeo a la tele. ${b === "xiaomi" ? "Los Xiaomi paran las apps que trabajan con la pantalla apagada: pulsa «Abrir el ajuste» y elige <b>«Sin restricciones»</b>." : "Para ahorrar batería, Android puede pararlo cuando apagues la pantalla: pulsa «Abrir el ajuste» y permite que Telón siga."}</p>
      <p class="nota-menu">Solo hace falta una vez. Si no lo cambias, funciona igual mientras la pantalla esté encendida.</p>
      <div class="dlg-botones"><button class="boton" data-no>Ahora no</button><button class="boton primario" data-si>Abrir el ajuste</button></div>`,
      dlg => { dlg.querySelector("[data-no]").onclick = () => cerrarDialogo(); dlg.querySelector("[data-si]").onclick = async () => { await cerrarDialogo(); Nativo.abrirBateria(); }; }, "[data-si]"), 1500);
  },

  // ------------------------------------------------------------------ la barrita y la ventanita
  dice(e) { return e.texto || { abriendo: "Preparándolo en el móvil…", cargando: e.visto ? `Cargando en ${e.tele}…` : `Conectando con ${e.tele}…`, viendo: `Viéndose en ${e.tele}`, pausa: `En pausa en ${e.tele}`, fin: "Se ha acabado" }[e.que] || ""; },
  reloj(s) { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, d = n => String(n).padStart(2, "0"); return h ? `${h}:${d(m)}:${d(s % 60)}` : `${m}:${d(s % 60)}`; },
  /** "es" → "Español" (si ya viene con su nombre, tal cual). */
  idioma(a) { if (!/^[a-z]{2,3}(-\w+)?$/i.test(a || "")) return a || ""; if (a === "und") return ""; try { const n = new Intl.DisplayNames(["es"], { type: "language" }).of(a); return n && n !== a ? n[0].toUpperCase() + n.slice(1) : ""; } catch (e) { return ""; } },
  nombre: e => e.titulo + (e.sub ? ` · ${e.sub.split(", ")[0]}` : ""),
  pintar() {
    const e = this.ahora(), caja = $("#transmitiendo");
    if (caja) {
      caja.hidden = !e;
      if (e) {
        if (!caja.firstChild) {
          caja.innerHTML = `<button class="tr-que">${icono("transmitir")}<span><b></b><small></small></span></button><button class="boton-icono tr-play"></button><button class="boton-icono tr-fin" aria-label="Dejar de transmitir">${icono("cerrar")}</button><i class="tr-va"></i>`;
          caja.querySelector(".tr-que").onclick = () => this.abrir(); caja.querySelector(".tr-fin").onclick = () => this.orden("parar");
          caja.querySelector(".tr-play").onclick = () => this.pausa();
        }
        const pon = (s, x) => { const el = caja.querySelector(s); if (el.textContent !== x) el.textContent = x; };
        pon("b", this.nombre(e)); pon("small", this.dice(e)); this.boton(caja.querySelector(".tr-play"), e);
        caja.querySelector(".tr-va").style.transform = `scaleX(${!e.directo && e.dura > 0 ? Math.min(1, e.pos / e.dura) : 0})`;
      } else caja.innerHTML = "";
    }
    const v = $(".tr-control"); if (v && e) this.pintarControl(v, e);
  },
  boton(b, e) {
    const quieto = e.que === "pausa", se = quieto || e.que === "viendo", clase = se ? quieto ? "play" : "pausa" : "espera";
    if (b.dataset.es === clase) return;
    b.dataset.es = clase; b.disabled = !se; b.innerHTML = se ? icono(clase) : `<span class="girando mini"></span>`; b.setAttribute("aria-label", quieto ? "Seguir" : "Pausa");
  },
  pausa() { const e = this.ahora(); if (e) this.orden(e.que === "pausa" ? "seguir" : "pausa"); },
  abrir() {
    const e = this.ahora(); if (!e) return;
    abrirDialogo(`<h3 class="tr-t"></h3><p class="tr-s" role="status"></p>
      <div class="linea-tiempo tr-linea"><span class="tr-pos"></span><input type="range" min="0" max="1000" value="0" aria-label="Por dónde va"><span class="tr-dura"></span></div>
      <div class="tr-botones"><button class="boton-icono" data-mas="-10" aria-label="10 segundos atrás">${icono("atras10")}<small>−10 s</small></button><button class="boton-icono tr-play tr-grande"></button><button class="boton-icono" data-mas="10" aria-label="10 segundos adelante">${icono("adelante10")}<small>+10 s</small></button></div>
      <label class="tr-vol">${icono("volumen")}<input type="range" min="0" max="100" value="50" aria-label="Volumen de la tele"></label>
      <div class="chips tr-audios"></div>
      <p class="nota-menu">Puedes apagar la pantalla o usar otras apps. Deja el móvil en esta Wi‑Fi: es quien le pasa el vídeo a la tele.</p>
      <div class="dlg-botones"><button class="boton" data-fin>Dejar de transmitir</button><button class="boton primario" data-no>Cerrar</button></div>`, dlg => {
      const linea = dlg.querySelector(".tr-linea input"), vol = dlg.querySelector(".tr-vol input");
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo(); dlg.querySelector("[data-fin]").onclick = () => this.orden("parar");
      dlg.querySelector(".tr-play").onclick = () => this.pausa();
      dlg.querySelectorAll("[data-mas]").forEach(b => b.onclick = () => this.orden("mas", +b.dataset.mas));
      linea.oninput = () => { this.moviendo = Date.now(); dlg.querySelector(".tr-pos").textContent = this.reloj(linea.value / 1000 * this.estado.dura); };
      linea.onchange = () => { this.moviendo = Date.now(); this.orden("ir", linea.value / 1000 * this.estado.dura); };
      vol.oninput = () => { this.subiendo = Date.now(); clearTimeout(this._vol); this._vol = setTimeout(() => this.orden("vol", +vol.value), 120); };
      this.pintarControl(dlg, e);
    }, "[data-no]", "tr-control");
  },
  pintarControl(v, e) {
    const pon = (s, x) => { const el = v.querySelector(s); if (el.textContent !== x) el.textContent = x; };
    pon(".tr-t", e.titulo + (e.sub ? ` · ${e.sub}` : "")); pon(".tr-s", this.dice(e));
    const saltar = !e.directo && e.dura > 0, linea = v.querySelector(".tr-linea"); linea.hidden = !saltar; v.querySelectorAll("[data-mas]").forEach(b => b.hidden = !saltar);
    if (saltar && !(Date.now() - (this.moviendo || 0) < 2500)) { linea.querySelector("input").value = e.pos / e.dura * 1000; pon(".tr-pos", this.reloj(e.pos)); }
    if (saltar) pon(".tr-dura", this.reloj(e.dura));
    v.querySelectorAll(".tr-play").forEach(b => this.boton(b, e));
    const vol = v.querySelector(".tr-vol"); vol.hidden = !(e.volumen >= 0); if (!(Date.now() - (this.subiendo || 0) < 2500)) vol.querySelector("input").value = e.volumen;
    // Los idiomas que trae (si hay más de uno)
    const l = v.querySelector(".tr-audios"), firma = JSON.stringify([e.audios, e.audio]);
    if (l.dataset.es !== firma) {
      l.dataset.es = firma; l.hidden = !(e.audios?.length > 1);
      l.innerHTML = l.hidden ? "" : e.audios.map((a, i) => `<button class="chip ${i === e.audio ? "activo" : ""}" data-a="${i}">${esc(this.idioma(a) || `Audio ${i + 1}`)}</button>`).join("");
      l.querySelectorAll("[data-a]").forEach(b => b.onclick = () => this.orden("audio", +b.dataset.a));
    }
  },
};
window.alEmision = e => Transmitir.recibir(e);
