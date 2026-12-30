/* =============================================================================
   pantallas/ajustes.js — Ajustes, como en cualquier app: grupos de filas con su
   valor a la derecha. Una fila abre una ventanita con opciones (OPCIONES_AJUSTES)
   o hace algo (ACCIONES_AJUSTES; si borra datos, pide confirmación).
   Arriba, lo que usa cualquiera; lo técnico y lo que borra datos solo sale con
   «Mostrar opciones de desarrollador».
   Para un ajuste nuevo: su valor por defecto en Ajustes (base.js), sus opciones
   aquí y una fila elegir(...) en el grupo que toque.
   ============================================================================= */

// Opciones de cada ajuste: [valor, texto]
const OPCIONES_AJUSTES = {
  audio: [["es", "Español"], ["en", "Inglés"], ["orig", "Original del vídeo"]],
  pantallaCompleta: [[true, "Sí"], [false, "No, en una ventana"]],
  subs: [["no", "Desactivados"], ["es", "Español"], ["en", "Inglés"]],
  retroceso: [[true, "Activado"], [false, "Desactivado (como VLC)"]],
  avisoAntes: [[0, "A la hora justa"], [5, "5 minutos antes"], [10, "10 minutos antes"], [15, "15 minutos antes"], [30, "30 minutos antes"]],
  avisoAntesProgramas: [[0, "A la hora justa"], [5, "5 minutos antes"], [10, "10 minutos antes"], [15, "15 minutos antes"], [30, "30 minutos antes"]],
  resultados: [[true, "Verlos"], [false, "Ocultarlos"]],
  minutos: [[5, "5 minutos"], [10, "10 minutos"], [20, "20 minutos"], [30, "30 minutos"]],
  stats: [[true, "Mostrar"], [false, "Ocultar"]],
  siguiente: [[true, "Activado"], [false, "Desactivado"]],
  ocultarCaidos: [[true, "Ocultar"], [false, "Mostrar con aviso"]],
  caratulas: [[true, "Activado"], [false, "Desactivado (solo al abrir una ficha)"]],
  tamano: [["pequeno", "Pequeño"], ["normal", "Normal"], ["grande", "Grande"]],
  abierto: [["ocupada", "Solo si la cuenta está en uso"], ["siempre", "Siempre que se pueda"], ["nunca", "Nunca"]],
  vigilarCuenta: [[false, "Desactivado"], [true, "Activado"]],
  deportes: [[true, "Activados"], [false, "Desactivados"]],
};

/** cuenta(1, "programa", "programas") → "1 programa" */
const cuenta = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const textoAjuste = k => (OPCIONES_AJUSTES[k].find(([v]) => String(v) === String(Ajustes.valores[k])) || [, ""])[1];

