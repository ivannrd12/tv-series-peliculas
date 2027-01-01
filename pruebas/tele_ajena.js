/* Teles sin Telón, de mentira: una con Google Cast (los mismos mensajes que Cast.java) y otra con DLNA (como la Samsung).
     node pruebas/tele_ajena.js PUERTO_CAST PUERTO_HTTP
   Piden el vídeo como lo pediría una tele de verdad y «lo ven» a su ritmo: el tiempo solo corre si ha llegado lo que toca. Por PUERTO_HTTP:
     /ficha.xml, /control, /sonido    la tele con DLNA
     /_que                            qué ha pasado: { cast: {...}, dlna: {...} }
     /_modo?x=y                       cambiar cómo se porta: nomp4=1 (el Cast no puede con fMP4), nada=1 (no puede con nada), notipo=video/mpeg (la DLNA no quiere ese tipo), apagada=1, salir=1 (se sale con el mando de la tele)
   Con otro reproductor (escritorio/… Electron con uno de verdad) se usa como módulo: exports.cast(puerto, hacerReproductor). */
const tls = require("tls"), http = require("http"), fs = require("fs"), os = require("os"), path = require("path"), { execFileSync } = require("child_process");
const modo = {}, que = { cast: { ordenes: [], pedido: [], estado: "" }, dlna: { ordenes: [], pedido: [], estado: "STOPPED" } };

/** Con el emulador, la dirección del móvil no llega hasta aquí: se pide por adb (ADB=1). */
const abiertos = new Set();
const porAdb = url => { const u = new URL(url); if (!process.env.ADB || u.hostname === "127.0.0.1") return url; if (!abiertos.has(u.port)) { abiertos.add(u.port); execFileSync("adb", ["forward", `tcp:${u.port}`, `tcp:${u.port}`]); } u.hostname = "127.0.0.1"; return u.href; };
const pedir = (url, cab = {}, metodo = "GET", alLlegar = null) => new Promise((ok, mal) => {
  const r = http.request(porAdb(url), { method: metodo, headers: cab }, x => { const l = []; x.on("data", d => alLlegar ? alLlegar(d, r) : l.push(d)); x.on("end", () => ok({ codigo: x.statusCode, cab: x.headers, cuerpo: Buffer.concat(l) })); x.on("error", mal); });
  r.on("error", mal); r.setTimeout(45_000, () => r.destroy(new Error("tarda"))); r.end();
});

// ------------------------------------------------------------------ Google Cast
const varint = n => { const l = []; while (n > 127) { l.push(n & 127 | 128); n >>>= 7; } l.push(n); return Buffer.from(l); };
const campo = (c, t) => { const b = Buffer.from(t); return Buffer.concat([Buffer.from([c]), varint(b.length), b]); };
const mensaje = (de, para, canal, d) => { const b = Buffer.concat([Buffer.from([8, 0]), campo(0x12, de), campo(0x1a, para), campo(0x22, canal), Buffer.from([0x28, 0]), campo(0x32, JSON.stringify(d))]), n = Buffer.alloc(4); n.writeUInt32BE(b.length); return Buffer.concat([n, b]); };
function leer(b) {
  const r = {}; let p = 0; const v = () => { let x = 0, i = 0; for (;;) { const c = b[p++]; x |= (c & 127) << i; if (c < 128) return x >>> 0; i += 7; } };
  while (p < b.length) { const c = v(); if ((c & 7) === 0) v(); else { const n = v(); r[c >> 3] = b.subarray(p, p + n).toString(); p += n; } }
  return { de: r[2], para: r[3], canal: r[4], d: JSON.parse(r[6]) };
}
let medios = 0;                    // cuántas cosas se han puesto (para el nombre de los trozos que se guardan: GUARDAR=carpeta)
const NS = "urn:x-cast:com.google.cast.";

