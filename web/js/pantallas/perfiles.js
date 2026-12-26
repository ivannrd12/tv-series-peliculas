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
    elegirAvatar(p, () => entrarConPerfil(p.id));               // después, elegir su avatar
  });
  if (conTeclado()) seleccionar($(".perfil"));
}

async function entrarConPerfil(id) {
  estado.perfil = id; localStorage.setItem("perfil", id);
  await Perfil.abrir(id);
  ir("#/inicio", { reemplazar: true });                   // (sin dejar detrás la de elegir perfil: el primer «Atrás» no hacía nada)
}

/** Volver a la pantalla de perfiles (botón «Cambiar perfil», o el perfil se borró). */
function salirDelPerfil() {
  localStorage.removeItem("perfil");
  estado.perfil = ""; Perfil.id = "";
  history.replaceState(null, "", location.pathname);
  enrutar();
}

// ---------------------------------------------------------------------
// Avatares: un icono (iconos.js, "av_…") sobre el color del perfil, o su inicial
// ---------------------------------------------------------------------
const AVATARES = ["", "balon", "silbato", "estrella", "corazon", "gato", "perro", "rayo", "musica",
  "cohete", "corona", "luna", "sol", "hoja", "mando", "palomitas"];

/** El avatar de un perfil. mini: el pequeño de la cabecera. */
function avatarHTML(p, mini = false) {
  const dentro = p?.avatar ? icono("av_" + p.avatar) : esc((p?.nombre || "?")[0].toUpperCase());
  return `<div class="avatar ${mini ? "mini" : ""}" style="background:${esc(p?.color || COLORES[0])}">${dentro}</div>`;
}

/** Ventanita para elegir avatar y color. alTerminar: después de elegir (o al cerrarla). */
function elegirAvatar(p, alTerminar) {
  let avatar = p.avatar || "", color = p.color || COLORES[0];
  const pintar = dlg => {
    const muestra = { ...p, avatar, color };
    dlg.querySelector(".av-muestra").innerHTML = avatarHTML(muestra);
    dlg.querySelectorAll("[data-av]").forEach(b => { b.classList.toggle("activo", b.dataset.av === avatar); b.style.background = color; });
    dlg.querySelectorAll("[data-color]").forEach(b => b.classList.toggle("activo", b.dataset.color === color));
  };
  abrirDialogo(`<h3>Avatar de ${esc(p.nombre)}</h3>
    <div class="av-muestra"></div>
    <div class="av-rejilla">${AVATARES.map(a => `<button class="av-op" data-av="${a}" title="${a || "Inicial"}">
      ${a ? icono("av_" + a) : esc(p.nombre[0].toUpperCase())}</button>`).join("")}</div>
    <div class="av-colores">${COLORES.map(c => `<button class="av-color" data-color="${c}" style="background:${c}" title="Color"></button>`).join("")}</div>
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