function mostrarAjustes() {
  // Si ya se estaba en Ajustes (se repinta tras cambiar algo), volver al mismo sitio y a la misma fila
  const repintando = !!$("#contenido .aj-grupo [data-elegir]");           // (otras pantallas, como Fuentes, también tienen grupos)
  const sitio = { y: scrollY, cont: $("#contenido")?.scrollTop || 0,
    fila: document.activeElement?.closest?.("[data-accion],[data-elegir]") };
  const clave = sitio.fila && (sitio.fila.dataset.accion ? `[data-accion="${sitio.fila.dataset.accion}"]` : `[data-elegir="${sitio.fila.dataset.elegir}"]`);
  estado.seccion = "";
  const c = marco("Ajustes", true);
  if (repintando) requestAnimationFrame(() => {
    scrollTo({ top: sitio.y }); if ($("#contenido")) $("#contenido").scrollTop = sitio.cont;
    const f = clave && $(clave);
    if (f) f.focus({ preventScroll: true });
  });
  // Fila que abre opciones / acción / solo información
  const elegir = (k, titulo, ayuda) => `<button class="aj-fila" data-elegir="${k}">
      <span class="txt"><b>${titulo}</b>${ayuda ? `<small>${ayuda}</small>` : ""}</span>
      <span class="valor">${esc(textoAjuste(k))}</span><span class="flecha-der">›</span></button>`;
  const accion = (id, titulo, ayuda, peligro) => `<button class="aj-fila ${peligro ? "peligro" : ""}" data-accion="${id}">
      <span class="txt"><b>${titulo}</b>${ayuda ? `<small>${ayuda}</small>` : ""}</span><span class="flecha-der">›</span></button>`;
  const info = (titulo, valor) => `<div class="aj-fila info"><span class="txt"><b>${titulo}</b></span><span class="valor">${valor}</span></div>`;
  const grupo = (titulo, filas) => !filas.some(Boolean) ? "" : `<section class="aj-grupo"><h2>${titulo}</h2><div class="aj-lista">${filas.filter(Boolean).join("")}</div></section>`;
  const ocultas = Teles.ocultas.length;

  const dev = !!Ajustes.valores.desarrollador;
  const interruptor = (id, titulo, ayuda, si) => `<button class="aj-fila" data-accion="${id}" role="switch" aria-checked="${!!si}"><span class="txt"><b>${titulo}</b>${ayuda ? `<small>${ayuda}</small>` : ""}</span>
      <span class="interruptor ${si ? "si" : ""}"></span></button>`;

  // Primero, lo que usa cualquiera. Lo técnico y lo que borra datos, detrás de «Opciones de desarrollador».
  c.innerHTML = `<div class="ajustes">
    ${grupo("Reproducción", [
      elegir("audio", "Audio preferido", "Si el vídeo trae varios idiomas"),
      elegir("subs", "Subtítulos", "Se ponen solos si el vídeo los trae"),
      elegir("siguiente", "Siguiente capítulo automático", "Al acabar uno, se pone el que viene"),
      EN_APP ? elegir("retroceso", "Pausa y retroceso en directo", "Para parar un canal o volver atrás") : "",
      EN_ESCRITORIO ? elegir("pantallaCompleta", "Abrir el vídeo a pantalla completa", "Con F o doble clic se cambia mientras lo ves") : "",
    ])}
    ${grupo("Tus gustos", [
      Catalogo.items.some(i => !i.d) ? accion("gustos-idioma", "Idioma de películas y series", esc(Gustos.OPCIONES.find(x => x[0] === Gustos.idioma())?.[1] || "")) : "",
      Catalogo.items.some(i => !i.d) ? accion("gustos-generos", "Géneros favoritos", esc(Gustos.generos().join(", ")) || "Ninguno todavía: elígelos para recibir mejores recomendaciones") : "",
    ])}
    ${Deportes.activo() ? grupo("Deportes", [
      accion("deportes-competiciones", "Competiciones que sigues", esc(Object.values(Deportes.competiciones()).map(c => c.n).join(", ")) || "Ninguna"),
      accion("deportes-elegir", "Deportes que sigues", esc(deportesSeguidos().join(", ") || "Ninguno")),
      elegir("resultados", "Resultados", "Cómo van los partidos, en las tarjetas y en su ficha"),
      accion("deportes-favoritos", "Equipos favoritos", esc(Deportes.favoritos().map(e => e.n).join(", ")) || "Ninguno todavía"),
      Comprobar.puede() && Lista.fuente ? accion("canales-partidos", "Comprobar los canales de los partidos", "Los que no van dejan de salir en ellos un rato") : "",
    ]) : ""}
    ${ES_MOVIL ? grupo("Avisos", [
      Deportes.activo() ? accion("avisos", "De tus equipos", resumenAvisosEquipos()) : "",
      accion("avisos-programas", "De programas", resumenAvisosProgramas()),
    ]) : ""}
    ${grupo("Perfil", [
      accion("avatar", "Avatar y color", Perfil.ficha ? esc(Perfil.ficha.nombre) : ""),
      accion("perfil", "Cambiar de perfil"),
    ])}
    ${grupo("Tu contenido y tu cuenta", [
      Proveedor.disponible === false ? "" : info("Conexión", `<span id="aj-conexion">Comprobando…</span>`),
      Proveedor.disponible === false ? "" : info("Caduca", `<span id="aj-caduca">…</span>`),
      accion("fuentes", "Listas y contenido", resumenFuentes()),
      accion("lista", Lista.fuente ? "Cambiar tu lista principal" : "Añadir tu lista", Lista.fuente ? (Lista.fuente.tipo === "url" ? "Desde una dirección" : esc(Lista.fuente.nombre || "Archivo"))
        + (Lista.fuente.fecha ? " · cargada el " + new Date(Lista.fuente.fecha).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "") : ""),
      ES_MOVIL ? accion("mandar-lista", "Mandar mi lista a otro aparato", "A una tele o un ordenador con la app, en la misma Wi‑Fi") : "",
      Comprobar.puede() && Catalogo.items.some(i => i.t === "Películas" && !i.fu) ? accion("comprobar", "Comprobar por qué no se ve una película", (c => c ? `La última que falló: ${esc((Catalogo.porClave.get(c) || Catalogo.episodios.get(c)?.serie).n)}` : "Prueba unas cuantas y dice qué contesta el servidor")(NoSeVe.ultima())) : "",
      accion("tmdb", "Carátulas y sinopsis: clave de TMDB", { propia: "Usando tu clave", incluida: "Usando la clave incluida en la app" }[ClaveTmdb.origen()] || "Sin clave: pon la tuya (es gratis)"),
    ])}
    ${grupo(ES_TELE ? "Esta tele" : EN_ESCRITORIO ? "Este ordenador" : "Este aparato", [
      ES_TELE && EN_APP ? elegir("tamano", "Tamaño de la interfaz", "Cuánto ocupa todo en la pantalla") : "",
      Lateral.puede() ? interruptor("menuOculto", "Esconder el menú", ES_TELE ? "Sale al pulsar ◀ en el borde izquierdo" : "Sale al llevar el ratón al borde izquierdo o a la T de arriba", Ajustes.valores.menuOculto !== false) : "",
      EN_ESCRITORIO && Nativo.abrirAlEncender ? interruptor("arranque", "Abrir al encender el ordenador",
        "Se queda junto al reloj, para que las grabaciones y los avisos funcionen siempre", Nativo.abrirAlEncender()) : "",
      (ES_TELE || EN_ESCRITORIO) && Nativo.miDireccion?.() ? info("Dirección en tu red", esc(Nativo.miDireccion().replace(/^https?:\/\/|:\d+\/?$/g, ""))) : "",
      (ES_TELE || EN_ESCRITORIO) && Nativo.permisos ? accion("permisos", "Aparatos con permiso", (n => n ? cuenta(n, "aparato de casa puede usar", "aparatos de casa pueden usar") + (ES_TELE ? " esta tele" : " este ordenador") : "Los móviles y ordenadores de casa que has aceptado aquí")(aparatosConPermiso().filter(x => x.si).length)) : "",
      Cortafuegos.estado === "cerrado" ? accion("cortafuegos", "Que los móviles encuentren este ordenador", "Windows no les deja llegar: pulsa para permitirlo") : "",
      HAY_MANDO ? accion("mando", "Usar el móvil como mando", "De la tele y del ordenador con la app, en la misma Wi‑Fi") : "",
      Actualizar.puede() ? accion("actualizar", "Actualizar la app", `Tienes la ${esc(Nativo.version())}${Actualizar.nueva() ? ` · <b class="hay-nueva">Hay una nueva: la ${esc(Actualizar.nueva().version)}</b>` : ""}`)
        : info("Versión", EN_IPHONE && Nativo.versionInstalada && Nativo.versionInstalada() !== Nativo.version() ? `${esc(Nativo.version())} (la app instalada es la ${esc(Nativo.versionInstalada())})` : EN_APP && Nativo.version ? esc(Nativo.version()) : `Web ${VERSION_APP}`),
      interruptor("desarrollador", "Mostrar opciones de desarrollador", "Ajustes técnicos, actualizar a mano y borrar datos", dev),
    ])}
    ${grupo("Ayuda", [
      accion("bienvenida", "Cómo funciona la app", "Un repaso rápido a todo lo que puedes hacer"),
      Informes.puede() ? accion("informar", "Avisar de un fallo o una mejora", (n => n ? cuenta(n, "aviso espera", "avisos esperan") + " a que haya conexión" : "Llega a quien hace la app. No hace falta tener cuenta en ningún sitio")(Informes.pendientes().length)) : "",
    ])}
    ${!dev ? "" : `<h1 class="aj-dev">Opciones de desarrollador</h1>
    ${EN_APP ? grupo("Directo", [
      Ajustes.valores.retroceso ? elegir("minutos", "Cuánto se puede retroceder", "Más minutos ocupan más sitio") : "",
      elegir("abierto", "Canales en abierto", `Ver gratis su emisión oficial sin gastar tu conexión${Abierto.cuantos() ? "" : " · cargando…"}`),
      EN_IPHONE ? "" : elegir("stats", "Datos técnicos en pantalla", "Velocidad, reserva y reconexiones"),
      Nativo.diagnostico ? accion("diagnostico", "Diagnóstico de reproducción", "Qué ha pasado en los últimos directos") : "",
    ]) : ""}
    ${Proveedor.disponible === false ? "" : grupo("Cuenta", [
      accion("conexion-detalle", "Mediciones de la conexión", "Qué dice el proveedor y qué se ve en casa"),
      Vigilancia.disponible() ? elegir("vigilarCuenta", "Avisar si usan mi cuenta fuera de casa", EN_IPHONE ? "Se mira cada 15 minutos con Telón abierto y, si está en segundo plano, cuando iOS lo permite" : "Se mira cada 15 minutos, aunque la app esté cerrada") : "",
      Vigilancia.disponible() && (Ajustes.valores.vigilarCuenta || Vigilancia.historial().length)
        ? accion("historial-cuenta", "Historial de uso de la cuenta", (n => n ? cuenta(n, "vez apuntada", "veces apuntadas") : "Todavía vacío")(Vigilancia.historial().length)) : "",
    ])}
    ${grupo("Contenido y datos", [
      Lista.fuente?.tipo === "url" ? accion("act-lista", "Actualizar la lista ahora", "Se actualiza sola cada 12 horas") : "",
      accion("guia", "Actualizar la guía de programación", "Se actualiza sola cada pocas horas"),
      elegir("caratulas", "Buscar carátulas y sinopsis", `<span id="aj-meta">${textoMeta()}</span>`),
      EN_APP && Nativo.ocupa ? `<div class="aj-fila info"><span class="txt"><b>Lo que ocupa Telón</b><small id="aj-ocupa">Midiendo…</small></span></div>` : "",
      elegir("ocultarCaidos", "Lo que no funciona", "Canales, pelis y series que han fallado varias veces"),
      accion("caidos", "Volver a mostrar lo marcado como caído", cuenta(Caidos.cuantos(), "elemento marcado", "elementos marcados")),
      elegir("deportes", "Datos de deportes", "Escudos, clasificación, alineaciones… (de ESPN, gratis y sin clave)"),
    ])}
    ${grupo("Aparatos de casa", [
      EN_APP ? accion("sync", "Sincronizar perfiles ahora", `<span id="aj-sync">${textoSync()}</span>`) : "",
      !ES_TELE && ocultas ? accion("teles", "Volver a mostrar teles ocultas", cuenta(ocultas, "quitada", "quitadas")) : "",
    ])}
    ${grupo("Borrar datos", [
      accion("fav", "Borrar favoritos", cuenta(Perfil.fav.length, "guardado", "guardados"), true),
      accion("prog", "Borrar «Seguir viendo»", cuenta(Object.keys(Perfil.prog).length, "a medias", "a medias"), true),
      accion("rec", "Borrar «Vistos recientemente»", cuenta(Perfil.rec.length, "elemento", "elementos"), true),
      puedeBajar() ? accion("bajadas", "Borrar todas las descargas", `Pelis y capítulos guardados en ${ESTE_APARATO}`, true) : "",
      accion("borrar-perfil", "Borrar este perfil", "Con sus favoritos y lo que estaba viendo", true),
    ])}`}
  </div>`;

  if ($("#aj-ocupa")) setTimeout(() => {
    const e = $("#aj-ocupa"); let o; try { o = JSON.parse(Nativo.ocupa()); } catch (x) { return e?.closest(".aj-fila").remove(); }
    if (e) e.textContent = [o.app && `la app, ${mb(o.app)}`, `tus datos${EN_ESCRITORIO ? "" : " y lo descargado"}, ${mb(o.datos)}`, `imágenes y temporales, ${mb(o.temporal)}`].filter(Boolean).join("; ");
  }, 50);
  Conexion.ahora(10).then(c => {
    if ($("#aj-conexion")) $("#aj-conexion").textContent = c ? textoConexion(c) : "El proveedor no lo indica";
    if ($("#aj-caduca")) $("#aj-caduca").textContent = c ? textoCaducidad(c) : "—";
  }).catch(() => {});
  c.querySelectorAll("[data-elegir]").forEach(b => b.onclick = () => elegirAjuste(b.dataset.elegir, b.querySelector("b").textContent));
  c.querySelectorAll("[data-accion]").forEach(b => b.onclick = () => accionAjuste(b.dataset.accion, b.querySelector("b").textContent));
}

