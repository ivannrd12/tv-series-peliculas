/* =============================================================================
   datos/imagenes.js — Imágenes al tamaño justo y colores sacados de ellas.

   Img      pide cada imagen al tamaño en que se va a ver: las listas traen carátulas de 300 px
            y TMDB las tiene de 500; los fondos, a 1920 si la pantalla lo es. Nunca se enseña una
            más grande de lo que es: lo que ocupa toda la pantalla se baja antes (traer) y, si no
            hay una a su medida, se deja el cartel enmarcado (enmarcar).
   Color    el color principal de una imagen (carátula, logo de canal), para teñir la pantalla y
            los bloques. Se calcula una vez en una copia de 24×24 y se recuerda.
   ============================================================================= */

const Img = {
  RE_TMDB: /^(https?:\/\/image\.tmdb\.org\/t\/p\/)[^/]+(\/.+)$/,
  /** Píxeles de verdad que caben a lo ancho (la tele dibuja a 1280 pero suele ser 1920 o 3840). */
  ancho: () => Math.max(innerWidth, ES_TELE ? 1280 : 0) * Math.min(3, devicePixelRatio || 1),
  get CARTEL() { return (devicePixelRatio || 1) >= 1.5 || innerWidth >= 1500 ? "w500" : "w342"; },
  get FONDO() { return this.ancho() > 2400 && !ES_TELE ? "original" : this.ancho() > 1280 ? "w1920_and_h1080_bestv2" : this.ancho() > 780 ? "w1280" : "w780"; },

  /** Ruta de TMDB ("/x.jpg"), "~/x.jpg", una dirección de TMDB de cualquier tamaño, o cualquier otra (se deja como está). */
  tmdb(l, tam) {
    if (!l) return "";
    if (l[0] === "~") l = l.slice(1);
    if (l[0] === "/" && l[1] !== "/") return `https://image.tmdb.org/t/p/${tam}${l}`;
    const m = this.RE_TMDB.exec(l);
    return m ? `https://image.tmdb.org/t/p/${tam}${m[2]}` : /^\w+\.jpg$/.test(l) ? `https://image.tmdb.org/t/p/${tam}/${l}` : l;
  },
  cartel(l) { return this.tmdb(l, this.CARTEL); },
  fondo(l) { return this.tmdb(l, this.FONDO); },
  mini(l) { return this.tmdb(l, "w92"); },
  /** El cartel que hace falta para enseñarlo así de ancho (px de la página). */
  aAncho(l, px) { const n = px * Math.min(3, devicePixelRatio || 1) * .94; return this.tmdb(l, n <= 342 ? "w342" : n <= 500 ? "w500" : "w780"); },
  /** Un cartel sin letras a todo lo ancho de un móvil: [el bueno, otro por si acaso]. */
  alto(l) { return this.ancho() > 860 ? [this.tmdb(l, "w1280"), this.tmdb(l, "w780")] : [this.tmdb(l, "w780")]; },

  /** Baja una imagen sin enseñarla. Se cumple con la primera de la lista que cargue (ya lista para pintarse de golpe), o "". */
  async traer(...l) {
    for (const src of l) if (src) {
      if (this.vistas.has(src)) return src;
      const i = new Image(); i.src = src;
      const bien = await (i.decode ? i.decode().then(() => true, () => i.complete && i.naturalWidth > 0) : new Promise(ok => { i.onload = () => ok(true); i.onerror = () => ok(false); }));
      if (bien) { this.vistas.add(src); return src; }
    }
    return "";
  },
  /** Un cartel de otra lista puede ser pequeño: enmarcado, como mucho a su tamaño. */
  enmarcar(i) {
    if (!i.naturalHeight) return;
    if (i.offsetWidth > i.naturalWidth && i.closest(".poster-d")) i.classList.add("chico");
    i.style.maxHeight = i.naturalHeight + "px";
  },

  /** Las que ya se han visto salen de golpe; las nuevas, con un fundido (así repintar no parpadea). */
  vistas: new Set(),
  html(src, clase = "", extra = "") {
    if (!src) return "";
    return `<img class="${clase} ${this.vistas.has(src) ? "ok" : ""}" src="${esc(src)}" alt="" decoding="async" draggable="false" onload="Img.lista(this)" onerror="Img.fallo(this)" ${extra}>`;
  },
  /** Sitios que dejan leer sus imágenes (hace falta para sacar el color del logo sin descargarlo dos veces). */
  CORS: /^https:\/\/(raw\.githubusercontent\.com|image\.tmdb\.org)\//,
  /** El logo de un canal: en blanco si es de un solo color que se perdería sobre su bloque (como el rojo de Cuatro sobre rojo). */
  logo(l, clase = "logo", extra = "") {
    return this.html(l, `${clase} ${Color.enBlanco(l) ? "en-blanco" : ""}`, `loading="lazy" ${this.CORS.test(l) ? `crossorigin="anonymous"` : ""} ${extra}`);
  },
  lista(i) {
    const src = i.getAttribute("src"); this.vistas.add(src);
    if (i.classList.contains("logo") && i.crossOrigin && !Color.sabe(src)) {
      const c = Color.bloque(Color.deImagen(i)), t = i.closest("[data-tinte]");
      if (t) { t.removeAttribute("data-tinte"); if (c) t.style.setProperty("--c", c); }
      i.classList.toggle("en-blanco", Color.enBlanco(src));
    }
    if (i.classList.contains("suelto")) this.enmarcar(i);
    i.classList.add("ok");
  },
  /** No carga: se quita y se enseña lo que hubiera debajo (en un cartel, el nombre en letras). */
  fallo(i) {
    if (i.dataset.otraSrc) { const s = i.dataset.otraSrc; delete i.dataset.otraSrc; i.src = s; return; }       // (de ese tamaño no la hay: la de siempre)
    if (i.hasAttribute("crossorigin") && !i.dataset.otra) { i.dataset.otra = 1; i.removeAttribute("crossorigin"); i.src = i.src; return; } const caja = i.parentElement, t = caja?.closest(".cartel");
    caja?.classList.add("sin-imagen"); i.remove();
    if (t && !caja.querySelector(".marca")) caja.insertAdjacentHTML("afterbegin", cartelLetras({ n: t.getAttribute("aria-label"), a: t.dataset.a })); },
};

