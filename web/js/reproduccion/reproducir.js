/* =============================================================================
   reproduccion/reproducir.js — Abrir un canal, película o episodio.

   reproducir(clave, inicio, canales) decide dónde:
     · una tele elegida en «¿Dónde lo quieres ver?» → se le manda (pantallas/teles.js)
     · dentro de la app Android → lo reproduce Android (ExoPlayer: abre MKV, Dolby,
       directos con pausa…). Aquí solo se le pasan los datos (reproducirNativo).
     · en un navegador (tele LG, más adelante) → reproductor web (web.js)
   inicio: segundos; -1 = "donde lo dejé". canales: para cambiar de canal con ▲ ▼.
   ============================================================================= */

/** Lo que se está reproduciendo (y lo que usa el reproductor web). */
const rep = { datos: null, hls: null, canales: [], guardar: null, ocultar: null, abierto: -1e9 };

/** ¿Se acaba de abrir algo en el reproductor de la app? Con dos toques seguidos Android abría dos, uno encima del otro: el segundo no cuenta. */
const abriendose = () => performance.now() - rep.abierto < 1200;
function abrirEnLaApp(datos) { rep.abierto = performance.now(); Nativo.reproducir(JSON.stringify(datos)); }

async function reproducir(clave, inicio = 0, canales = null) {
  const it = Catalogo.porClave.get(clave);
  if (it?.web && !it.u) return abrirOficial(it);                   // solo se ve en YouTube o en la web de la cadena
  if (!(ES_MOVIL && Teles.elegida()) && enElAparato(clave)) return reproducirNativo(clave, inicio);      // descargada: ni internet ni cuenta, nada que preguntar
  if (Fuentes.aparte(clave)) {                                    // de otra fuente: tu cuenta no se toca, no hay nada que preguntar
    if (ES_MOVIL && Teles.elegida()) return enviarATele(clave, inicio);
    return EN_APP ? reproducirNativo(clave, inicio, canales) : reproducirWeb(clave, inicio, canales);
  }
  if (ES_MOVIL && Teles.elegida()) return enviarATele(clave, inicio);
  // Canal en abierto con emisión gratuita oficial (datos/abierto.js): si la cuenta está ocupada
  // (u ocupada grabando), se ve gratis sin preguntar nada y sin quitarle la conexión a nadie
  if (EN_APP && Abierto.urlDe(clave)) {
    const c = Conexion.yaSabido();
    Conexion.refrescarLuego();
    const ocupada = !reproductorAbierto() && !Conexion.viendoAqui && (!!Grabaciones.enCurso() || !!(c && !c.libre));
    if (ocupada) nota("Tu cuenta está en uso: se ve la emisión gratuita oficial");
    return reproducirNativo(clave, inicio, canales, ocupada);
  }
  if (!(await permitirConexion(clave))) return;                         // ¿la conexión está libre? (pantallas/cuenta.js)
  if (EN_APP) return reproducirNativo(clave, inicio, canales);
  return reproducirWeb(clave, inicio, canales);
}

/**
 * Direcciones de un canal en tu cuenta: primero la de la lista (.ts), que es una sola conexión y se cierra al momento al salir; con HLS el
 * proveedor sigue contándola un buen rato después de cerrar. La segunda es la misma en HLS, por si el proveedor no da la primera.
 * Si él dice en qué formatos los da (Proveedor.estado), solo en esos. En un navegador, al revés: casi ninguno abre un .ts.
 */
function urlsDe(url, directo) {
  if (!directo) return Servidores.para(url);                    // (pelis y capítulos: también en los otros servidores de la cuenta)
  const hls = Catalogo.candidatosHLS(url).filter(u => u !== url);
  if (!EN_APP) return [...hls, url];
  const f = url.includes("{U}") ? Proveedor._estado?.formatos || [] : [], esHls = extension(url) === "m3u8";
  if (!hls.length || esHls) return [url];
  if (f.length && !f.includes("ts") && f.includes("m3u8")) return [hls[0]];
  return f.length && !f.includes("m3u8") ? [url] : [url, hls[0]];
}