/** «Burgos, Real Betis, 1 partido suelto» (o qué se puede hacer, si no hay ninguno). */
function resumenAvisosEquipos() {
  const eq = Avisos.algoDeEquipos() ? Avisos.equipos().map(e => e.n) : [], n = Avisos.lista().length - Avisos.programas().length;
  return [esc(eq.join(", ")), n ? cuenta(n, "partido suelto", "partidos sueltos") : ""].filter(Boolean).join(", ") || (EN_APP && Nativo.avisosGol ? "Partidos, goles y resultados. Ahora, ninguno" : "Sus partidos. Ahora, ninguno");
}
const resumenAvisosProgramas = () => (p => p ? cuenta(p, "programa", "programas") : "Cuando echen lo que te gusta. Ahora, ninguno")(Avisos.programas().length);

/** Ventanita con las opciones de un ajuste (la elegida, marcada). */
function elegirAjuste(k, titulo) {
  const actual = String(Ajustes.valores[k]);
  abrirDialogo(`<h3>${esc(titulo)}</h3>
    <div class="dlg-opciones">${OPCIONES_AJUSTES[k].map(([v, t]) =>
      `<button class="dlg-opcion ${String(v) === actual ? "activa" : ""}" data-v="${v}"><span class="marca">${String(v) === actual ? "✓" : ""}</span>${esc(t)}</button>`).join("")}</div>`,
    dlg => dlg.querySelectorAll("[data-v]").forEach(b => b.onclick = () => {
      const val = b.dataset.v;
      Ajustes.poner(k, val === "true" ? true : val === "false" ? false : /^\d+$/.test(val) ? +val : val);
      if (k === "tamano") aplicarTamano();
      if (k.startsWith("avisoAntes")) Avisos.programar();
      if (k === "resultados") Eventos.lanzar("deportes");
      if (k === "caratulas" && Ajustes.valores.caratulas) Meta.empezar();
      if (k === "abierto") { Abierto._porClave.clear(); if (Ajustes.valores.abierto !== "nunca" && !Abierto.cuantos()) Abierto.actualizar().catch(() => {}); }
      if (k === "vigilarCuenta") Vigilancia.configurar();
      if (k === "deportes") { Deportes.actualizar().catch(() => {}); Deportes.configurarAvisosGol(); }
      cerrarDialogo(true);
      if (location.hash.startsWith("#/avisos")) mostrarAvisos();
    }), ".activa");
}

