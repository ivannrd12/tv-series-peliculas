/* =============================================================================
   pantallas/conectar.js — Conectar este aparato con una tele o un ordenador de casa: allí sale un número y aquí se escribe, una sola vez.
   Desde entonces se fían el uno del otro y todo lo que se dicen va cifrado (Hogar.java, hogar.js, Hogar.swift). Los demás aparatos conectados
   con esa tele quedan conectados también, sin otro número.

     Conectar.con(t)      la ventanita entera → true si han quedado conectados
     Conectar.ofrecer()   al encontrar uno nuevo, se ofrece una vez (evento "teles")
   ============================================================================= */
const Conectar = {
  t: null, fin: null,

  con(t) {
    if (!Nativo.enlazar) return Promise.resolve(false);
    this.fin?.(false);
    if (EN_IPHONE && !localStorage.getItem("con-nombre") && Perfil.ficha) { Nativo.ponerNombre(`iPhone de ${Perfil.ficha.nombre}`); localStorage.setItem("con-nombre", "1"); }      // (iOS no dice cómo lo ha llamado su dueño, y dos «iPhone» no se distinguen)
    return new Promise(ok => {
      this.t = t; this.fin = si => { this.fin = null; this.t = null; if (!si) Nativo.enlazarDejar(); ok(si); };
      this.pintar(`<p class="nv-estado" role="status"><i class="girando"></i><span>Llamando a «${esc(t.nombre)}»…</span></p>`);
      Nativo.enlazar(Teles.base(t));
    });
  },
  pintar(dentro, botones = `<button class="boton" data-no>Cancelar</button>`, enfocar = "[data-no]") {
    const vieja = $(".dialogo-capa"); if (vieja) vieja.alCerrar = null;          // (se cambia por otra: no es cancelar)
    abrirDialogo(`<h3>Conectar con «${esc(this.t.nombre)}»</h3>${dentro}<div class="dlg-botones">${botones}</div>`, dlg => {
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
      const otra = dlg.querySelector("[data-otra]"), t = this.t; if (otra) otra.onclick = () => { this.pintar(`<p class="nv-estado" role="status"><i class="girando"></i><span>Llamando a «${esc(t.nombre)}»…</span></p>`); Nativo.enlazar(Teles.base(t)); };
    }, enfocar, "conectar");
    $(".dialogo-capa").alCerrar = () => this.fin?.(false);
  },

  /** Lo que va diciendo la parte nativa: { base, paso, nombre }. */
  async paso({ base, paso, nombre }) {
    if (!this.t || base !== Teles.base(this.t)) return;
    const suyo = nombre || this.t.nombre, donde = this.t.pc ? "en la pantalla del ordenador" : "en la tele";
    if (paso === "numero") {
      const otra = this.fallo; this.fallo = false;
      this.pintar(`${otra ? `<p class="error">Ese no era. Ha salido otro número.</p>` : ""}<p>Escribe el número que sale ${donde}. Solo hace falta una vez.</p>
        <input class="dlg-texto cn-numero" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000 000" aria-label="El número que sale ${donde}">
        <p class="nota-menu">Allí verás este aparato como «${esc(Conexion.miNombre())}».</p>`, undefined, ".cn-numero");
      const c = $(".cn-numero"); c.readOnly = false; c.focus();
      c.oninput = () => {
        const n = c.value.replace(/\D/g, "").slice(0, 6); c.value = n.length > 3 ? n.slice(0, 3) + " " + n.slice(3) : n;
        if (n.length < 6) return;
        c.disabled = true; Nativo.enlazarNumero(n);
      };
      return;
    }
    if (paso === "mal") { this.fallo = true; return Nativo.enlazar(base); }              // cada número vale para un intento: allí sale otro
    if (paso === "hecho") {
      const fin = this.fin; this.fin = null; this.t = null; Teles.enlazadosDe = null;
      await cerrarDialogo(); nota(`Conectado con «${suyo}»`);
      Eventos.lanzar("teles"); fin(true); Sync.fallidos.clear(); Sync.ahora(); return;
    }
    const que = { espera: "Ha habido varios intentos con otro número. Por seguridad hay que esperar diez minutos.", vieja: `«${esc(suyo)}» tiene una versión anterior de Telón. Actualízala allí y vuelve a probar.` }[paso]
      || `No contesta. Mira que Telón esté abierto ${this.t.pc ? "en el ordenador, y que el cortafuegos de Windows le deje pasar" : "en la tele"}, en esta misma Wi‑Fi.`;
    this.pintar(`<p>${que}</p>`, `<button class="boton" data-no>Cerrar</button>${paso === "no" ? `<button class="boton primario" data-otra>Probar otra vez</button>` : ""}`, "[data-otra], [data-no]");
  },

  /** Se ha encontrado uno que aún no conoce a este aparato: se ofrece una vez, sin interrumpir nada. Luego sigue en Transmitir, en el mando y en Ajustes. */
  ofrecer() {
    if (ES_TELE || !EN_APP || !Nativo.enlazar || !estado.perfil || document.hidden || $(".dialogo-capa") || reproductorAbierto() || $(".bienvenida") || document.documentElement.classList.contains("con-teclado")) return;
    const ya = leerJSON("ofrecidos", []), t = Teles.app.find(x => x.id && !Teles.conectada(x) && !ya.includes(x.id) && (!x.pc || !Teles.cajas.length));      // (primero la tele: ella presenta al ordenador)
    if (!t) return;
    localStorage.setItem("ofrecidos", JSON.stringify([...ya, t.id].slice(-20)));
    abrirDialogo(`<div class="bv-icono">${icono(t.pc ? "ordenador" : "tv")}</div><h3>He encontrado «${esc(t.nombre)}»</h3>
      <p>Conéctalo con ${ESTE_APARATO} y podrás ver allí lo que elijas aquí, usar el móvil de mando${t.pc ? "" : ", tener los mismos perfiles"} y saber si tu cuenta está en uso. Se hace una vez, con un número, y lo que se dicen va cifrado.</p>
      <div class="dlg-botones"><button class="boton" data-no>Ahora no</button><button class="boton primario" data-si>Conectar</button></div>`,
      dlg => { dlg.querySelector("[data-no]").onclick = () => cerrarDialogo(); dlg.querySelector("[data-si]").onclick = () => this.con(t); }, "[data-si]");
  },

  // --- Ajustes → Aparatos conectados ---------------------------------------------------------------
  lista() {
    const l = Teles.enlazados(), nuevos = ES_TELE ? [] : Teles.app.filter(t => t.id && !Teles.conectada(t)), cual = p => ({ tele: "tv", pc: "ordenador" }[p] || "movil");
    abrirDialogo(`<h3>Aparatos conectados</h3><p>${l.length ? "Se fían los unos de los otros y todo lo que se dicen va cifrado. Pulsa uno para quitarlo." : ES_TELE || EN_ESCRITORIO ? "Todavía ninguno. Abre Telón en el móvil, en esta misma Wi‑Fi: encontrará " + (ES_TELE ? "esta tele" : "este ordenador") + " y os conectaréis con un número." : "Todavía ninguno."}</p>
      <div class="dlg-opciones">${l.map((x, i) => `<button class="dlg-opcion" data-i="${i}">${icono(cual(x.papel))}<span class="crece">${esc(x.nombre)}<small>${x.no ? "Ya no nos conoce: hay que conectarlo otra vez" : x.por ? `Por «${esc(x.por)}»` : "Conectado con un número"}</small></span></button>`).join("")}
        ${nuevos.map((t, i) => `<button class="dlg-opcion" data-n="${i}">${icono(t.pc ? "ordenador" : "tv")}<span class="crece">${esc(t.nombre)}<small>Sin conectar</small></span><span class="marca">${icono("mas")}</span></button>`).join("")}</div>
      <div class="dlg-botones"><button class="boton" data-no>Cerrar</button></div>`, dlg => {
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo(true);
      dlg.querySelectorAll("[data-n]").forEach(b => b.onclick = async () => { if (await this.con(nuevos[b.dataset.n])) this.lista(); });
      dlg.querySelectorAll("[data-i]").forEach(b => b.onclick = () => {
        const x = l[b.dataset.i];
        confirmar(`Quitar «${x.nombre}»`, `Dejará de poder hablar con ${ESTE_APARATO}${x.papel === "movil" ? " y con los que ha conocido por aquí" : ""}. Para volver a conectarlo hará falta otro número.`, "Quitar", () => { Nativo.olvidarAparato(x.id); Teles.enlazadosDe = null; Eventos.lanzar("teles"); });
      });
    });
  },
  nombre() {
    pedirTexto(`¿Cómo se llama ${ESTE_APARATO}?`, ES_TELE ? "Tele del salón" : "Móvil de Iván", Conexion.miNombre(), n => { Nativo.ponerNombre(n); localStorage.setItem("con-nombre", "1"); Teles.presentado.clear(); mostrarAjustes(); });
  },
};
window.alEnlazar = o => Conectar.paso(o);
Eventos.escuchar("teles", () => setTimeout(() => Conectar.ofrecer(), 1500));