/** Un reproductor de HLS que no pinta nada: baja la lista y los trozos, y cuenta el tiempo. */
class DeMentira {
  constructor(avisa) { this.avisa = avisa; this.t = 0; this.estado = "BUFFERING"; this.trozos = []; }
  async poner(url, { inicio, directo }) {
    const q = que.cast, base = url.replace(/[^/]*$/, ""); this.vivo = true;
    const lista = async u => { const r = await pedir(u); q.pedido.push([u.replace(base, ""), r.codigo]); if (r.codigo !== 200) throw new Error("lista " + r.codigo); if (r.cab["access-control-allow-origin"] !== "*") throw new Error("sin CORS"); return r.cuerpo.toString(); };
    const m = await lista(url), hija = m.split("\n").find(x => x && !x.startsWith("#")); q.maestra = m;
    if (!/CODECS="[^"]+"/.test(m)) throw new Error("sin CODECS");
    const l = await lista(base + hija); q.lista = l; q.fmp4 = l.includes("#EXT-X-MAP");
    if (modo.nada || modo.nomp4 && q.fmp4) throw new Error("no puedo con esto");
    this.vod = l.includes("#EXT-X-ENDLIST"); this.leerLista(l);
    this.t = this.vod || !directo ? inicio || 0 : Math.max(0, this.fin() - 12); this.base = base; this.hija = hija; this.lista = lista; this.directo = directo; this.ya = {}; q.cabeceras = 0;
    this.ritmo = setInterval(() => this.paso(), 200); this.antes = Date.now(); this.sig = Date.now() + 3000;
  }
  leerLista(l) {
    let n = +(/MEDIA-SEQUENCE:(\d+)/.exec(l) || [0, 0])[1], d = 0, c = ""; const viejos = Object.fromEntries(this.trozos.map(x => [x.n, x])); let ini = viejos[n] ? viejos[n].ini : this.trozos.length ? this.fin() : 0; const r = [];
    for (const x of l.split("\n")) { if (x.startsWith("#EXTINF:")) d = parseFloat(x.slice(8)); else if (x.startsWith("#EXT-X-MAP")) c = /URI="([^"]+)"/.exec(x)[1]; else if (x && !x.startsWith("#")) { r.push({ n: n++, ini, d, u: x, c }); ini += d; } }
    this.trozos = r;
  }
  fin() { const x = this.trozos[this.trozos.length - 1]; return x ? x.ini + x.d : 0; }
  async paso() {
    const ahora = Date.now(), dt = (ahora - this.antes) / 1000; this.antes = ahora;
    const x = this.trozos.find(z => this.t >= z.ini - 0.01 && this.t < z.ini + z.d), hay = x && this.ya[x.n];
    if (this.vod && this.t >= this.fin() - 0.05) { this.parar(); this.estado = "IDLE"; return this.avisa("FINISHED"); }
    que.cast.donde = `en ${this.t.toFixed(1)}, hay hasta ${this.fin().toFixed(1)}, ${this.bajando || "sin bajar nada"}`;
    const e = this.pausa ? "PAUSED" : hay ? "PLAYING" : "BUFFERING"; if (hay && !this.pausa) { this.t += dt; this.visto = true; } else if (e === "BUFFERING" && this.visto) que.cast.parada = (que.cast.parada || 0) + dt;          // (segundos cargando, ya empezado)
    if (e !== this.estado) { this.estado = e; this.avisa(); }
    if (this.bajando) return; this.bajando = "mirando";
    try {
      if (!this.vod && ahora > this.sig) { this.sig = ahora + 2000; this.bajando = "la lista"; this.leerLista(await this.lista(this.base + this.hija)); }
      const falta = this.trozos.find(z => z.ini + z.d > this.t && z.ini < this.t + 20 && !this.ya[z.n]);
      if (falta) {
        if (falta.c && !this.ya[falta.c]) { const r = await pedir(this.base + falta.c); que.cast.pedido.push([falta.c, r.codigo]); if (r.codigo !== 200) throw new Error(falta.c + " " + r.codigo); this.ya[falta.c] = r.cuerpo; que.cast.cabeceras++; }
        this.bajando = falta.u; const r = await pedir(this.base + falta.u); que.cast.pedido.push([falta.u, r.codigo, r.cuerpo.length]); if (!this.vivo) return;
        if (r.codigo !== 200) throw new Error(falta.u + " " + r.codigo);
        if (process.env.GUARDAR) { fs.mkdirSync(process.env.GUARDAR, { recursive: true }); fs.writeFileSync(path.join(process.env.GUARDAR, medios + "-" + falta.u), falta.c ? Buffer.concat([this.ya[falta.c], r.cuerpo]) : r.cuerpo); }
        this.ya[falta.n] = 1;
      }
    } catch (e) { if (this.vivo) { que.cast.fallo = e.message; this.parar(); this.estado = "IDLE"; this.avisa("ERROR"); } }
    this.bajando = false;
  }
  saltar(t) { this.t = t; this.estado = "BUFFERING"; }
  pausar(si) { this.pausa = si; }
  dura() { return this.vod ? this.fin() : -1; }
  parar() { this.vivo = false; clearInterval(this.ritmo); }
}