/** Pide confirmación antes de algo que borra datos. */
function confirmar(titulo, texto, boton, hacer) {
  abrirDialogo(`<h3>${esc(titulo)}</h3><p>${texto}</p>
      <div class="dlg-botones"><button class="boton" data-no>Cancelar</button><button class="boton peligro" data-si>${boton}</button></div>`,
    dlg => {
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
      dlg.querySelector("[data-si]").onclick = async () => { await hacer(); if ($(".dialogo-capa")) cerrarDialogo(true); };
    }, "[data-no]");
}

/** Hace algo y vuelve a pintar Ajustes (con un aviso si se da). */
async function hechoEnAjustes(hacer, aviso) { await hacer(); if (aviso) nota(aviso); mostrarAjustes(); }

/** Los aparatos de casa que han llamado a este (Permisos.java, nativo/permisos.js): [{ k: clave, n: nombre, si }] */
const aparatosConPermiso = () => { try { return JSON.parse(Nativo.permisos() || "[]"); } catch (e) { return []; } };
function elegirPermisos() {
  const l = aparatosConPermiso().sort((a, b) => b.si - a.si || a.n.localeCompare(b.n, "es")), aqui = ES_TELE ? "esta tele" : "este ordenador";
  abrirDialogo(`<h3>Aparatos con permiso</h3>
    <p>Los que pueden mandar vídeos a ${aqui} y usarse de mando${ES_TELE ? ", y sincronizar los perfiles" : ""}. Pulsa uno para cambiarlo.</p>
    <div class="dlg-opciones">${l.map((x, i) => `<button class="dlg-opcion" data-i="${i}">${icono(x.si ? "visto" : "cerrar")} <span>${esc(x.n)} · ${x.si ? "con permiso" : "sin permiso"}</span></button>`).join("")
      || `<p class="nota-menu">Todavía ninguno. Cuando uno quiera entrar, saldrá aquí la pregunta.</p>`}</div>
    <div class="dlg-botones"><button class="boton" data-no>Cerrar</button></div>`,
    dlg => {
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo(true);
      dlg.querySelectorAll("[data-i]").forEach(b => b.onclick = () => {
        const x = l[b.dataset.i];
        abrirDialogo(`<h3>${esc(x.n)}</h3><p>${x.si ? `Puede usar ${aqui}.` : `No puede usar ${aqui}.`}</p>
          <div class="dlg-opciones"><button class="dlg-opcion" data-cambiar>${icono(x.si ? "cerrar" : "visto")} <span>${x.si ? "Quitarle el permiso" : "Darle permiso"}</span></button>
            <button class="dlg-opcion" data-olvidar>${icono("papelera")} <span>Olvidarlo: la próxima vez volverá a preguntar</span></button></div>
          <div class="dlg-botones"><button class="boton" data-no>Volver</button></div>`,
          d => {
            const despues = () => setTimeout(elegirPermisos, 60);
            d.querySelector("[data-no]").onclick = elegirPermisos;
            d.querySelector("[data-cambiar]").onclick = () => { Nativo.ponerPermiso(x.k, x.n, !x.si); despues(); };
            d.querySelector("[data-olvidar]").onclick = () => { Nativo.quitarPermiso(x.k); despues(); };
          });
      });
    });
}