/**
 * Los canales por los que se va con ▲ ▼: los que se dicen o, si solo se sabe el que se abre (desde su programación, un partido que da
 * un solo canal…), los de su grupo. En listas enormes, los 300 de alrededor: Android no deja pasarle más al reproductor.
 */
function canalesPara(clave, canales) {
  const it = Catalogo.porClave.get(clave);
  let l = canales?.length > 1 && canales.includes(clave) ? canales : Catalogo.items.filter(i => i.d && i.u && i.g === it?.g).map(i => i.c);
  if (!l.includes(clave)) l = [clave];
  const de = Math.max(0, Math.min(l.indexOf(clave) - 150, l.length - 300));
  return l.slice(de, de + 300);
}

/**
 * ocupada: la cuenta está en uso en otro sitio. Entonces solo se ven (y se pasan para ▲ ▼)
 * los canales con emisión gratuita: cambiar a otro le quitaría la conexión a quien la usa.
 */
function reproducirNativo(clave, inicio = 0, canales = null, ocupada = false) {
  const d = abriendose() ? null : datosReproduccion(clave);
  if (!d) return;
  if (inicio === -1) inicio = d.pos || 0;
  rep.datos = Object.assign(d, { clave });
  // Directos: se pasa también la lista de canales de la sección para cambiar con ▲ ▼
  if (d.directo) canales = canalesPara(clave, canales || rep.canales);
  const lista = d.directo ? canales.map(c => {
    const it = Catalogo.porClave.get(c);
    if (!it || !it.u) return null;
    const { urls, gratis, libre, gi } = Abierto.urlsCanal(c, it.u, ocupada);
    if (ocupada && !gratis && c !== clave) return null;
    return { c, n: it.n, u: urls, gi, a: textoAhora(c), g: gratis, l: !!libre, ...programaAhora(c) };
  }).filter(Boolean) : [];
  if (canales) rep.canales = canales;
  rep.enviados = lista;                                         // lo que se le ha pasado al reproductor (ver alCanalReproductor)
  const bajada = enElAparato(clave);                            // del propio aparato: no gasta la cuenta (ni sale «en uso» en los demás)
  const { urls, gratis, libre, gi = -1 } = bajada ? { urls: [bajada], gratis: true, libre: true }
    : d.directo ? Abierto.urlsCanal(clave, d.url, ocupada) : { urls: urlsDe(d.url, false), gratis: Fuentes.aparte(clave), libre: Fuentes.aparte(clave) };
  d.urls = urls; d.bajada = !!bajada; d.gi = gi; d.libre = !!libre;
  if (bajada && d.siguiente && !navigator.onLine && !enElAparato(d.siguiente)) d.siguiente = null, d.sig = "";      // sin internet, el siguiente solo si también está bajado
  const soltado = gratis ? 0 : Conexion.soltada();              // cuándo se cerró lo último que gastaba la cuenta: puede que el proveedor aún lo cuente
  // Lo gratuito no ocupa la cuenta: no se apunta como «viendo» (no cuenta para la conexión)
  if (!gratis) Conexion.avisarViendo(d.sub && !d.directo ? `${d.titulo} · ${d.sub.split(", ")[0]}` : d.titulo);
  abrirEnLaApp({
    clave, titulo: d.titulo, sub: capituloCorto(d.sub || ""), directo: d.directo, gratis, libre: !!libre, subtitulos: d.subtitulos || [],
    sig: capituloCorto(d.sig || ""),             // el capítulo que viene, para la tarjeta del final
    imagen: (i => /^http/.test(i || "") ? i : "")(Catalogo.imagen((Catalogo.episodios.get(clave)?.serie || Catalogo.porClave.get(clave))?.l)), bajada: !!bajada,
    urls, gi,                                    // gi: cuál de ellas es la emisión gratuita (-1: ninguna)
    soltado, inicio, canales: lista, ahora: d.directo ? textoAhora(clave) : "",
    teles: ES_MOVIL ? Teles.lista.filter(t => Teles.sinTelon(t) || Teles.conectada(t)) : [],          // móvil: botón «Transmitir» en el reproductor
    // Mientras se ve algo de la cuenta, el reproductor lo repite en casa cada minuto (la web no puede: con el vídeo delante, el móvil la duerme)
    casa: { puntos: ES_TELE ? [] : Conexion.puntos(), },
    desfase: d.directo ? 0 : Desfases.de(clave), // el sonido que se ha ajustado a mano en este título (segundos)
    vez: rep.vez = (rep.vez || 0) + 1,           // cuál es este: al cerrarse dice cuál era (puede haberse abierto ya otro)
    ajustes: Ajustes.valores,                    // idioma de audio, subtítulos, minutos de directo
  });
  if (d.directo) Vivo.empezar(clave);            // «Datos del partido» (panel.js)
}

