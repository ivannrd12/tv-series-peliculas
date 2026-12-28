/* =============================================================================
   pantallas/equipos.js — «Tus equipos»: la fila de Inicio y Deportes, sus avisos y elegirlos.

   filaEquipos()            una tarjeta por equipo (su color, su escudo y cuándo juega) y, al final, «Añadir equipo»
   completarEquipos(c)      los que no juegan hoy ni mañana: se busca su próximo partido y se escribe en su tarjeta
   avisosDeEquipo(e)        la campana de la tarjeta: si se avisa de él y de qué (móvil y ordenador)
   elegirEquiposFavoritos() la ventana para añadir o quitar, con buscador y por deporte
   La ficha de cada uno: pantallas/equipo.js
   ============================================================================= */

/** El color de un equipo: el que traen sus partidos (se recuerda para cuando no hay ninguno a la vista). */
function colorDeEquipo(e, p) {
  let l = {}; try { l = JSON.parse(localStorage.getItem("dep-colores") || "{}"); } catch (x) { /* vacío */ }
  const k = Deportes.claveEquipo(e.id, e.dep), x = p && (p.local.id === e.id ? p.local : p.visit), club = e.dep === "club" && Clubes.porId.get(e.id);
  const c = x?.co || x?.co2 ? colorEquipo(x.co, x.co2) : club ? colorEquipo(club.co, club.co2) : l[k] || "";
  if (c && l[k] !== c) try { l[k] = c; localStorage.setItem("dep-colores", JSON.stringify(l)); } catch (x2) { /* sin sitio: otra vez será */ }
  return c ? Color.tono(c, .27) : "";
}
/** Hoy, mañana, "sáb 26" */
function diaCorto(ini) {
  const d = new Date(ini * 1000), k = d.toDateString();
  return k === new Date().toDateString() ? "Hoy" : k === new Date(Date.now() + 864e5).toDateString() ? "Mañana" : d.toLocaleDateString("es-ES", { weekday: "short", day: "numeric" }).replace(/[.,]/g, "").replace(/^./, x => x.toUpperCase());
}
/** Lo que pone la tarjeta debajo del nombre: cuándo juega (o cómo va) y contra quién. */
function cuandoJuega(e, p) {
  if (!p) return `<small class="te-nada">Sin partidos a la vista</small>`;
  const ya = p.ini <= Date.now() / 1000, rival = p.local.id === e.id ? p.visit : p.local, canal = Deportes.canalesDe(p.id)[0]?.n;
  return `<small class="te-cuando">${ya ? `<span ${p.propio ? "" : `data-marcador="${p.id}" data-forma="linea"`}><i class="directo">En directo</i></span>` : `${diaCorto(p.ini)}, ${horaDe(p)}`}</small><small class="te-rival">contra ${esc(rival.n)}${canal ? `<span>, ${esc(canal)}</span>` : ""}</small>`;
}
const avisaDe = e => Deportes.esFavorito(e.id, e.dep) && Avisos.algoDeEquipos() && !Avisos.callado(e);
function tarjetaEquipo(e) {
  const k = Deportes.claveEquipo(e.id, e.dep).slice(2), p = Deportes.siguienteDe(e), si = ES_MOVIL && avisaDe(e), c = colorDeEquipo(e, p);
  return `<div class="tj-equipo ${ES_MOVIL ? "con-campana" : ""}" ${c ? `style="--c:${c}"` : ""} data-de="${esc(k)}"><button class="te-ficha" data-equipo="${esc(k)}" data-clave="equipo:${esc(k)}">
      <span class="te-escudo">${Img.html(logoEquipo(e))}</span><span class="te-txt"><b>${esc(e.n)}</b><span class="te-juega" ${p || Deportes._siguiente.has("e:" + k) ? "" : "data-falta"}>${p || Deportes._siguiente.has("e:" + k) ? cuandoJuega(e, p) : "<small>&nbsp;</small>"}</span></span></button>
    ${ES_MOVIL ? `<button class="te-campana ${si ? "si" : ""}" data-avisos="${esc(k)}" aria-label="Avisos de ${esc(e.n)}" title="Avisos">${icono(si ? "campana" : "campana_no")}</button>` : ""}</div>`;
}
/** Tus equipos, en fila. Los que antes juegan, primero. */
function filaEquipos() {
  const equipos = Deportes.activo() ? Deportes.favoritos() : [];
  if (!equipos.length) return "";
  const cuando = new Map(equipos.map(e => [e, Deportes.siguienteDe(e)?.ini || 9e12]));
  return `<div class="fila-titulo">Tus equipos</div><div class="carril"><div class="fila equipos">${equipos.sort((a, b) => cuando.get(a) - cuando.get(b)).map(tarjetaEquipo).join("")}
    <button class="te-mas" data-anadir-equipo data-clave="equipo-mas">${icono("mas")}<b>Añadir equipo</b></button></div></div>`;
}
function activarEquipos(c) {
  c.querySelectorAll("[data-equipo]").forEach(b => { b.onclick = () => ir("#/equipo/" + b.dataset.equipo); });
  c.querySelectorAll("[data-avisos]").forEach(b => { b.onclick = () => avisosDeEquipo(Deportes.favoritos().find(e => Deportes.claveEquipo(e.id, e.dep).slice(2) === b.dataset.avisos)); });
  c.querySelectorAll("[data-anadir-equipo]").forEach(b => { b.onclick = () => elegirEquiposFavoritos(); });
  completarEquipos(c);
}
function completarEquipos(c) {
  c.querySelectorAll(".te-juega[data-falta]").forEach(s => {
    const t = s.closest(".tj-equipo"), e = Deportes.favoritos().find(x => Deportes.claveEquipo(x.id, x.dep).slice(2) === t.dataset.de);
    if (e) Deportes.traerSiguiente(e).then(async p => {
      if (!document.contains(s)) return;
      s.innerHTML = cuandoJuega(e, p);
      let color = colorDeEquipo(e, p);
      if (!color && p && !p.propio) {                              // en su calendario no vienen los colores: se piden una vez
        const i = await Deportes.infoEquipo(p.liga, e.id).catch(() => null);
        if (i) color = colorDeEquipo(e, { local: { id: e.id, co: i.co, co2: i.co2 } });
      }
      if (color) t.style.setProperty("--c", color);
      if (p && p.ini <= Date.now() / 1000) Marcadores.alDia();
    });
  });
}

