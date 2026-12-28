/* =============================================================================
   nativo/conducto.js — De aquí lee mpv todo lo que se ve: UNA sola conexión con el servidor, siempre controlada por la app.

   Si mpv pide el vídeo directamente, cada salto es otra conexión, y abre la nueva antes de cerrar la anterior. En una película con
   el sonido guardado aparte son miles, varias a la vez: el servidor las rechaza (o bloquea la cuenta) y el vídeo no se abre o se
   para. Además se reconecta por su cuenta, sin que la app lo sepa. Aquí, en un servidor pequeño dentro de la app y solo para ella:
     · con el proveedor hay una conexión, y no se abre otra hasta que esa está cerrada de verdad (turno.js);
     · Peli: se guarda por adelantado y mpv lee de lo guardado. Un salto a algo que ya se tiene no toca la conexión, y si va y viene
       entre dos sitios, se adelantan los dos. Lo mismo que Intermediario.swift en el iPhone;
     · Canal: lo que llega pasa a mpv según llega;
     · si el servidor corta, se vuelve a pedir desde el mismo sitio, sin que mpv se entere;
     · se sabe siempre qué ha contestado el servidor, y se le puede explicar a quien está viendo;
     · al cerrar, la conexión se suelta al momento, tarde mpv lo que tarde.
   ============================================================================= */
const net = require("net");
const http = require("http");
const https = require("https");
const os = require("os");
const crypto = require("crypto");
const path = require("path");
const turno = require("./turno");
const { error: queError } = require("./mirainicio");
const { causaHttp } = require("./fallopeli");

const AGENTE = "VLC/3.0.20 LibVLC/3.0.20";
const MB = 1_000_000, BLOQUE = 262_144;

// ---------------------------------------------------------------- una petición al servidor

/** Una petición, siguiendo las redirecciones (cada una se cierra antes de pedir la siguiente).
 *  al: { respuesta(codigo, cabeceras, url) → ¿sigue?, datos(trozo), fin({ http, error }) }. tope: sin noticias en ese tiempo, se da por perdida. */
class Enlace {
  constructor(url, { desde = null, tope = 12_000, al }) {
    Object.assign(this, { desde, tope, al, vivo: true, parada: false, ultimo: Date.now() });
    this.vigia = setInterval(() => { if (!this.parada && Date.now() - this.ultimo > this.tope) this.acabar({ error: "tiempo" }); }, 250);
    this.pedir(url, 0);
  }
  pedir(url, n) {
    let u; try { u = new URL(url); } catch (e) { return setImmediate(() => this.acabar({ error: "red" })); }
    const r = this.req = (u.protocol === "https:" ? https : http).request(u, { agent: false, rejectUnauthorized: false,          // (como mpv: muchos proveedores tienen mal el certificado)
      headers: { "User-Agent": AGENTE, Accept: "*/*", "Accept-Encoding": "identity", Connection: "close", ...(this.desde === null ? {} : { Range: `bytes=${this.desde}-` }) } });
    this.cerrado = new Promise(ok => { let s = null; r.on("socket", x => { s = x; x.setNoDelay(true); x.on("close", ok); }); r.on("close", () => { if (!s || s.destroyed) ok(); }); });
    r.on("error", e => this.acabar({ error: queError(e) }));
    r.on("response", x => {
      this.ultimo = Date.now();
      if (Math.floor(x.statusCode / 100) === 3 && x.headers.location && n < 6 && this.vivo) {
        let va; try { va = new URL(x.headers.location, u).href; } catch (e) { return this.acabar({ error: "red" }); }
        this.req = null; r.destroy();
        return this.cerrado.then(() => { if (this.vivo) this.pedir(va, n + 1); });
      }
      if (!this.vivo || !this.al.respuesta(x.statusCode, x.headers, u.href)) return this.acabar({ http: x.statusCode });
      this.res = x;
      if (this.parada) x.pause();
      x.on("data", d => { if (!this.vivo) return; this.ultimo = Date.now(); this.al.datos(d); });
      x.on("end", () => this.acabar({ entero: x.complete }));
      x.on("error", () => this.acabar({ error: "corta" }));
      x.on("close", () => this.acabar({ error: "corta" }));
    });
    r.end();
  }
  parar() { this.parada = true; this.res?.pause(); }
  seguir() { this.parada = false; this.ultimo = Date.now(); this.res?.resume(); }
  /** Se suelta ya. Se cumple cuando el enchufe está cerrado. */
  cerrar() {
    this.vivo = false; clearInterval(this.vigia);
    this.req?.destroy();
    return this.cerrado || Promise.resolve();
  }
  acabar(r) { if (!this.vivo) return; const c = this.cerrar(); this.al.fin(r, c); }
}

