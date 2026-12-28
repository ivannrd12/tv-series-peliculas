/* =============================================================================
   pantallas/perfiles.js — «¿Quién está viendo?»: elegir, crear y salir del perfil.
   ============================================================================= */

async function pantallaPerfiles() {
  const perfiles = await perfilesDisponibles();
  app.innerHTML = `<div class="perfiles"><h1>${perfiles.length ? "¿Quién está viendo?" : "Crea tu perfil"}</h1><div class="lista">
    ${perfiles.map(p => `<button class="perfil" data-id="${esc(p.id)}">
      ${avatarHTML(p)}${esc(p.nombre)}</button>`).join("")}
    <button class="perfil" id="nuevo"><div class="avatar nuevo">+</div>Añadir perfil</button>
  </div></div>`;
  app.querySelectorAll(".perfil[data-id]").forEach(b => b.onclick = () => entrarConPerfil(b.dataset.id));
  $("#nuevo").onclick = () => pedirTexto("Nuevo perfil", "Nombre", "", async nombre => {
    const p = await crearPerfil(nombre, COLORES[perfiles.length % COLORES.length]);
    elegirAvatar({ ...p, sugerido: avatarLibre(perfiles) }, () => entrarConPerfil(p.id));               // después, elegir su avatar
  });
  if (conTeclado()) seleccionar($(".perfil"));
}

async function abrirPerfil(id) {
  estado.perfil = id; estado.perfilAntes = ""; localStorage.setItem("perfil", id);
  await Perfil.abrir(id);
}
async function entrarConPerfil(id) {
  await abrirPerfil(id);
  ir("#/inicio", { reemplazar: true });               // (la pantalla de perfiles no se queda en el historial)
}

/** Volver a la pantalla de perfiles porque el perfil se ha borrado (aquí o en otro aparato). */
function salirDelPerfil() {
  localStorage.removeItem("perfil");
  estado.perfil = estado.perfilAntes = ""; Perfil.id = "";
  history.replaceState(null, "", location.pathname);
  enrutar();
}
/** «Cambiar de perfil»: lo mismo, pero con Atrás se vuelve a donde se estaba, con el de antes. */
function elegirOtroPerfil() {
  const antes = Perfil.id;
  history.replaceState({ ...history.state, sitio: guardarSitio() }, "");
  history.pushState(null, "", location.pathname);
  salirDelPerfil();
  estado.perfilAntes = antes;
}

// ---------------------------------------------------------------------
// Avatares: un dibujo (avatares.js, "x_…"), un icono (iconos.js, "av_…") o la inicial, sobre el color del perfil
// ---------------------------------------------------------------------
const AVATARES_ICONO = ["", "balon", "silbato", "estrella", "corazon", "rayo", "musica", "cohete", "corona", "luna", "sol", "hoja", "mando", "palomitas", "gato", "perro"];
const COLORES_AVATAR = [...COLORES, "#e93d82", "#5b5bd6", "#ffc53d", "#46a758", "#0c1d3d", "#6e6a72"];

const dibujoAvatar = (clave, nombre) => Avatares.svg(clave) || (clave && !clave.startsWith("x_") ? icono("av_" + clave) : esc((nombre || "?")[0].toUpperCase()));
/** El avatar de un perfil. mini: el pequeño de la cabecera. */
function avatarHTML(p, mini = false) {
  return `<div class="avatar ${mini ? "mini" : ""}" style="background:${esc(p?.color || COLORES[0])}">${dibujoAvatar(p?.avatar, p?.nombre)}</div>`;
}
/** Para un perfil nuevo: un dibujo que no lleve ya otro. */
function avatarLibre(perfiles) {
  const usados = new Set(perfiles.map(p => p.avatar)), l = Avatares.claves.filter(k => !usados.has(k));
  return l[Math.floor(Math.random() * l.length)] || "";
}

/** Ventanita para elegir avatar y color. alTerminar: después de elegir (o al cerrarla). */
function elegirAvatar(p, alTerminar) {
  let avatar = p.avatar || p.sugerido || "", color = p.color || COLORES[0];
  const pintar = dlg => {
    const muestra = { ...p, avatar, color };
    dlg.querySelector(".av-muestra").innerHTML = avatarHTML(muestra);
    dlg.querySelectorAll("[data-av]").forEach(b => { b.classList.toggle("activo", b.dataset.av === avatar); b.style.background = color; });
    dlg.querySelectorAll("[data-color]").forEach(b => b.classList.toggle("activo", b.dataset.color === color));
  };
  abrirDialogo(`<h3>Avatar de ${esc(p.nombre)}</h3>
    <div class="av-muestra"></div>
    <div class="av-rejilla">${[...Avatares.claves, ...AVATARES_ICONO].map(a => `<button class="av-op" data-av="${a}" aria-label="${a.replace("x_", "") || "Tu inicial"}">${dibujoAvatar(a, p.nombre)}</button>`).join("")}</div>
    <div class="av-colores">${COLORES_AVATAR.map(c => `<button class="av-color" data-color="${c}" style="background:${c}" aria-label="Color"></button>`).join("")}</div>
    <div class="dlg-botones"><button class="boton primario" data-si>Listo</button></div>`,
    dlg => {
      dlg.querySelectorAll("[data-av]").forEach(b => b.onclick = () => { avatar = b.dataset.av; pintar(dlg); });
      dlg.querySelectorAll("[data-color]").forEach(b => b.onclick = () => { color = b.dataset.color; pintar(dlg); });
      dlg.querySelector("[data-si]").onclick = async () => {
        await cambiarPerfil(p.id, { avatar, color });
        await cerrarDialogo();
        alTerminar?.();
      };
      pintar(dlg);
    }, ".av-op.activo");
}