const Color = {
  _mem: (() => { try { return JSON.parse(localStorage.getItem("colores") || "{}"); } catch (e) { return {}; } })(),
  _pidiendo: new Map(),
  /** Tonos de reserva, elegidos para que el blanco se lea siempre encima. */
  RESERVA: ["#7a1f2b", "#1d4e6b", "#5b2a86", "#1f5c46", "#7a4312", "#2b3f8c", "#6b1f5c", "#3f5a17", "#0f5e66", "#7a2f14"],
  deNombre(n) { return this.RESERVA[colorDe(String(n || "")) % this.RESERVA.length]; },

  // Lo recordado es "#rrggbb", con un * detrás si el logo hay que ponerlo en blanco
  sabido(url) { return (this._mem[this.clave(url)] || "").slice(0, 7); },
  enBlanco(url) { return (this._mem[this.clave(url)] || "").endsWith("*"); },
  clave: url => String(url || "").replace(/^https?:\/\//, "").replace(/\/t\/p\/[^/]+/, "").slice(-60),

  sabe(url) { return this.clave(url) in this._mem; },
  /** El de una que ya está en pantalla. */
  deImagen(i) { let c = ""; try { c = this.leer(i); } catch (e) { return ""; } this.recordar(this.clave(i.getAttribute("src")), c); return c.slice(0, 7); },

  /** El color de una imagen: "#rrggbb" (o "" si es gris, blanca o no se puede leer). */
  de(url) {
    if (!url) return Promise.resolve("");
    const k = this.clave(url);
    if (k in this._mem) return Promise.resolve(this.sabido(url));
    if (!this._pidiendo.has(k)) this._pidiendo.set(k, new Promise(ok => {
      const i = new Image();
      i.crossOrigin = "anonymous"; i.decoding = "async";
      const fin = c => { this._pidiendo.delete(k); ok(c); };
      i.onload = () => { let c = ""; try { c = this.leer(i); } catch (e) { return fin(""); } this.recordar(k, c); fin(c.slice(0, 7)); };
      i.onerror = () => fin("");
      i.src = Img.mini(url);
    }));
    return this._pidiendo.get(k);
  },
  recordar(k, c) {
    this._mem[k] = c; clearTimeout(this._t);
    this._t = setTimeout(() => { const e = Object.entries(this._mem); try { localStorage.setItem("colores", JSON.stringify(Object.fromEntries(e.slice(-900)))); } catch (x) { /* sin sitio: solo en memoria */ } }, 1500);
  },
  leer(img) {
    const N = 24, t = this._lienzo ||= Object.assign(document.createElement("canvas"), { width: N, height: N }), x = t.getContext("2d", { willReadFrequently: true });
    x.clearRect(0, 0, N, N); x.drawImage(img, 0, 0, N, N);
    const d = x.getImageData(0, 0, N, N).data, tonos = new Map();
    let pintados = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      pintados++;
      const [r, g, b] = [d[i], d[i + 1], d[i + 2]], mx = Math.max(r, g, b), mn = Math.min(r, g, b), s = mx - mn;
      if (s < 28 || mx < 36) continue;                                       // gris, blanco o casi negro: no cuenta
      const h = mx === r ? ((g - b) / s + 6) % 6 : mx === g ? (b - r) / s + 2 : (r - g) / s + 4, k = Math.round(h * 4) % 24;
      const v = tonos.get(k) || [0, 0, 0, 0]; v[0] += s; v[1] += r * s; v[2] += g * s; v[3] += b * s; tonos.set(k, v);
    }
    const m = [...tonos.values()].sort((a, b) => b[0] - a[0])[0];
    if (!m || m[0] <= 220) return "";
    const c = this.hex(m[1] / m[0], m[2] / m[0], m[3] / m[0]);
    // ¿Es de un solo color, sin fondo propio, y no se distingue de su bloque?
    // (se cuentan los píxeles casi iguales a ese color: una letra blanca dentro de un círculo rosa ya no lo es, y en blanco sería una mancha)
    const [r0, g0, b0] = this.rgb(c); let suyos = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] >= 128 && Math.hypot(d[i] - r0, d[i + 1] - g0, d[i + 2] - b0) < 46) suyos++;
    const liso = suyos >= pintados * .92 && pintados < N * N * .8;
    return c + (liso && this.contraste(c, this.bloque(c)) < 3.6 ? "*" : "");
  },
  /** Contraste entre dos colores como lo mide la norma de accesibilidad (1 a 21). */
  contraste(a, b) {
    const l = h => { const [r, g, z] = this.rgb(h).map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * z; };
    const [x, y] = [l(a), l(b)].sort((p, q) => q - p); return (x + .05) / (y + .05);
  },
  /** Fondo para un logo de ese color: el mismo tono, pero lejos del del logo para que se distinga encima (y con texto blanco se lea). */
  bloque(h) { const l = this.luz(h); return !h ? "" : this.tono(h, l < .15 ? .3 : Math.min(.24, l * .5)); },
  luz(h) { if (!/^#[0-9a-f]{6}$/i.test(h || "")) return 0; const c = this.rgb(h); return (c[0] * .3 + c[1] * .59 + c[2] * .11) / 255; },
  hex: (...c) => "#" + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join(""),
  rgb: h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)),
  /** Oscurecido (o aclarado) hasta una luz fija, sin perder el tono: con blanco encima se lee siempre. luz 0..1. */
  tono(h, luz = .3) {
    if (!/^#[0-9a-f]{6}$/i.test(h || "")) return "";
    const c = this.rgb(h), l = (c[0] * .3 + c[1] * .59 + c[2] * .11) / 255 || .01, k = luz / l;
    return this.hex(...c.map(v => k <= 1 ? v * k : 255 - (255 - v) * Math.max(0, (1 - luz) / (1 - l || .01))));
  },
};