/** La campana de un equipo: avisar o no de él y, para todos, de qué. */
function avisosDeEquipo(e, alCerrar) {
  if (!e) return;
  const V = Ajustes.valores, propio = e.dep === "club", conGoles = !!Nativo.avisosGol && !propio;
  const inter = (que, t, s, si) => `<button class="aj-fila" data-q="${que}" role="switch" aria-checked="${!!si}"><span class="txt"><b>${t}</b>${s ? `<small>${s}</small>` : ""}</span><span class="interruptor ${si ? "si" : ""}"></span></button>`;
  const cuerpo = () => `<div class="dlg-equipo">${Img.html(logoEquipo(e))}<div><h3>${esc(e.n)}</h3><p>${avisaDe(e) ? "Te avisa de sus partidos" : "No te avisa de sus partidos"}</p></div></div>
    <div class="aj-lista">${inter("equipo", "Avisarme de este equipo", "", avisaDe(e))}</div>
    ${avisaDe(e) ? `<div class="dlg-de-que"><h4>De qué, para todos tus equipos</h4><div class="aj-lista">${Avisos.QUE.filter(([k]) => conGoles || k === "avisoPartido").map(([k, t, s]) => inter(k, t, s, V[k])).join("")}</div>
      ${propio ? `<p class="fp-nota">De este equipo se avisa de sus partidos, pero no de su resultado.</p>` : ""}</div>` : ""}
    <div class="dlg-botones"><button class="boton" data-todos>Avisos de tus equipos</button><button class="boton primario" data-listo>Listo</button></div>`;
  const activar = dlg => {
    dlg.querySelectorAll("[data-q]").forEach(b => b.onclick = () => {
      const k = b.dataset.q;
      if (k !== "equipo") { Ajustes.poner(k, !V[k]); Avisos.cambiado(); } else if (avisaDe(e)) Avisos.callar(e, true); else Avisos.seguirEquipo(e);
      dlg.innerHTML = cuerpo(); activar(dlg); if (conTeclado()) seleccionar(dlg.querySelector(`[data-q="${k}"]`));
    });
    dlg.querySelector("[data-listo]").onclick = () => cerrarDialogo();
    dlg.querySelector("[data-todos]").onclick = async () => { await cerrarDialogo(); ir("#/avisos"); };
  };
  abrirDialogo(cuerpo(), dlg => {
    activar(dlg);
    dlg.parentElement.alCerrar = () => { alCerrar?.(); document.querySelectorAll("[data-avisos]").forEach(b => {      // las campanas, al día
      const x = Deportes.favoritos().find(f => Deportes.claveEquipo(f.id, f.dep).slice(2) === b.dataset.avisos), si = x && avisaDe(x);
      b.classList.toggle("si", !!si); b.innerHTML = icono(si ? "campana" : "campana_no");
    }); };
  }, "[data-q]");
}