/** Lo que hace cada fila de acción (data-accion). Reciben el título de la fila. */
const ACCIONES_AJUSTES = {
  fav: t => confirmar(t, "Se quitarán todos los favoritos de este perfil, en todos los aparatos.", "Borrar", () => Perfil.borrar("fav")),
  prog: t => confirmar(t, "Se olvidará por dónde ibas en todas las pelis y series.", "Borrar",
    () => { Perfil.borrar("prog"); publicarSeguirViendo(); }),
  rec: t => confirmar(t, "Se vaciará la lista de vistos recientemente.", "Borrar", () => Perfil.borrar("rec")),
  "borrar-perfil": t => confirmar(t, "Se borrará este perfil, con sus favoritos y lo que estaba viendo (también en los demás aparatos de casa).", "Borrar",
    async () => { await borrarPerfil(estado.perfil); await cerrarDialogo(); salirDelPerfil(); }),
  bajadas: t => confirmar(t, `Se borrarán de ${ESTE_APARATO} todas las pelis y capítulos descargados.`, "Borrar todo",
    () => { for (const k of Object.keys(bajadas())) Nativo.borrarDescarga(k); }),
  "canales-partidos": () => NoSeVe.canales(),
  informar: () => Informar.abrir(),
  cortafuegos: () => Cortafuegos.ofrecer(true),
  permisos: () => elegirPermisos(),
  caidos: () => hechoEnAjustes(() => Caidos.olvidar(), "Se vuelve a mostrar todo"),
  teles: () => hechoEnAjustes(() => { Teles.ocultas = []; localStorage.setItem("teles_ocultas", "[]"); }, "Teles visibles otra vez"),
  perfil: () => elegirOtroPerfil(),
  avatar: () => Perfil.ficha && elegirAvatar(Perfil.ficha, () => { pintarAvatarCabecera(); mostrarAjustes(); }),
  arranque: () => hechoEnAjustes(async () => {
    const si = !Nativo.abrirAlEncender();
    Nativo.ponerAbrirAlEncender(si); await new Promise(ok => setTimeout(ok, 150));
    nota(si ? "Se abrirá sola al encender el ordenador" : "Ya no se abrirá sola");
  }),
  mando: () => ir("#/mando"),
  avisos: () => ir("#/avisos"),
  "avisos-programas": () => ir("#/avisos/programas"),
  "deportes-elegir": () => elegirDeportes(),
  "gustos-idioma": () => elegirIdioma(),
  "gustos-generos": () => elegirGeneros(),
  bienvenida: () => Bienvenida.abrir(),
  menuOculto: () => { Ajustes.poner("menuOculto", Ajustes.valores.menuOculto === false); Lateral.aplicar(); mostrarAjustes(); },
  desarrollador: () => { Ajustes.poner("desarrollador", !Ajustes.valores.desarrollador); mostrarAjustes(); },
  lista: () => ir("#/lista"),
  fuentes: () => ir("#/fuentes"),
  actualizar: async () => {
    nota("Mirando si hay una versión nueva…");
    try { const v = await Actualizar.mirar(true); if (v) dialogoActualizar(v); else nota("Ya tienes la última versión"); }
    catch (e) { nota("No se ha podido mirar. ¿Hay internet?"); }
  },
  "mandar-lista": () => mandarListaATele(),
  sync: () => hechoEnAjustes(async () => {
    nota("Sincronizando…");
    Sync.fallidos.clear();
    if (!ES_TELE) Teles.buscar();
    await Sync.ahora();
    nota(Sync.ultimoError ? "No se pudo: " + Sync.ultimoError : Sync.ultima ? "Perfiles al día" : "No hay ninguna tele con la app en esta Wi‑Fi");
  }),
  "deportes-favoritos": () => elegirEquiposFavoritos(),
  "deportes-competiciones": () => elegirCompeticiones(),
  tmdb: () => pedirClaveTmdb(),
  comprobar: () => NoSeVe.comprobar(),
  "conexion-detalle": () => detalleConexion(),
  "act-lista": () => hechoEnAjustes(async () => {
    nota("Descargando la lista…");
    nota(await Lista.actualizarSiToca(true) ? "Lista actualizada" : "No se pudo descargar la lista");
  }),
  guia: () => hechoEnAjustes(async () => {
    nota("Descargando la guía…");
    const ok = await Guia.actualizar(true).catch(() => false);
    nota(ok ? "Guía actualizada" : "No se pudo descargar la guía");
  }),
  "historial-cuenta": () => {
    const h = Vigilancia.historial();
    const dia = t => nombreDia(t, { weekday: "short", day: "numeric", month: "short" });
    const filas = h.map(e => `<li class="${e.fuera ? "fuera" : ""}"><b>${dia(e.desde)}, ${hora(e.desde / 1000)}–${e.hasta ? hora(e.hasta / 1000) : "ahora"}</b>
      <span>${e.fuera ? "⚠ " : ""}${esc(e.donde)}</span></li>`).join("");
    abrirDialogo(`<h3>Historial de uso de la cuenta</h3>
      ${filas ? `<ul class="historial-cuenta" tabindex="0">${filas}</ul>` : `<p>Todavía no se ha apuntado nada. Se mira cada 15 minutos mientras esté activado.</p>`}
      <div class="dlg-botones">${filas ? `<button class="boton peligro" data-borrar>Borrar historial</button>` : ""}<button class="boton" data-no>Cerrar</button></div>`,
      dlg => {
        dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
        const b = dlg.querySelector("[data-borrar]");
        if (b) b.onclick = async () => { Nativo.borrarHistorialCuenta(); await cerrarDialogo(); mostrarAjustes(); };
      }, "[data-no]");
  },
  diagnostico: () => {
    const t = Nativo.diagnostico() || "Todavía no hay nada apuntado. Ve un canal un rato y vuelve aquí.";
    abrirDialogo(`<h3>Diagnóstico de reproducción</h3><pre class="diag" tabindex="0">${esc(t)}</pre>
      <div class="dlg-botones">${Informes.puede() ? `<button class="boton" data-avisar>Avisar de un fallo</button>` : ""}<button class="boton" data-no>Cerrar</button></div>`,
      dlg => {
        dlg.querySelector("[data-avisar]")?.addEventListener("click", () => Informar.abrir());
        const pre = dlg.querySelector("pre"); pre.scrollTop = pre.scrollHeight;     // lo último, abajo
        dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
      }, "pre.diag", "grande");
  },
};
const accionAjuste = (id, titulo) => ACCIONES_AJUSTES[id]?.(titulo);

