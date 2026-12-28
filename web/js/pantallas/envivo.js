/* =============================================================================
   pantallas/envivo.js — Cómo se dibuja lo que pasa en un partido: el resultado, los goles
   y las tarjetas, los cuartos, las estadísticas, el once sobre el campo y los mejores.

   Son piezas sueltas (texto HTML) que usan la ficha del partido (partido.js), las tarjetas y el
   panel del reproductor (reproduccion/panel.js), que es esta misma web por dentro: así se ve
   igual en todas partes. Los datos: datos/marcadores.js. Los estilos: estilo.css, apartado 13.
   ============================================================================= */

/** El resultado y por dónde va. forma: "" en una tarjeta · "linea" en la agenda · "ficha" en grande, con el tiempo entero. */
function marcadorHTML(m, forma = "") {
  const t = forma === "ficha" ? m.tiempo : tiempoCorto(m);
  return `<b class="mk-goles">${m.goles[0]}<i>–</i>${m.goles[1]}</b>${m.pen ? `<small class="mk-pen">${m.pen[0]}–${m.pen[1]} en penaltis</small>` : ""}<small class="mk-tiempo ${m.estado === "in" ? "vivo" : ""}">${esc(t)}</small>`;
}

const ICONO_SUCESO = { gol: icono("av_balon"), penalti: icono("av_balon"), propia: icono("av_balon"), fallado: icono("cerrar"), amarilla: "", roja: "", cambio: "" };
const NOTA_SUCESO = { penalti: "de penalti", propia: "en propia puerta", fallado: "penalti fallado" };
/** Goles, tarjetas y cambios (fútbol): lo último, arriba; el local a la izquierda y el visitante a la derecha. */
function sucesosHTML(m, f, { cambios = true, cuantos = 99 } = {}) {
  const l = (m?.sucesos || []).filter(x => x.t !== "anota" && (cambios || x.t !== "cambio")).sort((a, b) => b.orden - a.orden).slice(0, cuantos);
  if (l.length) return `<ol class="mk-sucesos">${l.map(x => {
    const nota = NOTA_SUCESO[x.t] || (x.t === "cambio" ? (x.n2 ? "por " + x.n2 : "") : x.n2 ? "asistencia de " + x.n2 : "");
    return `<li class="${x.eq === f.visit.id ? "der" : "izq"} ${x.t}"><span class="mk-que"><b>${esc(x.n || (x.eq === f.visit.id ? f.visit.n : f.local.n))}</b>${nota ? `<small>${esc(nota)}</small>` : ""}</span><span class="mk-min">${esc(x.tanda ? "Pen." : x.min)}</span><i class="mk-ic" title="${({ gol: "Gol", penalti: "Gol", propia: "Gol", fallado: "Fallado", amarilla: "Amarilla", roja: "Roja", cambio: "Cambio" })[x.t]}">${ICONO_SUCESO[x.t]}</i></li>`;
  }).join("")}</ol>`;
  return anotacionesHTML((m?.sucesos || []).filter(x => x.t === "anota").reverse().slice(0, cuantos), f);
}
/** Anotaciones de los deportes en los que se dice con una frase (fútbol americano, béisbol) o canastas: cuándo, quién y cómo queda. */
const anotacionesHTML = (l, f) => !l?.length ? "" : `<ol class="mk-anotan">${l.map(x => { const e = x.eq === f.visit.id ? f.visit : f.local;
  return `<li><span class="mk-min">${esc(x.min)}</span><img src="${esc(logoEquipo(e))}" alt="${esc(e.n)}"><span class="mk-que"><b>${esc(x.n)}</b>${x.que && !normalizar(x.n).includes(normalizar(x.que)) ? `<small>${esc(x.que)}</small>` : ""}</span>${x.r?.[0] !== undefined ? `<b class="mk-r">${x.r[0]}–${x.r[1]}</b>` : ""}</li>`; }).join("")}</ol>`;

/** Cuartos, tiempos o entradas (no en fútbol: ahí no dicen nada). */
function parcialesHTML(m, f) {
  if (!m?.parciales?.length || esFutbol(f.liga)) return "";
  const n = m.parciales.length, normal = { hockey: 3, baseball: 9 }[deporteDe(f.liga)] || (f.liga === "mens-college-basketball" ? 2 : 4), fila = (e, i) => `<tr><th><img src="${esc(logoEquipo(e))}" alt=""><span>${esc(e.n)}</span></th>${m.parciales.map(p => `<td class="${+p[i] > +p[1 - i] ? "mas" : ""}">${esc(p[i])}</td>`).join("")}<td class="total">${m.goles[i]}</td></tr>`;
  return `<div class="mk-parciales-caja"><table class="mk-parciales"><thead><tr><td></td>${Array.from({ length: n }, (_, i) => `<td>${i < normal ? i + 1 + ".º" : "Pr."}</td>`).join("")}<td>Total</td></tr></thead><tbody>${fila(f.local, 0)}${fila(f.visit, 1)}</tbody></table></div>`;
}

/** Las estadísticas, enfrentadas y con su barra. */
const datosHTML = (m, cuantos = 99) => !m?.datos?.length ? "" : `<div class="mk-datos">${m.datos.slice(0, cuantos).map(d => { const t = d.x[0] + d.x[1] || 1, a = Math.round(d.x[0] / t * 100);
  return `<div class="mk-dato"><b class="${d.x[0] > d.x[1] ? "mas" : ""}">${esc(d.v[0])}</b><span>${esc(d.n)}</span><b class="${d.x[1] > d.x[0] ? "mas" : ""}">${esc(d.v[1])}</b><i><u style="width:${a}%"></u><u style="width:${100 - a}%"></u></i></div>`; }).join("")}</div>`;