/** Las películas con el sonido movido: lo que se ha ajustado en cada una, en este aparato. */
const Desfases = {
  de: clave => leerJSON("desfases", {})[clave] || 0,
  poner(clave, s) {
    const l = leerJSON("desfases", {});
    delete l[clave]; if (s) l[clave] = s;                        // (la última, al final: así las que sobran son las más antiguas)
    localStorage.setItem("desfases", JSON.stringify(Object.fromEntries(Object.entries(l).slice(-300))));
  },
};
window.alAjustarSonido = (clave, s) => Desfases.poner(clave, +s || 0);

/** Un canal que la cadena solo emite en su web o en YouTube: se abre allí. */
function abrirOficial(it) {
  if (!/^https?:\/\//i.test(it.web)) return;                      // solo páginas web: nada de otros programas
  const yt = /youtu/i.test(it.web);
  nota(`«${it.n}» se abre en ${yt ? "YouTube" : "la web de la cadena"}`);
  Perfil.visto(it.c);
  abrirFuera(it.web);
}

/** Lo mismo, por partes, para el faldón de la tele: qué echan (pt), de cuándo a cuándo (pi, pf) y lo siguiente (ps, desde psi). */
function programaAhora(clave) {
  const p = Catalogo.programa(clave), [, s] = Catalogo.ahora(clave), b = Catalogo.epg.base;
  return { ...(p ? { pt: p.t, pi: p.ini, pf: p.fin } : {}), ...(s ? { ps: `${tituloPrograma(s[2])}, a las ${hora(b + s[0] * 60)}`, psi: b + s[0] * 60 } : {}) };
}

/** "Ahora: Telediario (hasta 21:30) · Después: El tiempo" para el rótulo del canal. */
function textoAhora(clave) {
  const [a, s] = Catalogo.ahora(clave), b = Catalogo.epg.base;
  if (!a && !s) return "";
  return (a ? `Ahora: ${a[2]} (hasta ${hora(b + a[1] * 60)})` : "") + (s ? `${a ? "\n" : ""}Después: ${hora(b + s[0] * 60)} ${s[2]}` : "");
}

/** Un capítulo con su nombre, si se sabe (TMDB, el proveedor o tu servidor): "S01 E04, La promesa". */
function conNombre(serie, e) {
  const nombre = Detalle.temporadaSabida(serie, e.temp)[e.n]?.titulo || Proveedor.capitulosSabidos(serie.c)[`${e.temp}|${e.n}`]?.titulo || (e.tit ? limpiarTituloCapitulo(e.tit, serie.n) : "");
  return e.t + (nombre ? ", " + nombre : "");
}

/** Todo lo necesario para reproducir algo del catálogo (y lo apunta como visto). */
function datosReproduccion(clave) {
  const x = Catalogo.episodios.get(clave);
  if (x) {
    Perfil.visto(x.serie.c); Perfil.ultimoEp(x.serie.c, clave);
    const sig = Catalogo.siguiente(clave), p = Perfil.progreso(clave);
    return { url: x.ep.u, ext: extension(x.ep.u), directo: false, hls: [], pos: p ? p.pos : 0,
      titulo: x.serie.n, sub: conNombre(x.serie, x.ep), siguiente: sig ? sig.c : null, sig: sig ? conNombre(x.serie, sig) : "",
      fav: Perfil.esFav(x.serie.c), clave_fav: x.serie.c };
  }
  const it = Catalogo.porClave.get(clave);
  if (!it || !it.u) return null;
  Perfil.visto(clave);
  const [ahora, despues] = it.d ? Catalogo.ahora(clave) : [null, null], p = Perfil.progreso(clave);
  return { url: it.u, ext: extension(it.u), directo: it.d, hls: it.d ? Catalogo.candidatosHLS(it.u) : [],
    pos: p ? p.pos : 0, titulo: it.n, sub: "", subtitulos: it.subtitulos, ahora: ahora && ahora[2], despues: despues && despues[2],
    siguiente: null, fav: Perfil.esFav(clave), clave_fav: clave };
}

/** Tele: poner "Seguir viendo" en la pantalla de inicio de Google TV. */
function publicarSeguirViendo() {
  if (!ES_TELE || !EN_APP || !Nativo.seguirViendo) return;
  const items = Perfil.seguirViendo().map(([clave, [pos, dur, ts]]) => {
    const x = Catalogo.episodios.get(clave), it = x ? x.serie : Catalogo.porClave.get(clave);
    if (!it) return null;
    const img = Catalogo.imagen(it.l);
    return { clave, titulo: it.n, episodio: x ? x.ep.t : "", pos, dur, ts: ts || Date.now() / 1000,
      imagen: img && img.startsWith("http") ? img : "" };
  }).filter(Boolean);
  Nativo.seguirViendo(JSON.stringify(items));
}

/** Pelis y capítulos: por dónde vas, de vez en cuando mientras se ve (por si se apaga el aparato) o al poner otra cosa encima. */
window.alGuardarSitio = (clave, pos, dur) => Perfil.guardarProgreso(clave, pos, dur);

/** Android: una peli o serie se queda en segundo plano (o vuelve): la conexión de la cuenta se suelta (o se coge otra vez). */
window.alSoltarConexion = soltada => {
  if (soltada && Conexion.viendoAqui) { rep.enPausa = Conexion.queAqui; Conexion.avisarViendo(""); }
  else if (!soltada && rep.enPausa) { Conexion.avisarViendo(rep.enPausa); rep.enPausa = ""; }
};

/** El reproductor avisa: en este canal ya hay imagen, por la dirección i. La próxima vez se abre directamente por ella, y en casa solo
 *  sale «en uso» si de verdad gasta la cuenta (puede haber acabado en la emisión gratuita, o al revés). */
window.alVerseCanal = (clave, i) => {
  const c = (rep.enviados || []).find(x => x.c === clave), d = rep.datos?.clave === clave ? rep.datos : null;
  const urls = d?.urls || c?.u, gi = d ? d.gi : c?.gi ?? -1, it = Catalogo.porClave.get(clave);
  if (!urls || !it?.d || it.fu) return;
  const via = Abierto.viaDe(urls, i, gi);
  Funciona.seVe(clave, via);
  Conexion.cambiarViendo(via === "g" ? "" : c?.n || it.n);
};

/** Android avisa al cerrar el vídeo: se guarda por dónde ibas, se apunta qué funcionó
 *  y, si acabó un episodio (o se pidió el siguiente antes de acabar), se pone. */
window.alSalirDelReproductor = (clave, pos, dur, terminado, resultado) => {
  // Era otro que se ha cerrado al poner uno nuevo (la ventana flotante): solo se guarda por dónde iba
  if (resultado?.vez && resultado.vez !== rep.vez) { if (dur > 0 && !Catalogo.porClave.get(clave)?.d) Perfil.guardarProgreso(clave, pos, dur); return; }
  Vivo.parar(); rep.enPausa = ""; rep.abierto = -1e9;
  const d = rep.datos;
  // Apuntar qué ha funcionado y qué no (para ocultar o marcar lo caído)
  if (resultado) { (resultado.bien || []).forEach(c => Caidos.bien(c)); (resultado.fallos || []).forEach(c => Caidos.fallo(c)); }
  if (resultado) { const bien = resultado.bien || [], libre = Conexion.yaSabido(300)?.libre !== false; bien.forEach(c => Funciona.bien(c)); if (libre && navigator.onLine) (resultado.fallos || []).filter(c => !bien.includes(c)).forEach(c => Funciona.noVa(c)); }
  if (d && !d.directo && resultado?.bien?.length && resultado.va >= 0) Servidores.apuntar(d.urls?.[resultado.va]);       // de dónde ha venido
  if (!d?.directo && dur > 0) Perfil.guardarProgreso(clave, pos, dur);           // (sin d: la página se ha vuelto a cargar mientras se veía)
  if (Conexion.viendoAqui) Conexion.avisarViendo("");    // (lo gratuito no se apuntó: no hay nada que soltar)
  publicarSeguirViendo();
  if (Catalogo.porClave.get(clave)?.d) Perfil.visto(clave);          // el canal en el que se acabó, aunque se entrara por otro
  if (d?.siguiente && (resultado?.siguiente || (terminado && Ajustes.valores.siguiente))) return d.bajada ? reproducir(d.siguiente, 0) : reproducirNativo(d.siguiente, 0);      // (de uno descargado a otro que no: la cuenta puede estar ocupada)
  // No ha habido manera: por qué, y qué se puede hacer (pantallas/nosve.js)
  if (resultado?.fallo && d && !d.directo) setTimeout(() => NoSeVe.tras(clave, resultado.fallo), 60);
  // En las secciones todo sigue igual (filtro, sitio, selección); solo cambia lo que va por lo último visto
  if (location.hash.startsWith("#/s/") && estado.seccion !== "Guardado") { if (estado.filtros.orden === "vistos") refrescarLista(); return; }
  repintarSinMover();                                // repintar "Seguir viendo", etc., en el mismo sitio
};

/** Tele: si un móvil mandó algo (su lista o un vídeo), atenderlo. Lo entrega la app Android. */
window.revisarPendiente = async () => {
  if (!EN_APP) return;
  const l = Nativo.listaPendiente ? Nativo.listaPendiente() : "";
  if (l) { const f = JSON.parse(l); if (await aceptarLista(f)) recibirLista(f); return; }
  const p = Nativo.pendiente();
  if (!p) return;
  const { clave, inicio, partido } = JSON.parse(p);
  if (!Perfil.id) {                           // sin perfil abierto: el último usado o el primero
    const perfiles = await perfilesDisponibles();
    const id = perfiles.find(x => x.id === estado.perfil)?.id || perfiles[0]?.id;
    if (id) { estado.perfil = id; await Perfil.abrir(id); }
  }
  if (partido) return alPulsarAviso({ partido });               // de una notificación
  // De otra fuente que aquí no está: hay que añadirla también en este aparato
  if (!Catalogo.porClave.has(clave) && !Catalogo.episodios.has(clave)) return nota("Eso no está en este aparato. Añádelo en Ajustes → Listas y contenido");
  // Directos: los canales del mismo grupo, para poder cambiar con ▲ ▼
  const it = Catalogo.porClave.get(clave);
  const canales = it?.d ? Catalogo.items.filter(i => i.d && i.g === it.g).map(i => i.c) : null;
  reproducirNativo(clave, inicio, canales);
};
