/* =============================================================================
   puente.js — La web y la app Android hablan por aquí.

   LA WEB LLAMA A ANDROID (window.Nativo, lo pone MainActivity.java → clase Puente):
     esTele() nombre() version() salir()                 el aparato
     reproducir(json)                                     abrir un vídeo (ReproductorActivity)
     bajarLista(url) listaPendiente()                     la lista M3U (→ alListaBajada)
     pendiente()                                          lo que un móvil mandó a esta tele
     buscarTeles() telePorIp(ip)                          teles de casa (→ alEncontrarTeles, alAnadirTele)
     emitir(json) emision() emisionOrden(orden, valor)    pasarle el vídeo a una tele sin Telón (→ alEmision, pantallas/transmitir.js)
     bateria() abrirBateria()                             ¿deja Android trabajar con la pantalla apagada? (móvil)
     seguirViendo(json)                                   «Seguir viendo» de Google TV
     descargar(json) descargas() descargada(c) borrarDescarga(c) pausarDescarga(c, si)   descargas (móvil y ordenador)
     programarAvisos(json)                                avisos (móvil)
     actualizar(json) actualizando() seguirActualizando() cancelarActualizar()   actualizar la app (→ alActualizar)
     voz() diagnostico()
     mandarWeb(id, url, texto)                            dejar un texto en una dirección https (→ alRespuestaWeb, datos/informes.js)
     sistema()                                            modelo y versión del sistema («Xiaomi Mi A2, Android 10»), sin el nombre que le puso su dueño
     mirarInicio(id, url, bytes)                          qué contesta un servidor, sin abrir el reproductor (→ alMirarInicio, datos/comprobar.js)
     ocupa()                                              lo que ocupa la app: { app, datos, temporal } en bytes
     codigoLista()                                        tele y ordenador: la clave de un solo uso del QR para mandarles la lista
     soy() enlazados() olvidarAparato(id) ponerNombre(n)  los aparatos de casa conectados con este (Hogar.java, hogar.js, Hogar.swift)
     enlazar(base) enlazarNumero(n) enlazarDejar()        conectar con otro (→ alEnlazar, pantallas/conectar.js)
     casa(id, base, ruta, cuerpo, ms) presentarse(base)   hablar con uno ya conectado, cifrado (→ alRespuestaWeb, Teles.pedir)
     compartirTexto(texto)                                el menú de compartir (móvil)
     abrirAlEncender() ponerAbrirAlEncender(si)           arrancar con el sistema (solo ordenador)
     cortafuegos(permitir)                                Windows: ¿deja llegar a los móviles? (→ alCortafuegos, pantallas/teles.js)

   ANDROID LLAMA A LA WEB (window.al…). Las de una sola función están junto a ella:
     alListaBajada        datos/lista.js         alOirVoz          pantallas/buscar.js
     alEncontrarTeles     datos/teles.js         alAnadirTele      pantallas/teles.js
     alEmision            pantallas/transmitir.js
     alSonarAviso         pantallas/avisos.js    alSalirDelReproductor, revisarPendiente
                                                                   reproduccion/reproducir.js
     alPulso, alMirarPartido   datos/vivo.js         alAjustarSonido   reproduccion/reproducir.js
     alCanalReproductor   reproduccion/panel.js  alVerseCanal, alGuardarSitio, alSoltarConexion   reproduccion/reproducir.js
     y las generales, aquí abajo: alVolverALaApp, alCambioRemoto, alEscribirDesdeMando.

   La tele LG tendrá su propio "Nativo" con lo que pueda hacer; lo que no tenga, la web
   lo comprueba antes de usarlo (p. ej. «if (Nativo.descargar)»).
   ============================================================================= */

/** La app vuelve a verse (al cerrar el reproductor, al volver de otra app…). */
window.alVolverALaApp = () => {
  if (Date.now() - Sync.ultima > 10000) Sync.ahora();
  document.body.style.transform = "translateZ(0)";                 // obliga a redibujar la pantalla
  requestAnimationFrame(() => { document.body.style.transform = ""; });
  if (conTeclado() && !reproductorAbierto()) restaurarFoco();
  if (!$(".dialogo-capa")) retomarActualizacion(true);                // una actualización a medias: por dónde va
};

/** Tele: otro aparato ha cambiado algo de los perfiles (lo avisa su caja): ponerse al día ya. */
window.alCambioRemoto = () => Sync.ahora();

/** Tele: el móvil (como mando) ha escrito algo: se busca (o se pone en el campo de la ventanita abierta). */
window.alEscribirDesdeMando = texto => {
  if (reproductorAbierto() || !estado.perfil) return;
  const campo = $(".dialogo-capa :is(input, textarea)") || (estado.seccion === "" && $("#contenido input"));
  if (!campo) return $(".dialogo-capa") ? undefined : buscarTexto(texto);
  campo.readOnly = false; campo.value = texto; campo.dispatchEvent(new Event("input"));
};

// La sincronización ha traído cambios: repintar lo que se ve sin perder el sitio
Eventos.escuchar("sincronizado", async () => {
  publicarSeguirViendo();
  if ($(".dialogo-capa") || reproductorAbierto() || !Catalogo.items.length || $(".lista-config")) return;
  if (estado.perfil && !(await perfilesDisponibles()).some(p => p.id === estado.perfil))
    return salirDelPerfil();                                         // lo han borrado en otro aparato
  if (!estado.perfil) return enrutar();                              // pantalla de perfiles: aparecen los nuevos
  pintarAvatarCabecera();                                            // por si cambió en otro aparato
  if (enPortada()) return repintarSinMover(() => mostrarInicio(true));
  if (location.hash === "#/ajustes") return refrescarTextosAjustes();
});
