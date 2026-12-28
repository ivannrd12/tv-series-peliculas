/* =============================================================================
   datos/comprobar.js — «Comprobar por qué no se ve»: preguntar de verdad y decirlo en claro.

   Se pide solo el principio de esa película (en cada servidor donde se probaría), de tres latinas y de tres en
   castellano al azar, de una en una y dejando un respiro entre medias (casi todas las cuentas admiten una sola
   conexión). Lo pide la app (Nativo.mirarInicio: no abre el reproductor) y aquí se entiende lo que llega:

   Comprobar.mirar(url)        una: { como, servidores, que, video, audio, ms… }
   Comprobar.empezar(clave)    todas, avisando de cómo va → { filas, conclusion }
   Comprobar.informe(r)        el texto para copiar: sin usuario, contraseña ni direcciones (los servidores son A, B…)
   ============================================================================= */

const Comprobar = {
  puede: () => EN_APP && typeof Nativo.mirarInicio === "function",
  BYTES: 262_144, RESPIRO: 2500, _esperando: {}, _turno: 0,

  /** Lo que contesta el servidor a una dirección, tal cual (MiraInicio.java y nativo/mirainicio.js). */
  pedir(url, bytes = this.BYTES) {
    return new Promise(ok => {
      const id = "m" + Math.random().toString(36).slice(2), t = setTimeout(() => { delete this._esperando[id]; ok({ error: "tiempo", saltos: [] }); }, 40_000);
      this._esperando[id] = r => { clearTimeout(t); delete this._esperando[id]; ok(r || { error: "red", saltos: [] }); };
      Nativo.mirarInicio(id, url, bytes);
    });
  },

  /** Se ha cerrado la ventanita: lo que quede no se pide. */
  parar() { this._turno++; },

  // --- Qué es lo que ha mandado -------------------------------------------------------------
  /** Los primeros bytes → { es, video, audio, titulo }. es: mp4, mkv, avi, ts, hls, web, texto, nada u otra cosa. */
  leer(b64) {
    let t = ""; try { t = atob(b64 || ""); } catch (e) { /* nada */ }
    if (!t.length) return { es: "nada" };
    const hay = l => { for (const [x, n] of l) if (t.includes(x)) return n; return ""; }, letra = i => t.charCodeAt(i);
    const diez = i => i > 0 && (letra(i) & 31) === 2;           // (perfil Main 10 de HEVC)
    if (t.slice(4, 8) === "ftyp") {
      const h = t.indexOf("hvcC"), video = hay([["hvc1", "HEVC"], ["hev1", "HEVC"], ["dvh1", "Dolby Vision"], ["dvhe", "Dolby Vision"], ["av01", "AV1"], ["avc1", "H.264"], ["avc3", "H.264"], ["vp09", "VP9"], ["mp4v", "MPEG-4"]]);
      return { es: "mp4", video: video === "HEVC" && diez(h + 5) ? "HEVC de 10 bits" : video, audio: hay([["ec-3", "Dolby Digital+"], ["ac-3", "Dolby Digital"], ["dtsc", "DTS"], ["dtsh", "DTS"], ["mp4a", "AAC"], [".mp3", "MP3"], ["Opus", "Opus"]]), alFinal: !t.includes("moov") };
    }
    if (t.startsWith("\x1a\x45\xdf\xa3")) {
      const h = t.indexOf("V_MPEGH/ISO/HEVC"), p = h < 0 ? -1 : t.indexOf("\x63\xa2", h), largo = p < 0 ? 0 : letra(p + 2) >= 0x80 ? 1 : letra(p + 2) >= 0x40 ? 2 : 3;
      return { es: "mkv", video: h >= 0 ? (p > 0 && diez(p + 2 + largo + 1) ? "HEVC de 10 bits" : "HEVC") : hay([["V_MPEG4/ISO/AVC", "H.264"], ["V_AV1", "AV1"], ["V_VP9", "VP9"], ["V_MPEG4", "MPEG-4"], ["V_MS/VFW", "MPEG-4"], ["V_MPEG2", "MPEG-2"]]),
        audio: hay([["A_EAC3", "Dolby Digital+"], ["A_AC3", "Dolby Digital"], ["A_DTS", "DTS"], ["A_TRUEHD", "Dolby TrueHD"], ["A_AAC", "AAC"], ["A_MPEG/L3", "MP3"], ["A_OPUS", "Opus"], ["A_VORBIS", "Vorbis"], ["A_FLAC", "FLAC"]]) };
    }
    if (t.startsWith("RIFF") && t.slice(8, 11) === "AVI") {
      const v = t.indexOf("vids"), a = t.indexOf("auds"), s = a < 0 ? -1 : t.indexOf("strf", a), n = s < 0 ? 0 : letra(s + 8) + letra(s + 9) * 256;
      return { es: "avi", video: v < 0 ? "" : /xvid|divx|dx50|mp4v|fmp4/i.test(t.substr(v + 4, 4)) ? "MPEG-4 (DivX/XviD)" : /264|avc1/i.test(t.substr(v + 4, 4)) ? "H.264" : t.substr(v + 4, 4).replace(/[^\w]/g, ""), audio: { 0x55: "MP3", 0x2000: "Dolby Digital", 0x2001: "DTS", 0xff: "AAC", 0x50: "MP2" }[n] || "" };
    }
    if (t.startsWith("#EXTM3U")) return { es: "hls" };
    if (t[0] === "G" && (t.length < 189 || t[188] === "G")) return { es: "ts" };
    if (/^\s*(?:\ufeff|ï»¿)?\s*<(?:!doctype|html|head|\?xml|script|body)/i.test(t)) return { es: "web", titulo: this.limpio(/<title[^>]*>([^<]{1,90})/i.exec(t)?.[1]) };
    if (/^[\x09\x0a\x0d\x20-\x7e\xa0-\xff]+$/.test(t.slice(0, 300))) return { es: "texto", titulo: this.limpio(t.slice(0, 90)) };
    return { es: "otro" };
  },
  /** Un trozo de lo que ha dicho el servidor, sin nada privado. */
  limpio(t) { t = String(t || ""); try { t = decodeURIComponent(escape(t)); } catch (e) { /* no era UTF-8 */ } for (const x of ["{U}", "{P}"].map(x => Cuenta.completar(x))) if (x.length > 2 && x[0] !== "{") t = t.replaceAll(x, "···"); return t.replace(/https?:\/\/\S+/g, "(dirección)").replace(/\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b|\b[\w-]+(\.[\w-]+)+\b/g, "(dirección)").replace(/\w*\d{5,}\w*/g, "···").replace(/\s+/g, " ").trim().slice(0, 60); },

  // --- Una película --------------------------------------------------------------------------
  VIDEO: ["mp4", "mkv", "avi", "ts", "hls"],
  /** como (los números raros de los paneles IPTV, 456, 458, 551…, son un «no quiero»; igual que FalloPeli): "bien" · "no_esta" · "no_deja" · "falla" · "no_contesta" · "otra_cosa" */
  entender(r) {
    const que = this.leer(r.b64), http = r.http || 0, x = { ...que, http, ms: r.ms || 0, saltos: r.saltos || [], error: r.error || "", largo: r.largo || 0, rango: !!r.rango };
    x.como = r.error || !http ? "no_contesta" : http === 404 || http === 410 ? "no_esta" : http >= 500 && http !== 509 && !(http > 511 && http < 520) && http <= 530 ? "falla" : http >= 400 || http >= 300 ? "no_deja" : this.VIDEO.includes(que.es) || (que.es === "otro" && /^(video|audio|application\/octet)/i.test(r.tipo || "")) ? "bien" : "otra_cosa";
    return x;
  },
  async mirar(url, sigue = () => true) {
    let x = this.entender(await this.pedir(url));
    // Un «no» puede ser solo que el proveedor aún cuenta la conexión anterior: se le da tiempo y se pregunta otra vez
    if (x.como === "no_deja" && sigue()) { await this.espera(8000); x = { ...this.entender(await this.pedir(url)), segunda: true }; }
    return x;
  },
  espera(ms) { return new Promise(ok => setTimeout(ok, ms)); },

  /** El servidor que de verdad manda la película (tras las redirecciones). */
  final: x => x.saltos.at(-1)?.a || "",

  /** ¿Quién usa ahora la cuenta? "" si está libre. (Con la cuenta ocupada fallarían todas, y se cortaría a quien la usa.) */
  async ocupada() {
    if (Grabaciones.enCurso()) return "se está grabando un programa";
    if (Object.values(bajadas()).some(b => b.estado === "bajando")) return "se está descargando algo";
    const c = await Conexion.ahora(0).catch(() => null);
    return c && !c.libre ? `se está usando${c.quien ? ` (${c.quien})` : ""}` : "";
  },

  /** n al azar de ese idioma ("" = de cualquiera), menos la que ya se mira. */
  azar(idioma, n, menos) {
    const l = Catalogo.items.filter(i => i.t === "Películas" && !i.fu && i.u && i.c !== menos && (!idioma || Catalogo.idioma(i) === idioma)), r = [];
    while (r.length < n && l.length) r.push(l.splice(Math.floor(Math.random() * l.length), 1)[0]);
    return r;
  },

  /** avisar({ hechas, total, fila }) según va. Devuelve { filas: [{ grupo, it, servidores: [x…], x }], lista, conclusion }. */
  async empezar(clave, avisar = () => {}) {
    const turno = ++this._turno, sigue = () => turno === this._turno;
    const ep = Catalogo.episodios.get(clave), it = ep ? { ...ep.serie, u: ep.ep.u, n: `${ep.serie.n} ${capituloCorto(ep.ep.t)}`, c: clave } : Catalogo.porClave.get(clave);
    const idi = Catalogo.idiomas("Películas"), dos = idi.Castellano && idi.Latino;
    const unas = dos ? this.azar("Latino", 3, clave) : this.azar("", 6, clave), otras = dos ? this.azar("Castellano", 3, clave) : [];
    const plan = [...(it?.u && !it.d ? [{ grupo: "esta", it }] : []), ...unas.flatMap((x, k) => [{ grupo: dos ? "Latino" : "Al azar", it: x }, otras[k] && { grupo: "Castellano", it: otras[k] }])].filter(Boolean), filas = [];
    for (const p of plan) {
      if (!sigue()) break;
      avisar({ hechas: filas.length, total: plan.length, p });
      const f = { ...p, x: await this.mirar(p.it.u, sigue), otros: [] };
      // De la que ha fallado, también los demás servidores donde la app la busca
      if (p.grupo === "esta" && f.x.como !== "bien") for (const u of Servidores.para(p.it.u).filter(u => u !== p.it.u)) { if (!sigue()) break; await this.espera(800); f.otros.push(this.entender(await this.pedir(u))); }
      filas.push(f);
      avisar({ hechas: filas.length, total: plan.length, fila: f });
      if (filas.length < plan.length && sigue()) await this.espera(this.RESPIRO);
    }
    // ¿La lista está al día? Lo dice el propio proveedor (una pregunta por grupo)
    const lista = {};
    if (sigue() && filas.some(f => f.x.como !== "bien")) {
      avisar({ hechas: filas.length, total: plan.length, lista: true });
      for (const g of new Set(filas.filter(f => f.x.como !== "bien" && !f.it.eps).map(f => f.it.g))) {
        const m = Proveedor.RUTA_VOD.exec(filas.find(f => f.it.g === g).it.u || "");
        try { const l = m && await Proveedor.pelisDe(g, m[1]); if (l) lista[g] = await Proveedor.ponerAlDia(g, l); } catch (e) { /* no lo ofrece */ }
      }
    }
    const r = { filas, lista, cuando: Date.now(), aMedias: !sigue() };
    r.conclusion = this.concluir(r);
    return r;
  },

  // --- Decirlo en claro ----------------------------------------------------------------------
  COMO: { bien: "Funciona", no_esta: "No está", no_deja: "No deja verla", falla: "El servidor falla", no_contesta: "No contesta", otra_cosa: "Manda otra cosa" },
  ERROR: { dns: "no se encuentra ese servidor", rechaza: "rechaza la conexión", tiempo: "no llega respuesta", certificado: "su certificado de seguridad no vale", corta: "corta la conexión", red: "no se puede conectar" },
  /** Las letras de los servidores: la A es la de la lista; las demás, según salen. */
  letras(filas) {
    const m = new Map(), poner = a => { if (a && !m.has(a)) m.set(a, String.fromCharCode(65 + Math.min(25, m.size))); };
    for (const f of filas) for (const x of [f.x, ...f.otros]) x.saltos.forEach(s => poner(s.a));
    return m;
  },
  detalle(x, letras) {
    const camino = [...new Set(x.saltos.map(s => letras.get(s.a)).filter(Boolean))], formato = [x.video, x.audio].filter(Boolean).join(" + ");
    return [x.http ? `respuesta ${x.http}` : "", x.error ? this.ERROR[x.error] || this.ERROR.red : "",
      x.es === "web" ? `una página web${x.titulo ? `: «${x.titulo}»` : ""}` : x.es === "texto" ? `un texto: «${x.titulo}»` : x.es === "nada" && x.como === "otra_cosa" ? "vacío" : x.como === "bien" ? [x.es === "otro" ? "" : x.es, formato || (x.alFinal ? "índice al final" : "")].filter(Boolean).join(", ") : "",
      camino.length > 1 ? `servidor ${camino.join(" → ")}` : camino.length ? `servidor ${camino[0]}` : "", x.ms ? `${(x.ms / 1000).toFixed(1).replace(".", ",")}\u00a0s` : "", x.segunda ? "a la segunda" : ""].filter(Boolean).join(", ");
  },
  /** Una frase con lo que pasa. */
  concluir({ filas, lista = {} }) {
    const de = g => filas.filter(f => f.grupo === g), bien = l => l.filter(f => f.x.como === "bien").length, lat = de("Latino"), cas = de("Castellano"), azar = de("Al azar"), esta = de("esta")[0], letras = this.letras(filas);
    const cambiadas = Object.values(lista).reduce((n, l) => n + l.cambiadas, 0), faltan = Object.values(lista).reduce((n, l) => n + l.faltan, 0);
    const porque = l => { const n = {}; for (const f of l) if (f.x.como !== "bien") { const k = f.x.como; n[k] = (n[k] || 0) + 1; } return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0]; };
    const servidor = l => { const s = [...new Set(l.filter(f => f.x.como !== "bien").map(f => this.final(f.x)))]; return s.length === 1 && s[0] ? letras.get(s[0]) : ""; };
    const FRASE = { no_esta: "dice que no las tiene", no_deja: "no deja verlas", falla: "está fallando", no_contesta: "no contesta", otra_cosa: "manda otra cosa en vez del vídeo" };
    const bloqueo = c => c === "no_contesta" || c === "otra_cosa" ? " Pruébala en un móvil con datos, sin la Wi‑Fi: si así va, es tu compañía de internet, que bloquea ese servidor; si tampoco, es cosa del proveedor." : " Es cosa de tu proveedor: enséñale este informe.";
    if (!filas.length) return "No hay ninguna película que probar.";
    if (cambiadas) return `Tu lista estaba vieja: el proveedor ha cambiado de sitio ${cambiadas.toLocaleString("es-ES")} películas. Ya están corregidas: prueba a verla ahora.`;
    const unas = (l, cuales, resto, otros) => { const c = porque(l), s = servidor(l), so = servidor(resto) || letras.get(this.final(resto.find(f => f.x.como === "bien")?.x || { saltos: [] }));
      const otro = s && so && s !== so ? ` Las sirve otro servidor (el ${s}; ${otros}, el ${so}), y ese` : " Su servidor";
      return `Fallan ${cuales}, y ${otros} van bien.${otro} ${FRASE[c]}.${bloqueo(c)}`; };
    if (lat.length && !bien(lat) && bien(cas) === cas.length && cas.length) return unas(lat, "las latinas", cas, "las de castellano");
    if (cas.length && !bien(cas) && bien(lat) === lat.length && lat.length) return unas(cas, "las de castellano", lat, "las latinas");
    const todas = [...lat, ...cas, ...azar];
    if (todas.length && !bien(todas)) { const c = porque(todas); return `Ahora mismo no funciona ninguna película: el servidor ${FRASE[c]}.${c === "no_deja" ? " Suele ser porque la cuenta se está usando en otro sitio o ha caducado." : bloqueo(c)}`; }
    const raro = f => f && f.x.como === "bien" && /HEVC|Vision|AV1|DTS|TrueHD/.test(`${f.x.video} ${f.x.audio}`) ? [f.x.video, f.x.audio].filter(v => /HEVC|Vision|AV1|DTS|TrueHD/.test(v || "")).join(" y ") : "";
    if (esta && esta.x.como !== "bien") return bien(todas) === todas.length ? `Es solo esta película: ${esta.x.como === "no_esta" ? "tu proveedor ya no la tiene" : `su servidor ${FRASE[esta.x.como].replace("las tiene", "la tiene").replace("verlas", "verla")}`}. Las demás que se han probado funcionan.` : `Fallan esta y ${todas.length - bien(todas)} de las otras ${todas.length}: el servidor ${FRASE[porque(filas)]}.${bloqueo(porque(filas))}`;
    if (esta && raro(esta)) return `El servidor la manda bien, pero viene en ${raro(esta)}, que muchos aparatos no pueden con ello. Prueba en otro aparato o con otra versión.`;
    if (bien(todas) === todas.length) return `Ahora mismo todas contestan bien${esta ? ", también esta" : ""}. Si sigue sin verse, vuelve a intentarlo y copia este informe.`;
    return `Fallan ${todas.length - bien(todas)} de ${todas.length}: el servidor ${FRASE[porque(todas)]}.${faltan > 50 ? " Tu lista tiene películas que el proveedor ya ha quitado." : ""}${bloqueo(porque(todas))}`;
  },

  informe(r) {
    const letras = this.letras(r.filas), n = { esta: 0 }, d = new Date(r.cuando);
    const nombre = f => f.grupo === "esta" ? "La que falla" : `${{ Latino: "Latina", Castellano: "Castellano" }[f.grupo] || "Al azar"} ${n[f.grupo] = (n[f.grupo] || 0) + 1}`;
    return [`Telón ${Nativo.version?.() || ""}, ${ES_TELE ? "tele" : EN_ESCRITORIO ? "ordenador" : "móvil"}, ${d.toLocaleDateString("es-ES")} ${hora(d / 1000)}`, r.conclusion, "",
      ...r.filas.flatMap(f => [`${nombre(f)}${f.grupo === "esta" ? ` (${Catalogo.idioma(f.it) || "sin idioma"})` : ""}, número ${this.tramo(f.it.u)}: ${this.COMO[f.x.como].toLowerCase()} (${this.detalle(f.x, letras)})`,
        ...f.otros.map(x => `   en otro servidor: ${this.COMO[x.como].toLowerCase()} (${this.detalle(x, letras)})`)]),
      ...Object.entries(r.lista).map(([g, l]) => `Lista «${g}»: ${l.hay} películas; en el proveedor, ${l.igual} igual, ${l.cambiadas} cambiadas de sitio y ${l.faltan} que ya no están`),
      r.aMedias ? "(parado a medias)" : ""].filter((x, i) => x || i === 2).join("\n");
  },
  /** De qué parte del catálogo es, sin decir cuál («151 mil, mp4»). */
  tramo(u) { const m = /\/(\d+)\.(\w+)(?:\?.*)?$/.exec(u || ""); return m ? `${Math.floor(m[1] / 1000)} mil, ${m[2]}` : "—"; },
};
window.alMirarInicio = (id, r) => Comprobar._esperando[id]?.(typeof r === "string" ? JSON.parse(r) : r);