/** Los mejores de cada equipo. */
const mejoresHTML = m => !m?.mejores?.length ? "" : `<div class="mk-mejores">${m.mejores.map(x => `<div>${x.eq.map(l => `<span>${l.length ? l.map(j => `<b>${esc(j.n)}</b><em>${esc(j.v)}</em>`).join("") : "–"}</span>`).join(`<small>${esc(x.n)}</small>`)}</div>`).join("")}</div>`;

/** Lo que ha hecho un jugador (goles y tarjetas), para ponerlo junto a su nombre. */
function marcasDe(m, nombre) {
  const l = (m?.sucesos || []).filter(x => x.n === nombre && !x.tanda), sale = (m?.sucesos || []).find(x => x.t === "cambio" && x.n2 === nombre), goles = l.filter(x => ["gol", "penalti"].includes(x.t)).length;
  return `${`<i class="mk-ic gol">${ICONO_SUCESO.gol}</i>`.repeat(Math.min(goles, 4))}${l.some(x => x.t === "roja") ? `<i class="mk-ic roja"></i>` : l.some(x => x.t === "amarilla") ? `<i class="mk-ic amarilla"></i>` : ""}${sale ? `<i class="mk-ic sale" title="Cambiado en el ${esc(sale.min)}"></i>` : ""}`;
}
/** "Emiliano Martínez" → "Martínez" · "João Pedro" → "João Pedro" (en el campo no cabe más) */
const apellido = n => { const p = String(n).split(" ").filter((x, i) => !i || !/^(j[uú]nior|jr\.?|sr\.?|filho|neto|ii|iii)$/i.test(x)); return p.length < 2 || n.length <= 11 ? n : p.slice(/^(de|del|da|di|van|von|der|el|al|la|le|dos|mc|ter)$/i.test(p.at(-2)) && p.length > 2 ? -2 : -1).join(" "); };

/** Las alineaciones: los dos onces sobre el campo si se sabe dónde juega cada uno; si no, en dos listas. */
function alineacionesHTML(l, f, m) {
  if (!l?.length) return "";
  const suya = e => l.find(x => x.equipo === e.id), eqs = [f.local, f.visit].filter(suya), campos = eqs.map(e => onceEnElCampo(suya(e)));
  const cab = e => { const a = suya(e); return `<h3><img src="${esc(logoEquipo(e))}" alt="" onerror="this.remove()">${esc(e.n)}${a.formacion ? ` <small>${esc(a.formacion)}</small>` : ""}</h3>`; };
  const banquillo = l.some(a => a.suplentes?.length) && esFutbol(f.liga) ? `<details class="mk-banquillo"><summary>Suplentes</summary><div class="fp-alineaciones">${eqs.map(e => `<div>${cab(e)}<ol>${(suya(e).suplentes || []).map(([n, nom]) => `<li><i>${esc(n)}</i>${esc(nom)}${marcasDe(m, nom)}</li>`).join("")}</ol></div>`).join("")}</div></details>` : "";
  if (eqs.length === 2 && campos.every(Boolean)) {
    const mitad = (e, once, c) => `<div class="mk-mitad ${c}">${once.map(fila => `<div class="mk-fila">${(c === "abajo" ? [...fila].reverse() : fila).map(([n, nom]) => `<span class="mk-jug"><i>${esc(n)}</i><b>${esc(apellido(nom))}</b>${marcasDe(m, nom)}</span>`).join("")}</div>`).join("")}</div>`;
    return `<div class="mk-campo-cab">${cab(f.local)}</div><div class="mk-campo">${mitad(f.local, campos[0], "arriba")}${mitad(f.visit, campos[1], "abajo")}</div><div class="mk-campo-cab">${cab(f.visit)}</div>${banquillo}`;
  }
  return `<div class="fp-alineaciones">${eqs.map(e => { const a = suya(e); return `<div>${cab(e)}<ol>${a.titulares.map(([n, nom, pos, , pts]) => `<li><i>${esc(n ?? "")}</i>${esc(nom)}${marcasDe(m, nom)}${pts !== undefined ? ` <small class="mk-pts">${esc(pts)} pts</small>` : pos ? ` <small>${esc(pos)}</small>` : ""}</li>`).join("")}</ol>${a.entrenador ? `<small>Entrenador: ${esc(a.entrenador)}</small>` : ""}</div>`; }).join("")}</div>${banquillo}`;
}
/** Todo lo de un partido, por apartados: { sucesos: [título, html], parciales, mejores, ultimas, datos, alin } (html "" si no hay nada que decir). */
function apartadosDelPartido(f, m, alineaciones) {
  const d = deporteDe(f.liga);
  return { parciales: [{ hockey: "Por tiempos", baseball: "Por entradas" }[d] || (f.liga === "mens-college-basketball" ? "Por tiempos" : "Por cuartos"), parcialesHTML(m, f)], sucesos: [d === "soccer" ? "Qué ha pasado" : "Anotaciones", sucesosHTML(m, f)], ultimas: ["Últimas canastas", anotacionesHTML(m?.ultimas, f)],
    datos: ["Estadísticas", datosHTML(m)], mejores: [d === "hockey" ? "Goles y asistencias" : "Los mejores", d === "soccer" ? "" : mejoresHTML(m)], alin: [d === "soccer" ? "Alineaciones" : "Titulares", alineacionesHTML(alineaciones, f, m)] };
}
/** Pone un trozo solo si ha cambiado, sin cerrar lo que se tuviera desplegado. */
function ponerSiCambia(e, html) {
  if (!e || e._html === html) return;
  const abiertos = [...e.querySelectorAll("details")].map(d => d.open);
  e._html = html; e.innerHTML = html;
  e.querySelectorAll("details").forEach((d, i) => { d.open = !!abiertos[i]; });
}