function cast(puerto, hacer = avisa => new DeMentira(avisa)) {
  const c = fs.mkdtempSync(path.join(os.tmpdir(), "tele"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", c + "/k", "-out", c + "/c", "-days", "2", "-subj", "/CN=tele"], { stdio: "ignore" });
  let app = null, rep = null, medio = 0, media = null, volumen = 0.5; const socios = new Set(), q = que.cast;
  const estadoTele = id => ({ type: "RECEIVER_STATUS", requestId: id, status: { applications: app ? [{ appId: "CC1AD845", displayName: "Default Media Receiver", sessionId: app, transportId: app, namespaces: [{ name: NS + "media" }] }] : [], volume: { level: volumen, muted: false } } });
  const estadoVideo = (id, por) => ({ type: "MEDIA_STATUS", requestId: id, status: rep ? [{ mediaSessionId: medio, playerState: rep.estado, currentTime: rep.t, ...(por ? { idleReason: por } : {}), media: { ...media, ...(rep.dura() > 0 ? { duration: rep.dura() } : {}) } }] : [] });
  const todos = (canal, de, d) => { for (const s of socios) s.write(mensaje(de, "*", canal, d)); };
  const cerrarApp = () => { if (rep) rep.parar(); rep = null; const a = app; app = null; if (a) todos(NS + "tp.connection", a, { type: "CLOSE" }); todos(NS + "receiver", "receiver-0", estadoTele(0)); };
  exports.salir = cerrarApp;
  const s = tls.createServer({ key: fs.readFileSync(c + "/k"), cert: fs.readFileSync(c + "/c") }, x => {
    if (modo.apagada) return x.destroy();
    socios.add(x); let b = Buffer.alloc(0); x.on("error", () => {}); x.on("close", () => socios.delete(x));
    x.on("data", async d => {
      b = Buffer.concat([b, d]);
      while (b.length >= 4 && b.length >= 4 + b.readUInt32BE(0)) {
        const n = b.readUInt32BE(0), m = leer(b.subarray(4, 4 + n)); b = b.subarray(4 + n);
        const t = m.d.type, id = m.d.requestId, di = (canal, o) => x.write(mensaje(m.para, m.de, canal, o));
        if (t === "PING") { di(m.canal, { type: "PONG" }); continue; }
        q.ordenes.push(t); q.ultima = m.d;
        if (m.canal === NS + "receiver") {
          if (t === "LAUNCH") { app ||= "s" + Date.now(); setTimeout(() => di(m.canal, estadoTele(id)), 300); }
          else if (t === "GET_STATUS") di(m.canal, estadoTele(id));
          else if (t === "SET_VOLUME") { volumen = m.d.volume.level; todos(m.canal, m.para, estadoTele(id)); }
          else if (t === "STOP") { cerrarApp(); di(m.canal, estadoTele(id)); }
        } else if (m.canal === NS + "media" && m.para === app) {
          if (t === "LOAD") {
            const viejo = rep; if (viejo) { viejo.parar(); viejo.estado = "IDLE"; todos(m.canal, app, estadoVideo(0, "INTERRUPTED")); }
            medio++; medios++; media = m.d.media; q.carga = m.d; const mio = rep = hacer(por => { if (rep === mio) { q.estado = rep.estado; todos(m.canal, app, estadoVideo(0, por)); } });
            rep.poner(media.contentUrl || media.contentId, { inicio: m.d.currentTime, directo: media.streamType === "LIVE", media }).then(() => di(m.canal, estadoVideo(id)), e => { q.fallo = e.message; rep.parar(); rep.estado = "IDLE"; di(m.canal, { type: "LOAD_FAILED", requestId: id }); });
          } else if (t === "GET_STATUS") di(m.canal, estadoVideo(id));
          else if (rep) {
            if (t === "PAUSE") rep.pausar(true); else if (t === "PLAY") rep.pausar(false); else if (t === "SEEK") rep.saltar(m.d.currentTime);
            setTimeout(() => di(m.canal, estadoVideo(id)), 100);
          }
        }
      }
    });
  });
  s.listen(puerto, "0.0.0.0"); return s;
}

// ------------------------------------------------------------------ DLNA
const xml = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const hms = s => new Date(Math.max(0, s) * 1000).toISOString().slice(11, 19);
function dlna(puerto) {
  const q = que.dlna; let uri = "", ficha = "", t = 0, antes = 0, dura = 0, listo = false, corre = null, turno = 0;
  const parar = () => { q.estado = "STOPPED"; clearInterval(corre); turno++; };
  async function ver() {
    const mio = ++turno; q.estado = "TRANSITIONING"; listo = false; t = 0;
    try {
      const tipo = /protocolInfo="http-get:\*:([^:]+):([^"]+)"/.exec(ficha); q.tipo = tipo && tipo[1]; dura = +(/duration="(\d+):(\d+):(\d+)/.exec(ficha) || [0]).slice(1).reduce((a, x) => a * 60 + +x, 0) || 120;
      if (!tipo || modo.notipo === tipo[1] || modo.nada) throw new Error("no me gusta " + (tipo && tipo[1]));
      const h = await pedir(uri, { "getcontentFeatures.dlna.org": "1" }, "HEAD"); q.pedido.push(["HEAD", h.codigo]); q.rasgos = h.cab["contentfeatures.dlna.org"]; q.largo = +h.cab["content-length"] || -1;
      if (h.codigo !== 200 || !q.rasgos || h.cab["transfermode.dlna.org"] !== "Streaming" || h.cab["content-type"] !== tipo[1]) throw new Error("no lo entiendo");
      const directo = /OP=00/.test(q.rasgos); q.directo = directo;
      if (!directo) { const r = await pedir(uri, { Range: `bytes=${q.largo - 1000}-` }); q.pedido.push(["final", r.codigo, r.cuerpo.length]); if (r.codigo !== 206 || r.cuerpo.length !== 1000) throw new Error("no deja saltar"); }
      q.bytes = 0; let ini = Date.now();
      pedir(uri, { Range: "bytes=0-", "transferMode.dlna.org": "Streaming" }, "GET", (d, r) => { if (mio !== turno) return r.destroy(); if (!q.bytes) q.empieza = d[0]; q.bytes += d.length; const sobra = q.bytes / 3e6 - (Date.now() - ini) / 1000; if (!directo && sobra > 5) { r.socket.pause(); setTimeout(() => r.socket.resume(), 1000); } }).catch(() => {});
      for (let i = 0; i < 80 && q.bytes < 1e6 && mio === turno; i++) await new Promise(r => setTimeout(r, 100));
      if (mio !== turno) return; if (q.bytes < 1e6) throw new Error("no llega");
      listo = true; q.estado = "PLAYING"; antes = Date.now();
    } catch (e) { q.fallo = e.message; if (mio === turno) parar(); }
  }
  setInterval(() => { const a = Date.now(); if (q.estado === "PLAYING") t += (a - antes) / 1000; antes = a; if (q.estado === "PLAYING" && !q.directo && t >= dura) parar(); }, 200);
  exports.apagarDlna = parar;
  return http.createServer((p, r) => {
    const u = new URL(p.url, "http://x"); let c = "";
    if (u.pathname === "/_que") { r.setHeader("Content-Type", "application/json"); return r.end(JSON.stringify(que)); }
    if (u.pathname === "/_modo") { for (const [k, v] of u.searchParams) { if (v) modo[k] = v; else delete modo[k]; } if (u.searchParams.get("salir")) { delete modo.salir; exports.salir && exports.salir(); parar(); } if (u.searchParams.has("cero")) for (const x of [que.cast, que.dlna]) { x.ordenes = []; x.pedido = []; delete x.fallo; } return r.end("ok"); }
    if (u.pathname === "/ficha.xml") return r.end(`<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><device><friendlyName>[TV] Cocina</friendlyName><serviceList><service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/sonido</controlURL></service><service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>/control</controlURL></service></serviceList></device></root>`);
    p.on("data", d => c += d); p.on("end", () => {
      const o = String(p.headers.soapaction).replace(/.*#|"/g, ""); let s = "";
      if (!/Get/.test(o)) q.ordenes.push(o);
      if (o === "SetAVTransportURI") { uri = xml(/<CurrentURI>(.*?)<\/CurrentURI>/s.exec(c)[1]); ficha = xml(/<CurrentURIMetaData>(.*?)<\/CurrentURIMetaData>/s.exec(c)[1]); q.uri = uri; q.ficha = ficha; }
      else if (o === "Play") { if (q.estado === "PAUSED_PLAYBACK") q.estado = "PLAYING"; else ver(); }
      else if (o === "Pause") q.estado = "PAUSED_PLAYBACK"; else if (o === "Stop") parar();
      else if (o === "Seek") t = /<Target>(.*?)</.exec(c)[1].split(":").reduce((a, x) => a * 60 + +x, 0);
      else if (o === "SetVolume") q.volumen = +/<DesiredVolume>(\d+)/.exec(c)[1];
      else if (o === "GetTransportInfo") s = `<CurrentTransportState>${q.estado}</CurrentTransportState>`;
      else if (o === "GetPositionInfo") s = `<TrackDuration>${hms(q.directo ? 0 : dura)}</TrackDuration><RelTime>${hms(t)}</RelTime>`;
      r.setHeader("Content-Type", "text/xml"); r.end(`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:${o}Response>${s}</u:${o}Response></s:Body></s:Envelope>`);
    });
  }).listen(puerto, "0.0.0.0");
}
Object.assign(exports, { cast, dlna, que, modo, pedir });
if (require.main === module) { cast(+process.argv[2] || 8009); dlna(+process.argv[3] || 9197); console.log("listas"); }
