/* =============================================================================
   arranque.js — Se carga el último y pone la app en marcha.

   1. Lo guardado en el aparato (lista, carátulas, guía): al instante.
   2. Si es la primera vez, elegir la lista.
   3. En segundo plano: sincronizar perfiles, carátulas que falten, guía y lista
      al día, avisos. Todo con temporizadores largos (la tele puede estar días abierta).
   ============================================================================= */

/** Se descorre el telón: ya hay algo que enseñar. */
function abrirTelon() {
  const t = $("#telon");
  if (!t) return;
  requestAnimationFrame(() => requestAnimationFrame(() => { t.classList.add("abierto"); setTimeout(() => t.remove(), 900); }));
}

async function arrancar() {
  // Perfiles al día con los demás aparatos (también la primera vez: así salen los que
  // ya hay en la tele). El móvil antes busca las teles; al encontrarlas, sincroniza.
  if (ES_TELE) Sync.ahora(); else Teles.buscar();

  const pendiente = EN_APP && Nativo.listaPendiente ? Nativo.listaPendiente() : "";
  const hayLista = await iniciarDatos(), mandada = pendiente && JSON.parse(pendiente);
  if (mandada && (!hayLista || await aceptarLista(mandada))) { esperarPerfil(); return recibirLista(mandada); }      // un móvil mandó su lista
  if (!hayLista) { esperarPerfil(); return pantallaLista(true); }          // primera vez

  if (estado.perfil) await Perfil.abrir(estado.perfil);
  await enrutar();
  ponerEnMarcha();
}

/** Primera vez: lo de segundo plano empieza en cuanto haya lista y perfil (sin tener que cerrar y abrir la app). */
function esperarPerfil() { Eventos.escuchar("perfil", () => { if (Catalogo.items.length) setTimeout(ponerEnMarcha, 1000); }); }

let enMarcha = false;
function ponerEnMarcha() {
  if (enMarcha) return;
  enMarcha = true;
  Diez.luego();
  Meta.empezar();                                   // carátulas, sinopsis y notas que falten
  retomarActualizacion();                           // ¿se quedó una actualización a medias? (Android cierra la app al dar el permiso)
  setTimeout(avisarVersion, 6000);                  // ¿hay una versión nueva de la app?
  setInterval(() => { if (!document.hidden) avisarVersion(); }, 6 * 3600_000);
  setTimeout(() => { Fuentes.actualizar(); Gratis.comprobar().catch(() => {}); }, 8000);      // las demás listas, cada 12 h
  if (EN_APP) Abierto.empezar();                    // canales en abierto: su emisión gratuita oficial (1 vez al día)
  Vigilancia.configurar();                          // móvil: avisos si usan la cuenta fuera de casa (si está activado)
  setTimeout(avisoClaveTmdb, 4000);                 // sin clave de TMDB: explicarlo una vez
  Deportes.actualizar().catch(() => {});            // fútbol: partidos de hoy y mañana (escudos en los canales)
  Avisos.vigilar();                                 // avisos con la app abierta (móvil)
  if (HAY_EMISOR && Nativo.emision()) { const e = JSON.parse(Nativo.emision()); if (e.activa) Transmitir.recibir(e); }      // se estaba transmitiendo a una tele y Android había cerrado la interfaz
  setTimeout(() => Cortafuegos.mirar(), 15_000);    // Windows: ¿pueden llegar los móviles a este ordenador?
  setTimeout(() => Informes.mandarPendientes(), 20_000);   // avisos de fallos que se quedaron sin salir
  publicarSeguirViendo();
  Lista.actualizarSiToca();                         // la lista, si es una dirección, cada 12 h
  Guia.actualizar();                                // la guía, como mucho cada 12 h

  Proveedor.estado();                               // ¿el proveedor dice cómo está la cuenta? (caducidad…)
  setInterval(() => { if (!document.hidden) Sync.ahora(); }, ES_TELE ? 60_000 : 120_000);
  Conexion.vigilar();                               // móvil: ¿la conexión está libre? (cada 30 s, en segundo plano)
  setInterval(() => { Guia.actualizar(); Lista.actualizarSiToca().then(() => Fuentes.actualizar()); if (EN_APP) Abierto.empezar(); }, 3 * 3600_000);
  // Partidos: cada 30 min (lo ya guardado vale 30 min, así que casi nunca se pregunta a ESPN) y al cambiar el día
  let diaDeportes = hoyTexto();
  setInterval(() => { if (!document.hidden || hoyTexto() !== diaDeportes) { diaDeportes = hoyTexto(); Deportes.actualizar().catch(() => {}); } }, 30 * 60_000);
  window.revisarPendiente();                        // tele: ¿llegó algo desde un móvil?
}

arrancar().then(() => { if (EN_IPHONE) Nativo.interfazBien?.(); }).finally(abrirTelon);      // (iPhone: la interfaz descargada funciona; si no lo dice, vuelve a la de la app)