/** Tamaño de la interfaz en la tele: cuántos píxeles "de web" caben a lo ancho. */
function aplicarTamano() {
  if (!(EN_APP && ES_TELE)) return;
  localStorage.setItem("tamano", Ajustes.valores.tamano);
  location.reload();                                    // el ancho se fija al cargar (index.html)
}

/** Textos de Ajustes que cambian solos: se actualizan en su sitio, sin repintar la pantalla
 *  (así no se pierde por dónde ibas ni lo seleccionado). */
const textoMeta = () => (({ hechos, total }) => `${hechos.toLocaleString("es-ES")} de ${total.toLocaleString("es-ES")}${Meta.trabajando ? " · buscando…" : ""}`)(Meta.progreso());

const textoSync = () => Sync.destinos().length || ES_TELE
  ? (Sync.ultima ? "Al día · " + new Date(Sync.ultima).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })
    : Sync.ultimoError ? "Sin respuesta: " + esc(Sync.ultimoError) : "Con las teles de casa que tengan la app")
  : "No hay ninguna tele con la app en esta Wi‑Fi";

function refrescarTextosAjustes() {
  if ($("#aj-meta")) $("#aj-meta").textContent = textoMeta();
  if ($("#aj-sync")) $("#aj-sync").innerHTML = textoSync();
}