// ---------------------------------------------------------------- el servidor de aquí dentro (solo para mpv)

const abiertos = new Map();            // ficha → Conducto
let oyente = null;
function escuchar() {
  return oyente ||= new Promise((ok, mal) => {
    const s = net.createServer(c => {
      let t = "";
      c.on("error", () => {});
      const leer = d => {
        t += d.toString("latin1");
        if (!t.includes("\r\n\r\n")) return t.length > 65_536 ? c.destroy() : undefined;
        c.off("data", leer);
        const x = abiertos.get(/^\w+ \/(\w+)\//.exec(t)?.[1]);
        if (!x) return c.end("HTTP/1.1 404 No\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        x.enchufes.add(c); c.on("close", () => x.enchufes.delete(c));
        c.setNoDelay(true);
        x.atender(c, t);
      };
      c.on("data", leer);
    });
    s.on("error", e => { oyente = null; mal(e); });
    s.listen(0, "127.0.0.1", () => { s.unref(); ok(s.address().port); });
  });
}

/**
 * avisar(x): x.que = "corte" (se va a pedir otra vez: { causa, http, n }) · "sigue" (ha vuelto) · "fin" (no hay manera: { causa, http })
 * cuenta: de quién es (turno.js).
 * listo: promesa con { bien, url } (la dirección para mpv), { hls: true } (es una lista: que la abra mpv) o { causa, http }.
 */
class Conducto {
  constructor(url, { tope = 12_000, avisar = () => {}, cuenta = "mia" } = {}) {
    Object.assign(this, { url, turno: turno.de(cuenta), tope, avisar, cerrado: false, enlace: null, final: null, visto: false, seguidos: 0, noes: 0, conexiones: 0, cortes: 0, enchufes: new Set(), rendido: null });
    this.ficha = crypto.randomBytes(12).toString("hex");
    this.listo = new Promise(ok => { this.decir = r => { this.dicho ||= r; ok(r); }; });
  }
  empezar() {
    escuchar().then(p => { if (this.cerrado) return; this.puerto = p; abiertos.set(this.ficha, this); this.pedir(); }, () => this.decir({ causa: "otra", http: 0 }));
    return this;
  }
  direccion() { let x = ""; try { x = path.extname(new URL(this.url).pathname); } catch (e) { /* rara */ } return `http://127.0.0.1:${this.puerto}/${this.ficha}/video${/^\.\w{1,5}$/.test(x) ? x : this.directo ? ".ts" : ".mkv"}`; }

  /** Abrir la conexión con el servidor, cuando toque. */
  async pedir(desde = null) {
    const vez = this.vez = (this.vez || 0) + 1;
    if (!(await this.turno.paso(() => !this.cerrado && this.vez === vez))) return;
    const otra = !!this.final;                                              // (si redirige, la próxima vez se va directo: una conexión menos)
    this.conexiones++;
    const e = this.enlace = new Enlace(this.final || this.url, { desde, tope: this.visto ? 20_000 : this.tope, al: {
      respuesta: (codigo, cab, url) => {
        const tipo = String(cab["content-type"] || "").toLowerCase();
        this.contesto = { http: codigo, tipo };
        if (codigo < 200 || codigo >= 300) return false;
        if (/mpegurl|dash\+xml/.test(tipo) && !this.visto) { this.decir({ hls: true }); return false; }
        if (tipo.startsWith("text/html")) { this.contesto.web = true; return false; }
        if (url !== this.url) this.final = url;
        return this.respuesta(codigo, cab, desde);
      },
      datos: d => this.datos(d),
      fin: (r, cierre) => {
        this.turno.cerrando(cierre, !!this.contesto && this.contesto.http < 300);
        if (this.enlace === e) this.enlace = null;
        if (this.cerrado || this.dicho?.hls) return;
        if (r.entero && this.acabado()) return;
        const causa = r.http ? (this.contesto?.web ? "no_es_video" : causaHttp(r.http)) : "red";
        if (otra && (r.http || r.error) && !this.llega) { this.final = null; return this.pedir(desde); }      // la dirección a la que redirigió ya no vale: desde la de siempre
        this.turno.dicho(causa, this.url);
        this.alCortarse({ causa, http: r.http >= 300 ? r.http : 0, error: r.error || "" });
      } } });
    this.contesto = null; this.llega = false;
  }
  /** Ha llegado algo: la conexión es buena. */
  buena() {
    if (this.llega) return;
    this.llega = true; this.desdeCuando = Date.now(); this.noes = 0; this.turno.dicho("", this.url);
    if (this.cortado) { this.cortado = false; this.avisar({ que: "sigue" }); }
  }
  /** Se veía y se ha cortado: se pide otra vez dentro de un rato, cada vez más largo; si no hay manera, se dice. */
  otraVez({ causa, http }, desde) {
    if (this.haCundido()) this.seguidos = 0;
    this.desdeCuando = 0;
    // Un «no» justo detrás de otra conexión nuestra no es un corte: aún la está contando
    const no = causa === "rechazada" && this.turno.reciente(0, 10_000) ? turno.trasNo(this.noes++) : null, ms = no ?? turno.trasCorte(this.seguidos++);
    this.cortes++; this.cortado = true;
    if (ms === null) return this.rendirse({ causa, http });
    this.avisar({ que: "corte", causa, http, n: this.seguidos + this.noes, ms });
    this.reintento = setTimeout(() => this.pedir(typeof desde === "function" ? desde() : desde), ms);
  }
  rendirse(r) { this.rendido = r; this.avisar({ que: "fin", ...r }); for (const c of this.enchufes) c.end(); }

  /** Se suelta todo. La promesa se cumple cuando la conexión con el servidor está cerrada. */
  cerrar() {
    if (this.cerrado) return this.cierre;
    this.cerrado = true; abiertos.delete(this.ficha); clearTimeout(this.reintento); clearTimeout(this.luego);
    const e = this.enlace; this.enlace = null;
    this.cierre = e ? this.turno.cerrando(e.cerrar(), this.visto) : Promise.resolve();
    for (const c of this.enchufes) c.destroy();
    this.decir({ causa: "cerrado", http: 0 });
    this.soltar?.();
    return this.cierre;
  }
}

// ---------------------------------------------------------------- un canal

class Canal extends Conducto {
  directo = true; cola = []; bytes = 0; resto = Buffer.alloc(0); ts = null; total = 0; desde0 = Date.now();
  respuesta() { this.resto = Buffer.alloc(0); return true; }
  acabado() { return false; }                                              // un canal no se acaba: si se acaba, es un corte
  haCundido() { return this.desdeCuando && Date.now() - this.desdeCuando > 20_000; }
  datos(d) {
    if (!this.visto) {
      this.resto = d = Buffer.concat([this.resto, d]);
      if (d.length < 376 && !/^\s*[#<{]/.test(d.toString("latin1", 0, 20))) return;
      const t = d.toString("latin1", 0, 200).trimStart();
      if (t.startsWith("#EXTM3U")) { this.decir({ hls: true }); return this.turno.cerrando(this.enlace.cerrar()); }
      if (/^(<!doctype|<html|<\?xml|\{")/i.test(t)) { this.contesto = { ...this.contesto, web: true }; return this.enlace.acabar({ http: 200 }); }
      this.ts = d[0] === 0x47; this.visto = true; this.resto = Buffer.alloc(0);
      this.decir({ bien: true, url: this.direccion() });
    }
    this.buena();
    this.total += d.length;
    if (this.ts) {                                                         // paquetes enteros: si se corta a medio paquete, lo de la conexión nueva empieza limpio
      d = this.resto.length ? Buffer.concat([this.resto, d]) : d;
      const n = d.length - d.length % 188; this.resto = Buffer.from(d.subarray(n)); d = d.subarray(0, n);
    }
    if (!d.length) return;
    this.cola.push(d); this.bytes += d.length;
    this.bombear();
    if (this.bytes > 12 * MB) this.enlace?.parar();                        // mpv no lo quiere todavía (en pausa y con la memoria llena)
  }
  atender(c) {
    this.mpv?.destroy(); this.mpv = c; this.lleno = false;
    c.write("HTTP/1.1 200 OK\r\nContent-Type: video/mp2t\r\nConnection: close\r\n\r\n");
    c.on("drain", () => { this.lleno = false; this.bombear(); });
    this.bombear();
  }
  bombear() {
    const c = this.mpv;
    if (!c || c.destroyed) return;
    while (this.cola.length && !this.lleno) { const d = this.cola.shift(); this.bytes -= d.length; this.lleno = !c.write(d); }
    if (this.bytes < 3 * MB && this.enlace?.parada) this.enlace.seguir();
  }
  alCortarse(r) {
    if (!this.visto) return this.decir(r);
    this.otraVez(r, null);
  }
  soltar() { this.cola = []; }
}

// ---------------------------------------------------------------- una película o un capítulo

const CERCA = 3 * MB;                   // si lo que mpv quiere está a menos de esto de lo que se está bajando, se espera; más lejos, se pide allí
class Peli extends Conducto {
  bloques = new Map(); vivos = []; antes = []; largo = null; rangos = false; va = 0; destino = null;
  constructor(...x) {
    super(...x);
    const cabe = Math.max(96 * MB, Math.min(256 * MB, os.totalmem() / 24));
    this.caben = Math.floor(cabe / BLOQUE); this.bueno = Math.min(24 * MB, cabe / 8); this.poco = this.bueno / 4; this.adelanto = cabe / 2.5; this.detras = cabe / 10;
  }
  pedir(desde = 0) { this.va = desde; this.parada = false; this.recibidos = 0; this.mirado = 0; this.pidiendo = true; return super.pedir(desde); }
  respuesta(codigo, cab, desde) {
    if (codigo !== 206 && desde > 0) { if (this.visto && this.rangos) return false; this.va = 0; }          // (antes dejaba empezar a medias: otra vez)
    if (!this.visto) {
      this.visto = true; this.rangos = codigo === 206; this.tipo = String(cab["content-type"] || "");
      const t = +(/\/(\d+)\s*$/.exec(cab["content-range"] || "")?.[1] || 0) || (codigo === 200 ? +(cab["content-length"] || 0) : 0);
      this.largo = t || null;
      this.decir({ bien: true, url: this.direccion() });
    }
    setImmediate(() => this.vivos.forEach(l => this.mandar(l)));
    return true;
  }
  acabado() { this.pidiendo = false; if (this.largo === null) { this.largo = this.va; this.vivos.forEach(l => this.mandar(l)); return true; } if (this.va < this.largo) return false; this.decidir(); return true; }
  alCortarse(r) {
    this.pidiendo = false;
    if (!this.visto) return this.decir(r);
    if (this.largo !== null && this.va >= this.largo) return this.decidir();
    if (this.enPausa()) return;                                            // hay de sobra: ya se pedirá cuando haga falta
    this.otraVez(r, () => { const l = this.principal(); return l ? this.inicio(l) : this.va; });
    this.pidiendo = !this.rendido;
  }
  haCundido() { return this.recibidos > MB; }                              // (algunos cortan cada pocos megas: mientras avance, no es un fallo)
  enPausa() { const l = this.principal(); return !!l && this.delante(l) > this.adelanto / 2; }

  // --- lo guardado: bloques llenos desde su principio
  falta(pos) { let b = Math.floor(pos / BLOQUE), x; while ((x = this.bloques.get(b)) && x.n === BLOQUE) b++; return Math.max(pos, b * BLOQUE + (x?.n || 0)); }
  leer(pos, hasta, cuanto) { const x = this.bloques.get(Math.floor(pos / BLOQUE)), o = pos % BLOQUE, n = x ? Math.min(x.n - o, hasta - pos, cuanto) : 0; return n > 0 ? x.d.subarray(o, o + n) : null; }
  datos(d) {
    this.buena(); this.recibidos += d.length;
    for (let i = 0; i < d.length;) {
      const b = Math.floor(this.va / BLOQUE), o = this.va % BLOQUE, k = Math.min(BLOQUE - o, d.length - i);
      let x = this.bloques.get(b);
      if (!x) this.bloques.set(b, x = { d: this.hueco(b), n: 0 });
      if (o <= x.n && o + k > x.n) { d.copy(x.d, x.n, i + x.n - o, i + k); x.n = o + k; }
      this.va += k; i += k;
    }
    for (const l of [...this.vivos]) this.mandar(l);
    if (this.rangos && this.recibidos - this.mirado > MB) {
      this.mirado = this.recibidos;
      if (this.falta(this.va) - this.va > CERCA) return this.cambiar();     // se ha llegado a algo que ya se tenía: a por lo que falte
      this.decidir();
    }
  }
  hueco(ahora) {
    if (this.bloques.size < this.caben) return Buffer.allocUnsafeSlow(BLOQUE);
    const utiles = [...this.antes, ...this.vivos].map(l => [Math.floor(Math.max(0, l.pos - this.detras) / BLOQUE), Math.floor(this.falta(l.pos) / BLOQUE)]);
    let v = null, peor = null;
    for (const b of this.bloques.keys()) {
      if (Math.abs(b - ahora) <= 2) continue;
      if (peor === null || b < peor) peor = b;
      if ((v === null || b < v) && !utiles.some(([a, z]) => b >= a && b <= z)) v = b;
    }
    this.bloques.delete(v ?? peor);
    return Buffer.allocUnsafeSlow(BLOQUE);                                  // (nuevo, no el mismo: mpv puede no haber acabado de leer el de antes)
  }

  // --- qué se baja ahora
  delante(l) { const f = this.falta(l.pos); return this.largo !== null && f >= this.largo ? Infinity : f - l.pos; }
  utiles() { const ya = Date.now(); this.antes = this.antes.filter(l => ya - l.t < 120_000); return [...this.antes, ...this.vivos].filter(l => this.largo === null || l.pos < this.largo); }
  principal() { return this.utiles().at(-1); }                             // el que manda: lo último que ha pedido mpv
  /** Por dónde hay que pedir para que tenga lo que le falta. En un salto a un sitio nuevo, un poco antes: el reproductor suele volver un paso atrás. */
  inicio(l) {
    if (!this.rangos) return 0;
    let b = Math.floor(this.falta(l.pos) / BLOQUE); const x = this.bloques.get(b);
    if (!x && !l.n && !l.muerto) for (let k = 0; k < 2 && b > 0 && !this.bloques.has(b - 1); k++) b--;
    return b * BLOQUE + (x?.n || 0);
  }
  /** De quién es lo que se está bajando: lo último que se ha pedido a lo que le viene bien. */
  deQuien(todos) { const b = Math.floor(this.va / BLOQUE) * BLOQUE; return todos.filter(l => l.pos <= this.va && this.falta(l.pos) >= b).at(-1); }
  decidir() {
    if (this.cerrado || !this.visto || this.rendido || this.cambiando || this.cortado && !this.enlace) return;
    const e = this.enlace, todos = this.utiles(), p = todos.at(-1);
    if (!p || this.pidiendo && !e) return;
    const seguir = () => { if (e.parada) e.seguir(); }, parar = () => { if (!e.parada) e.parar(); };
    if (!this.rangos) { if (!e) { if (this.falta(p.pos) < (this.largo ?? Infinity)) this.pedir(0); } else if (this.va - p.pos > this.adelanto) parar(); else if (this.va - p.pos < this.adelanto / 2) seguir(); return; }
    const tiene = this.delante(p), ya = Date.now(), de = e && this.deQuien(todos);
    // ¿Está mpv esperando esto? (se le da todo lo que hay, aunque solo quiera un poco: si no se va en un momento, es que quiere más)
    const luego = ms => { clearTimeout(this.luego); this.luego = setTimeout(() => this.decidir(), ms); };
    if (tiene === 0 && !p.muerto && e && this.va <= p.pos && p.pos - this.va < CERCA) return seguir();
    if (tiene === 0 && !p.muerto && p.n && ya - p.t < 60) luego(65);
    else if (tiene === 0 && !p.muerto) {
      // Si el proveedor tarda en soltar, irse nada más llegar sale caro (habrá que volver): antes, un poco más de lo de aquí
      const queda = de && this.desdeCuando && !e.parada ? this.desdeCuando + (de.vueltas > 2 ? 1500 : Math.min(this.turno.tarda, 800)) - ya : 0;
      if (queda > 0) return luego(queda + 5);
      return this.ir(p);
    }
    const falto = () => todos.find(l => l !== p && (l.vueltas > 1 || ya - l.t < 5000) && this.delante(l) < this.poco);          // otro sitio por donde va y viene, y del que queda poco
    if (!e) { const l = tiene < this.adelanto / 2 ? p : falto(); if (l) this.ir(l); return; }
    if (!de) return tiene < this.bueno ? this.ir(p) : parar();
    const lleva = this.va - de.pos;
    if (de !== p) {                                                        // adelantando el otro sitio: hasta que tenga bastante, o al principal le falte
      if (lleva < (tiene >= this.poco ? this.bueno : this.poco)) return seguir();
      return tiene < this.adelanto / 2 ? this.ir(p) : parar();
    }
    if (lleva >= this.bueno) { const l = falto(); if (l) return this.ir(l); }
    if (lleva > this.adelanto) return parar();
    if (lleva < this.adelanto / 2) seguir();
  }
  ir(l) {
    this.destino = l;
    if (this.enlace && this.va === this.inicio(l)) { if (this.enlace.parada) this.enlace.seguir(); return; }
    this.cambiar();
  }
  /** Se cierra la conexión y, cuando esté cerrada de verdad, se pide lo que más falta haga entonces. */
  cambiar() {
    const e = this.enlace; this.enlace = null; this.pidiendo = false;
    if (e) this.turno.cerrando(e.cerrar());
    if (this.cambiando) return;
    this.cambiando = true;
    setTimeout(() => {
      this.cambiando = false;
      if (this.cerrado || this.enlace) return;
      const p = this.principal(), l = p && !p.muerto && this.delante(p) === 0 ? p : this.destino || p, a = l ? this.inicio(l) : 0;
      this.destino = null;
      if (l && (this.largo === null || a < this.largo)) this.pedir(a); else this.decidir();
    }, e ? 20 : 0);
  }

  // --- mpv pide
  atender(c, cabecera) {
    const r = /^range:\s*bytes=(\d+)-(\d*)/im.exec(cabecera), a = r ? +r[1] : 0;
    if (this.largo !== null && a >= this.largo && this.largo > 0) return c.end(`HTTP/1.1 416 No\r\nContent-Range: bytes */${this.largo}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
    const l = { c, pos: this.rangos ? a : 0, ini: a, hasta: r && r[2] ? +r[2] + 1 : Infinity, t: Date.now(), vueltas: 0, muerto: false, lleno: false, n: 0 };
    for (const v of [...this.antes, ...this.vivos]) if (a - v.pos >= -4 * MB && a - v.pos <= 16 * MB || a - v.ini >= -4 * MB && a <= v.ini) { l.vueltas = Math.max(l.vueltas, v.vueltas + 1); this.antes = this.antes.filter(x => x !== v); }
    const fin = Math.min(l.hasta, this.largo ?? Infinity), parte = this.rangos && r && this.largo !== null;
    c.write(`HTTP/1.1 ${parte ? "206 Partial Content" : "200 OK"}\r\nContent-Type: ${this.tipo || "application/octet-stream"}\r\nConnection: close\r\n${this.rangos ? "Accept-Ranges: bytes\r\n" : ""}`
      + `${parte ? `Content-Range: bytes ${l.pos}-${fin - 1}/${this.largo}\r\n` : ""}${this.largo !== null ? `Content-Length: ${fin - l.pos}\r\n` : ""}\r\n`);
    if (cabecera.startsWith("HEAD")) return c.end();
    const morir = () => { if (l.muerto) return; l.muerto = true; l.t = Date.now(); this.vivos = this.vivos.filter(x => x !== l); this.antes = [...this.antes, l].slice(-3); this.decidir(); };
    c.on("close", morir); c.on("error", morir); c.on("end", morir); c.resume();
    c.on("drain", () => { l.lleno = false; this.decidir(); this.mandar(l); });
    this.vivos.push(l);
    this.mandar(l); this.decidir();
  }
  mandar(l) {
    while (!l.muerto && !l.lleno && !this.cerrado) {
      const fin = Math.min(l.hasta, this.largo ?? Infinity);
      if (l.pos >= fin) { this.vivos = this.vivos.filter(x => x !== l); if (l.pos < (this.largo ?? Infinity)) this.antes = [...this.antes, l].slice(-3); l.muerto = true; l.c.end(); return; }
      const d = this.leer(l.pos, fin, l.n++ ? BLOQUE : 65_536);            // (el primer trozo, pequeño: a veces mpv solo quiere eso)
      if (!d) return;
      l.pos += d.length; l.t = Date.now();
      l.lleno = !l.c.write(d);
    }
  }
  soltar() { this.bloques.clear(); this.vivos = []; this.antes = []; }
}

const nuevo = (url, o = {}) => new (o.directo ? Canal : Peli)(url, o).empezar();
/** ¿Se puede ver por aquí? (HLS y DASH son muchas peticiones cortas, y las hace mpv) */
const vale = url => /^https?:/i.test(url || "") && !/\.(m3u8|mpd)(\?|$)/i.test(url);

module.exports = { nuevo, vale, Enlace };