/** Por qué deportes se pueden ver los equipos al elegirlos. */
const deporteDeEquipo = e => e.dep === "club" ? NOMBRE_DEPORTE[Clubes.porId.get(e.id)?.deporte] || "Otros" : { soccer: "Fútbol", basketball: "Baloncesto", wnba: "Baloncesto", ncaa: "Baloncesto", football: "Fútbol americano", ncaaf: "Fútbol americano", hockey: "Hockey", baseball: "Béisbol" }[e.dep] || "Otros";
/** El Real Madrid de fútbol y el de baloncesto, uno al lado del otro: detrás del nombre, su deporte (solo si en esa lista hay otro que se llama igual). */
const suDeporte = (e, lista) => lista.some(x => normalizar(x.n || "") === normalizar(e.n || "") && (x.dep !== e.dep || x.id !== e.id)) ? ` <small>${esc(deporteDeEquipo(e).toLowerCase())}</small>` : "";

/** Añadir o quitar equipos favoritos: la lista de los de tus competiciones (y los clubes de baloncesto, balonmano y fútbol sala), con buscador. */
async function elegirEquiposFavoritos() {
  abrirDialogo(`<h3>Tus equipos</h3><p class="cargando-equipos">Cargando equipos…</p>
    <div class="dlg-botones"><button class="boton" data-no>Listo</button></div>`, dlg => {
    dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
    dlg.parentElement.alCerrar = () => setTimeout(() => { if (location.hash === "#/ajustes") mostrarAjustes(); Eventos.lanzar("deportes"); if (location.hash.startsWith("#/avisos")) mostrarAvisos(); }, 60);
  }, "[data-no]", "quieta");
  let equipos, error = "";
  try { equipos = await Deportes.equipos(); }
  catch (e) { equipos = Clubes.lista(); error = "No se han podido cargar todos: comprueba tu conexión."; }
  // Los favoritos siempre salen (para poder quitarlos), aunque ya no se siga su competición
  for (const f of Deportes.favoritos())
    if (!equipos.some(e => e.id === f.id && e.dep === f.dep)) equipos.push({ id: f.id, n: f.n, l: f.l, dep: f.dep, liga: "No sigues su competición" });
  const dlg = $(".dialogo");
  if (!dlg || !$(".cargando-equipos")) return;                     // ya se cerró
  const fila = e => { const si = Deportes.esFavorito(e.id, e.dep); return `<button class="equipo-fila ${si ? "elegido" : ""}" aria-pressed="${si}" data-id="${esc(Deportes.claveEquipo(e.id, e.dep))}">
      <img src="${esc(logoEquipo(e))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"><span>${esc(e.n)}<small>${esc(e.liga)}</small></span>
      <b class="estrella">${si ? "★" : "☆"}</b></button>`; };
  let deporte = "";
  const deportes = [...new Set(equipos.map(deporteDeEquipo))].sort((a, b) => equipos.filter(e => deporteDeEquipo(e) === b).length - equipos.filter(e => deporteDeEquipo(e) === a).length);
  const pintar = filtro => {
    const f = normalizar(filtro || "");
    const lista = equipos.filter(e => (!deporte || deporteDeEquipo(e) === deporte) && (!f || normalizar(e.n + " " + e.liga + " " + deporteDeEquipo(e)).includes(f)))
      .sort((a, b) => (Deportes.esFavorito(b.id, b.dep) - Deportes.esFavorito(a.id, a.dep)) || (a.dep === "club") - (b.dep === "club"));
    const caja = dlg.querySelector(".lista-equipos"); caja.scrollTop = 0;
    caja.innerHTML = lista.map(fila).join("") || `<p class="fp-nota">Ninguno con ese nombre. Los de otras ligas salen al seguirlas: Ajustes, Deportes, Competiciones.</p>`;
    caja.querySelectorAll(".equipo-fila").forEach(b => b.onclick = () => {
      const on = Deportes.alternarFavorito(equipos.find(x => Deportes.claveEquipo(x.id, x.dep) === b.dataset.id));
      b.classList.toggle("elegido", on); b.setAttribute("aria-pressed", on);
      b.querySelector(".estrella").textContent = on ? "★" : "☆";
    });
  };
  $(".cargando-equipos").outerHTML = `<input class="dlg-texto buscar-equipo" placeholder="Buscar equipo o competición" autocomplete="off">
    ${deportes.length > 1 ? `<div class="chips por-deporte"><button class="chip activo" data-deporte="">Todos</button>${deportes.map(d => `<button class="chip" data-deporte="${esc(d)}">${esc(d)}</button>`).join("")}</div>` : ""}
    ${error ? `<p class="fp-nota">${error}</p>` : ""}<div class="lista-equipos" tabindex="-1"></div>`;
  const input = dlg.querySelector(".buscar-equipo");
  input.addEventListener("input", () => pintar(input.value));
  dlg.querySelectorAll("[data-deporte]").forEach(b => b.onclick = () => { deporte = b.dataset.deporte; dlg.querySelectorAll("[data-deporte]").forEach(x => x.classList.toggle("activo", x === b)); pintar(input.value); });
  pintar("");
  if (conTeclado()) dlg.querySelector(".equipo-fila")?.focus(); else if (EN_ESCRITORIO) input.focus();
}