Eventos.escuchar("meta", refrescarTextosAjustes);

/** Competiciones que sigue el perfil: la lista por grupos, con buscador. Las que sigues, con ✓. */
function elegirCompeticiones() {
  const fila = (id, n) => `<button class="equipo-fila comp-fila ${Deportes.sigue(id) ? "elegido" : ""}" aria-pressed="${!!Deportes.sigue(id)}" data-id="${esc(id)}">
      ${logoLiga(id) ? `<img src="${esc(logoLiga(id))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : `<span class="sin-logo"></span>`}<span>${esc(n)}</span>
      <b class="marca-si">${Deportes.sigue(id) ? "✓" : "＋"}</b></button>`;
  const pintar = (filtro = "") => {
    const f = normalizar(filtro), grupos = {};
    for (const [id, [n, g]] of Object.entries(COMPETICIONES))
      if (!f || normalizar(`${n} ${g} ${id}`).includes(f)) (grupos[g] = grupos[g] || []).push(fila(id, n));
    $(".lista-equipos").innerHTML = Object.entries(grupos).map(([g, l]) => `<h4>${esc(g)}</h4>${l.join("")}`).join("") || "<p>Ninguna con ese nombre</p>";
    $(".lista-equipos").querySelectorAll(".comp-fila").forEach(b => b.onclick = () => {
      const id = b.dataset.id;
      Deportes.alternarCompeticion(id);
      pintar($(".buscar-comp input").value);
      $(`.comp-fila[data-id="${id}"]`)?.focus();
    });
  };
  abrirDialogo(`<h3>Competiciones que sigues</h3>
    <p class="fp-nota">Sus partidos salen en los canales y en «Partidos de hoy».</p>
    <div class="buscar-comp"><input class="dlg-texto" placeholder="Buscar competición" autocomplete="off"></div>
    <div class="lista-equipos" tabindex="-1"></div>
    <div class="dlg-botones"><button class="boton" data-no>Cerrar</button></div>`, dlg => {
    dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
    dlg.parentElement.alCerrar = () => setTimeout(() => { Deportes.actualizar().catch(() => {}); if (location.hash === "#/ajustes") mostrarAjustes(); }, 60);
    const input = dlg.querySelector("input");
    input.addEventListener("input", () => pintar(input.value));
    pintar();
  }, ".comp-fila");
}


/** Qué ha medido la app (Ajustes → Conexión): lo que dice el proveedor, lo que dice la caja y lo que sale. */
async function detalleConexion() {
  await Conexion.refrescar();
  const fila = h => `<li><b>${new Date(h.t).toLocaleTimeString("es-ES")}</b> · proveedor ${esc(h.proveedor)} · casa: ${
    h.casa ? (h.casa.length ? esc(h.casa.join(", ")) : "nadie") : "sin caja"} · aquí: ${esc(h.aqui)}${h.otro ? " · " + esc(h.otro) : ""} → <b>${esc(h.sale)}</b></li>`;
  abrirDialogo(`<h3>Conexión de la cuenta</h3>
    <p>«Proveedor» es lo que cuenta tu proveedor (en uso / máximo). «Casa» es lo que cada aparato les dice a la tele y a los ordenadores.
      Lo que estás viendo en este aparato, o lo que se acaba de cerrar, no cuenta como «en uso».${(t => t == null ? "" : t >= 900 ? " Tu proveedor tarda muchísimo en soltar lo que se cierra, así que solo se le hace caso a lo de casa." : ` Tu proveedor tarda unos ${t < 90 ? `${t} segundos` : `${Math.round(t / 60)} minutos`} en soltar lo que se cierra.`)(Conexion.tardaEnSoltar())}</p>
    <ul class="dlg-historial">${Conexion.historial.map(fila).join("") || "<li>Todavía sin medir</li>"}</ul>
    <div class="dlg-botones"><button class="boton" data-si>Medir otra vez</button><button class="boton primario" data-no>Cerrar</button></div>`,
    dlg => {
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
      dlg.querySelector("[data-si]").onclick = async () => { await cerrarDialogo(); detalleConexion(); };
    }, "[data-no]");
}
