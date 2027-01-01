# Cómo está hecha

Una sola interfaz web (`web/`) para todos los aparatos. Cada app la mete dentro y le añade lo que una web
no puede hacer (reproductor, avisos, grabar, descargas, servidor de casa…) con el mismo objeto `window.Nativo`:

```
web/            la interfaz (HTML + CSS + JavaScript sin frameworks)
android/        app Android (móviles y teles), en Java: MainActivity.Puente es window.Nativo
escritorio/     app de Windows y Linux (Electron): puente.js es window.Nativo, nativo/ lo implementa
                y el vídeo lo reproduce mpv, controlado por su conexión JSON (nativo/reproductor.js)
iphone/         app de iPhone, en Swift: Puente.swift es window.Nativo y el vídeo lo reproduce el motor de VLC (MobileVLCKit)
pruebas/        pruebas automáticas (móvil, tele y navegador simulados)
herramientas/   preparar-web.sh: crea web/js/nucleo/claves.js con la clave de TMDB
                revisar-nombres.sh: busca nombres que no existen en todo el código
                iconos.py y graficos.py: el icono, y las letras e iconos de los reproductores nativos
.github/        compila y publica todo en GitHub (construir.yml)
```

**Claves fuera del código**: el repositorio es público. Las versiones publicadas no llevan clave de TMDB:
cada persona pone la suya (`pantallas/clavetmdb.js`) y se comparte con los aparatos de casa al sincronizar
(entrada `CASA` de `datos/sync.js`). Para una compilación propia se puede meter una con la variable
`TMDB_CLAVE` (la escribe `herramientas/preparar-web.sh` en `web/js/nucleo/claves.js`, que no se sube).
La firma de Android tampoco está aquí (ver «Publicar una versión»).

## El iPhone (`iphone/`)

El `.ipa` sale **sin firmar**: lo firma quien lo instala (iloader, AltStore) con la cuenta de cada uno. `Info.plist` y el proyecto de Xcode los crea XcodeGen (`project.yml`).

- `window.Nativo` contesta al momento usando `prompt()`, lo único de WebKit que espera la respuesta (`PantallaWeb.swift`).
- Lo que el iPhone no tiene (transmitir a teles sin Telón) **no está en `Puente.FUNCIONES`**: la web lo nota y no lo ofrece. Los textos que
  cambian, con `EN_IPHONE`.
- **Dos motores**: VLC para tu lista (`Reproductor.swift`) y el de Apple para los HLS gratuitos (`MotorAV.swift`), que son los que VLC no abre bien.
- **Directo con retroceso** (`Directo.swift`): lo que llega se va guardando en el teléfono y VLC lee de ahí. Así se pausa, se retrocede y se graba con
  una sola conexión. Las películas, por `Intermediario.swift` (ver *La conexión con el servidor*).
- **Grabar** (`Grabadora.swift`), **goles y vigilancia** (`Vigia.swift`): iOS para las apps que no hacen nada. Mientras hace falta, `Despierto` suena en
  silencio; el resto del tiempo iOS la despierta cuando quiere (`BGAppRefresh`). Los goles y la vigilancia son `escritorio/nativo/goles.js` y
  `vigilancia.js`, tal cual, dentro de un `JSContext`.
- En `NSAppTransportSecurity` solo puede ir `NSAllowsArbitraryLoads`. Con otra clave al lado, iOS no le hace caso y prohíbe todo el `http` de fuera; en el
  simulador no se nota porque el servidor es local. `construir.sh` lo comprueba.
- `stop()` de VLC no espera, y si el reproductor se libera en el hilo principal mientras se cierra, la app se congela: siempre con `parar()`,
  en `Reproductor.swift`. `APRETAR=2 iphone/pruebas/humo.sh …` prueba con el procesador ocupado, que es cuando salen estos fallos.
- Al añadir un permiso nuevo a `project.yml` (`NS…UsageDescription`), `fuente-altstore.py` lo declara solo: AltStore no instala si no coincide.

## La web (`web/js/`)

Se carga en este orden (lo pone `index.html`); cada archivo explica lo suyo al principio.

| Carpeta | Qué hay | Regla |
|---|---|---|
| `nucleo/` | base (dónde corre, BD, utilidades, eventos, ajustes) e iconos | no depende de nada |
| `datos/` | catálogo, perfil, sincronización, teles, cuenta (contraseña protegida), guía, lista M3U, TMDB, proveedor (player_api), conexión en uso, canales en abierto (TDTChannels), vigilancia de la cuenta, carátulas, avisos, grabaciones, capítulos nuevos | **sin pantallas**: no pinta nada |
| `pantallas/` | lo que se ve: inicio, secciones, ficha, guía, ajustes, avisos, mando… + navegación y teclado | usa `datos/` |
| `terceros/` | código de otros (qrcode.js, licencia MIT) | se carga solo cuando hace falta |
| `reproduccion/` | abrir vídeos (en Android los abre la app; `web.js` para navegadores/LG) | |
| `puente.js` | lo que Android llama en la web (`window.al…`) y lista de `Nativo.*` | |
| `arranque.js` | pone todo en marcha | el último |

**Eventos** (`nucleo/base.js`): cuando pasa algo en `datos/` se lanza un evento y quien le interese lo escucha, sin que `datos/` sepa de pantallas: `perfil`, `sincronizado`, `catalogo`, `guia`, `meta`, `teles`, `cuenta`.

**Contraseña IPTV**: nunca se guarda a la vista. Todo lo guardado lleva `{U}`/`{P}` y Android
los pone justo antes de usarlos (`Cuenta.java`). Para pedir algo al proveedor desde la web:
`pedirSinNavegador(url)` (lo hace Android, sin el límite del navegador).

**Canales en abierto** (`datos/abierto.js`): la lista pública de TDTChannels (emisiones oficiales
gratuitas) se baja una vez al día; `Abierto.urlsCanal()` decide si un directo se abre gratis (cuenta
ocupada o ajuste «Siempre»). Lo gratuito no se apunta como «viendo» ni para la grabación.

**Fuentes** (`datos/fuentes.js`): lo que no es la lista principal (canales gratis, otras listas, tus vídeos, Jellyfin).
Cada una guarda un paquete con el mismo formato que `Lista.procesar` y su id va dentro de las claves (`live:gratis~TDT|La 1`).
`Catalogo.recomponer()` lo junta todo; los elementos llevan `fu` (id de la fuente) y no gastan la cuenta principal
(`Fuentes.aparte(clave)`). Su usuario y contraseña van como `{U:id}` / `{P:id}`. Para una fuente nueva: un archivo que haga el
paquete, `Fuentes.poner(...)` y una fila en `pantallas/fuentes.js`.

**Imágenes** (`datos/imagenes.js`): `Img` pide cada imagen al tamaño justo de la pantalla y dice cuál poner si una falla. Ninguna se enseña más grande de lo
que es: lo que va a pantalla completa se baja antes (`Img.traer`) y, mientras o si no la hay de esa forma, está el cartel enmarcado (lo mide `pruebas_pelis.py`, fotograma a fotograma); `Color` saca
el color de un logo o un escudo (una vez, y lo guarda) y lo oscurece lo necesario para que se lea el texto blanco.

**Actualizar la app** (`datos/actualizar.js` + `Actualizador.java` / `nativo/actualizar.js`): la web mira la última versión en la API de
GitHub y la parte nativa descarga (solo de este repositorio), comprueba el SHA-256 que publica GitHub (y en Android, la firma) e
instala. En el iPhone (`Interfaz.swift`), iOS no deja: se descarga solo la interfaz (`TVSP-X-interfaz-Y.bin`, la crea `iphone/interfaz.py`; Y es la app más antigua con la
que funciona: **súbela en ese archivo cuando la web necesite algo nuevo de Swift**). Si no arranca, vuelve sola a la que trae la app.
Por eso los nombres de los archivos de cada versión no se pueden cambiar, y las notas salen de los puntos («- ») del
resumen de `docs/VERSIONES.md`: cortos.
En Android se pulsa una vez y sigue sola: permiso → descarga → instalar. Qué se hace con cada respuesta del instalador está en `PasoInstalar.java`
(con pruebas): cuando la para Play Protect, Android contesta lo mismo que si se cancela («abortada»), y se distingue por el código de dentro; se repite
sola hasta 2 veces, pasados 30 s (antes, Android volvería a preguntar). La fase se guarda, porque Android puede cerrar la app a mitad; al volver
sigue `Actualizador.alVolver`. No se instala con un vídeo puesto. Desde Android 12 una app que se actualiza a sí misma no pregunta (necesita
`targetSdk` reciente: hay que subirlo con cada Android); los avisos de Play Protect no se pueden quitar.

**Descargas y «Guardado»** (`pantallas/guardado.js`, `Descargas.java` + `DescargaServicio.java` / `nativo/descargas.js`): tocar una fila la reproduce
(`verGuardado`) y lo demás está en su menú (`opcionesGuardada`). Lo descargado va como `gratis` y `libre`: ni pide internet ni ocupa la cuenta. El estado que
ve la web es `lista`, `bajando`, `pausada` o `error`, con su `motivo`; la carátula se guarda con el vídeo (`/datos/caratulas/`). Los servicios en segundo
plano son `specialUse`: los `dataSync` tienen 6 horas al día y, al pasarse, Android cierra la app.

**Vigilancia de la cuenta** (`datos/vigilancia.js` + `VigilaCuenta.java`): opcional, en móviles y ordenadores (`nativo/vigilancia.js`).
Cada 15 min compara las conexiones abiertas del proveedor con lo que se ve en casa (caja `/viendo`).

**Diagnóstico de cortes** (`DiagnosticoCortes.java` y, en el ordenador, `nativo/diagnostico.js`): Wi‑Fi, internet (3 MB de Cloudflare), servidor del
proveedor y lo que llega del canal frente a lo que necesita (`Grabador.bitrate()`). Se lanza solo tras
2 cortes en 5 min, al fallar el canal y desde el reproductor: ajustes → «¿Por qué se corta?».

**Deportes** (`datos/deportes.js`): datos públicos de ESPN, sin clave ni límite (el plan gratis de
API-Football no daba la temporada en curso). Lo que sabe cómo responde ESPN está junto, al final
(`espnPartido`, `espnTabla`, `espnResumen`; en Android, `Goles.partido` y `Goles.tabla`): si ESPN cambia,
se arregla ahí. Favoritos y competiciones (códigos de ESPN: `esp.1`, `uefa.champions`…) van en el perfil,
parte `D`. Cada dato: aparato → caja (`/deportes`) → ESPN. Otros deportes de ESPN (NBA, NFL, NHL…) llevan
su deporte en `COMPETICIONES` (`deporteDe`): clasificación por conferencias y victorias, sin «qué se juegan»
ni avisos de cada punto (solo el resultado final de tus favoritos). Favoritos: `e:<id>` (fútbol) o
`e:<familia>:<id>` (`familiaDe`: el deporte, salvo WNBA y NCAA, que repiten los números de la NBA). En fútbol, un
equipo tiene el mismo número en todas sus competiciones: `equipos()` las junta y `delEquipo()` reúne sus datos para la
ficha del equipo (`pantallas/equipo.js`, `#/equipo/<id>`; estadio, plantilla y resultados: `jugados`, `plantilla`, `infoEquipo`; la foto, `fotoCampo`, de Wikipedia). Los partidos de la guía se emparejan con los de la API por equipos y hora
(`equipoEnTexto`) → carátula con los dos colores en el canal (`duelo`, comun.js) y en «Partidos de hoy».
Los partidos del día se guardan de TODAS las competiciones (en corto) y cada perfil filtra las que sigue
(`c:<id>` en la parte `D`; sin elegir nada, `POR_DEFECTO`). Qué deportes salen en Inicio y Deportes: `DEPORTES_A_ELEGIR` (`d:<deporte>`); en la agenda, todos.
Los escudos y logos de las ligas grandes van de memoria (`datos/equipos-liga.js`, lo hace `herramientas/equipos.py`; `LOGOS_LIGA`). Ficha del partido: `pantallas/partido.js`
(`#/partido/<id>`): qué se juegan (`contextoEquipo`), racha, clasificación, enfrentamientos y alineaciones.

**Cómo van** (`datos/marcadores.js`, se dibuja en `pantallas/envivo.js`): `Marcadores.pedir(liga)` trae los de hoy de una competición con sus goles, tarjetas,
parciales y estadísticas, y `detalle(f)` lo grande (cambios, onces, mejores). Cualquier elemento con `data-marcador="<id>"` se pone al día solo cada 15 s
mientras esté a la vista; ESPN renueva entre 1 y 10 s. Con el ajuste «Resultados» apagado, `Marcadores.de()` no devuelve nada. Los datos `vivo:…` no se
guardan ni pasan por la caja.

**En el reproductor**: `datos/vivo.js` mira ese partido y los demás de la competición (`tablaEnVivo`, goles de otros que cambian el puesto de los equipos que
ves o de tus favoritos) y `reproduccion/panel.js` hace la hoja con las mismas piezas que la ficha. Se enseña en `web/panel.html` (con `reproduccion/hoja.js`),
que cada reproductor pinta a su manera: un `WebView` en Android (`PanelPartido.java`), un `WKWebView` en el iPhone (`HojaPartido.swift`) y, en el ordenador,
una ventana de Electron que no se ve y cuya imagen se le pasa a mpv (`nativo/hojapartido.js`, `overlay-add`). Al cambiar de canal, `alCanalReproductor(…)`.

**Por dónde se ve cada canal** (`datos/funciona.js` + `Abierto.urlsCanal`): un canal tiene hasta tres direcciones: la de la lista (.ts), la misma en HLS y, si es de la
TDT, la emisión gratuita. La web se las da en orden a los reproductores, con `gi` (cuál es la gratuita); ellos prueban la siguiente si una no va y contestan con
`alVerseCanal(clave, i)`. La que ha ido se recuerda (`g` tres días, `h` doce horas) y va la primera la próxima vez, y si no ha ido ninguna (`x`), el canal deja de
salir en los partidos hora y media. Se comparte entre los aparatos de casa al sincronizar. **La app no abre nunca un canal sin que lo pida alguien**: cada prueba es una
conexión de la cuenta, y en los demás aparatos salía «en uso» (3.26).

**«En uso»** (`datos/conexion.js`): solo se dice cuando se sabe. Lo exacto es lo que cada aparato les cuenta a las teles y los ordenadores de casa (`/viendo`:
`ReceptorService.java`, `nativo/viendo.js`). El `active_cons` del proveedor sigue contando un rato lo cerrado: si cuenta algo que nadie explica, es «dudoso» (no se
enseña nada) hasta que dura más de lo que ese proveedor tarda en soltar, que se aprende de lo que se cierra aquí (`tardanzas`, `esperaFantasma`). Al proveedor se le
pregunta lo justo (`ritmo`): una vez por minuto, algo más si algo está cambiando, y nada mientras se ve un vídeo aquí.

**Encontrar los aparatos de casa** (`Descubridor.java`, `Teles.swift`, `nativo/receptor.js`): por sus anuncios (`_tvsp._tcp`) y, a la vez, probando el puerto 8738 en las
254 direcciones de la red y preguntando `/hola`. En Windows, `nativo/cortafuegos.js` mira si el cortafuegos deja entrar.

**Detectar partidos** (`datos/guia.js`): `canalesGuia` quita las versiones repetidas de un canal comparando nombre *y*
programación («DAZN 1» y «DAZN 2» son dos). `leerPartido` saca los equipos de un título «DIRECTO …: X - Y · Competición»,
`mismoPartido` junta el mismo escrito de dos formas, y `sumarPartidosDeLaApi` / `canalesDelPartido` buscan los que dice ESPN y
la guía escribe de otra manera (también los de mañana). ESPN se pide en español (`lang=es`) para que los nombres casen; aun así
mezcla idiomas, por eso `zonaCorta` entiende los dos. Si cambia cómo se lee la guía, subir `Guia.VERSION` para que se baje otra vez.

**Los que ESPN no tiene o no sigues**: `Deportes.emparejar(p)` busca primero en lo que sigues, luego en `_prestados` (las competiciones que hoy
echa la guía: `ligaDeLaGuia` traduce su nombre al código de ESPN) y, si no está, `Clubes.partido(p)` (`datos/clubes.js`) monta uno con la guía:
lleva `propio: true`, `deporte: "club"` y el escudo por su clave (`club:<id>` o `club:SIGLAS:color:color:deporte|nombre`). Para un club
nuevo, una línea en `TABLA_CLUBES` (el id no se puede cambiar: va en los favoritos). Un partido solo casa con otro del mismo deporte, y la
femenina o el sub-22 (`OTRO_EQUIPO`) no cuentan como el equipo que se sigue. Lo que no son partidos (motor, esquí…): `otrosDirectos()`.

**Liga Endesa, Euroliga y EuroCup** (`datos/baloncesto.js`; códigos `acb`, `acb.copa`, `acb.supercopa`, `euroliga`, `eurocup`): ESPN no las tiene.
La Liga Endesa sale de la página pública del calendario de acb.com, que lleva dentro la temporada entera (`leerAcb`: lo que Next.js deja en
`self.__next_f.push`); las europeas, de la API pública de la EuroLeague (`leerEuroliga`). Se guarda una temporada por competición (`temp:<código>`,
de 5 min a 6 h según haya partidos) y de ahí se calcula todo: el día, los próximos, la clasificación (`tablaBaloncesto`), la forma y los
enfrentamientos, con la forma de los datos de ESPN; `deportes.js` solo pregunta `Baloncesto.tiene(slug)`. Los equipos llevan el id de `TABLA_CLUBES` y la
familia `club`: los favoritos de antes valen igual. Si la página cambia: el último calendario guardado (tres semanas) y la guía. No hay quintetos,
plantillas ni avisos del resultado. No se usa la otra API de la ACB (pide una clave ajena) ni TheSportsDB (su clave gratuita no permite una app publicada).

**Escudos** (`datos/escudos.js`): `Clubes.escudo(l)` da el de verdad (el que dice hoy su liga, el de las tablas o el que se encontró en Wikipedia, una búsqueda
por club cada 30 días y muy estricta) y, si no hay o no carga, el dibujado (`Clubes.dibujo`). Mejor el dibujo que el escudo de otro. Nunca se enlazan las imágenes de acb.com: su aviso legal no lo permite (y el calendario, solo para uso personal: lo pide cada aparato para su dueño).

**Agenda** (`Agenda` en `pantallas/deportes.js`, datos en `Deportes.delDia(dia)`): junta todas las `COMPETICIONES` (se sigan o no), el resto del fútbol y la
guía, y devuelve también qué ha faltado por cargar. Todo el fútbol de un día va en una petición (`futbolDia`, `soccer/all/scoreboard?dates=`): no trae el código de la
liga, solo su número (`NUMERO_LIGA`; las que no están llevan liga `all`). ESPN ya no admite un rango de fechas (error 400) y apunta cada partido en el día de Nueva
York (`diaDeESPN`), que coincide con el de aquí de 6:00 a 6:00. Una respuesta sin la lista de partidos es un error, no «no hay» (`deLaLista`). Lo que no sea de ESPN
entra por `partidosDia(slug, dia)`.

**Qué va en directo** (`repasarDirectos`, `datos/guia.js`): la guía lo marca con «DIRECTO», pero no en la Euroliga (solo en su previa) y a veces lo deja en las repeticiones.
Se corrige al leerla, así que el resto de la app solo mira la marca. De las primeras 36 horas se guarda todo (`epg.canales`); de los 8 días siguientes, solo el deporte
en directo (`epg.despues`, con `conDespues`).

**Gustos y recomendaciones** (`datos/gustos.js`, `datos/recomendar.js`): el idioma (`i:idioma`) y los géneros (`g:<género>`) van en la parte `D` del perfil.
`Gustos.vale(i)` dice si algo está en tu idioma: lo usan listas, filas y recomendaciones; la búsqueda, no. Los géneros se dicen siempre con los nombres de
`GENEROS`, vengan en el idioma que vengan. `Recomendar.filas()` puntúa por géneros, nota, año y un poco de azar del día, sin mandar nada a nadie. Lo que se
elige (idioma, géneros, deportes, equipos) son `PIEZAS` de `pantallas/gustos.js`, que valen igual en Ajustes y en la bienvenida.

**Canales en su sitio** (`clasificar`, `REGLAS_DEPORTES` en `datos/lista.js`): manda el nombre del canal, no el grupo de la lista. Se repasa al cargar: al
cambiar una regla no hace falta volver a bajar la lista.

**Las diez de hoy** (`datos/diez.js`): se eligen una vez al día y se guardan con las de los siete anteriores para no repetir.

**Avisos** (`datos/avisos.js`, `pantallas/avisos.js`): en dos pantallas, los de equipos (`#/avisos`) y los de programas (`#/avisos/programas`), y en Android con un
canal de notificación cada uno. `proximos()` junta los partidos de tus equipos (de deportes.js, 7 días), los
sueltos y los programas de la guía (36 h), y `programar()` se los da al sistema (`Nativo.programarAvisos`) con los `logos` de los dos
equipos; `Escudos.java` y `escritorio/nativo/escudos.js` los juntan en la imagen de la notificación. Al pulsarla: `alPulsarAviso`.

**Filtros** (`pantallas/filtros.js`): `Filtros.poner(caja, lista)` pinta la línea de botones y `Filtros.abrir` el selector (hoja en el móvil, ventanita
en el ordenador, panel en la tele). Cada pantalla dice los suyos (`filtrosDe` en secciones.js, `mostrarGuia`, `pintarBusqueda`) y solo los que dan a
elegir. Van en `#filtros`, junto a las pestañas, o en un `.filtros` del contenido si no caben. Para uno nuevo, un objeto más en esa lista. Buscar en la
guía es `#/s/Guía/buscar`: usa el campo, la voz y el teclado de Buscar (`pantallaDeBuscar`).

**Menú de cada cosa** (`pantallas/menu.js`): `opcionesDe(botón)` dice qué se puede hacer; se abre con clic derecho, pulsación larga u
OK mantenido. Una tarjeta nueva lo tiene con solo añadir su clase a `CON_MENU`.

**Avisos de gol** (móvil, `Goles.java` + `GolesServicio.java`): la web solo pasa la configuración
(`Deportes.configurarAvisosGol`). Android prepara el día (partidos + clasificación de las ligas de tus
favoritos), y mientras hay partidos que interesan mira cada 1–2 min con un servicio con notificación.
Nunca avisa de un partido que se ve en ese móvil (`ReproductorActivity.partidoActual`) o en casa
(caja `/viendo` → `partido`). Retraso real de la emisión: TDT del .ts (`Grabador.retrasoEmision`) o
hora de programa del HLS → `alRetrasoMedido` → `Vivo.margen()`.

### La conexión con el servidor

Casi todas las cuentas dejan **una conexión**, y muchos servidores tardan un momento en soltar la que se cierra y bloquean a quien insiste. Los reproductores
(mpv, VLC, ExoPlayer) no lo saben: abren otra en cada salto, a veces antes de cerrar la anterior, y se reconectan por su cuenta. Por eso **ninguno habla con el
servidor**: leen de la app, y es ella quien abre, repite y cierra. Tres versiones de lo mismo, con los mismos nombres y las mismas cuentas; **si se cambia algo en una,
en las tres**:

| | Ordenador | Android | iPhone |
|---|---|---|---|
| Cuándo se puede abrir y qué hacer si no va | `nativo/turno.js` | `Turno.java` | `Turno.swift` |
| Una petición, que se puede cerrar en cualquier momento | `Enlace` (`nativo/conducto.js`) | `Enlace.java` | `Enlace` (`Conducto.swift`) |
| Un canal | `Canal` | `Grabador.java` | `Directo.swift` |
| Una película: lo guardado y qué se baja ahora | `Peli` | `Colchon.java`, `FuentePeli.java` | `Intermediario.swift` |

- **Abrir**: siempre con `paso()`, que espera a que lo anterior esté cerrado (`cerrando` / `cerrada`) y a que el proveedor lo haya soltado. Cuánto tarda (`tarda`) se
  aprende: el tiempo desde que se cierra hasta que acepta **lo mismo** que acababa de rechazar; de vez en cuando prueba con la mitad, por si ya no tarda tanto. Como mucho, 20 aperturas en 30 segundos.
- **Si no abre** (`siguiente`): `no_esta` → otra dirección o decirlo; `rechazada` → repetir solo mientras pueda ser que cuente la de antes (nuestra, o `soltado`: la de otro
  aparato de casa, que lo dice la web), y si no, otra dirección que no sea lo mismo con la misma cuenta; `servidor` o `red` → otra dirección, una vuelta más a los 3 s y decirlo.
- **Si se corta** (`trasCorte`): se vuelve a pedir desde el mismo sitio esperando cada vez más, unos tres minutos, y mientras se ve lo guardado. Si no queda nada
  guardado, se dice qué pasa.
- **Una película**: bloques de 256 KB, y se baja lo que le falta al último sitio por donde ha pedido el reproductor. Si va y viene entre dos (el sonido guardado aparte), se
  adelantan los dos. De quién es lo que se baja se mira por la zona (`deQuien`), no por la petición: los reproductores cierran y abren peticiones todo el rato.
- **Lo que hace el reproductor** cuando algo va mal, con `noAbre`, `otraVez` y `noHayManera`: iguales en los tres.
- Los HLS (la emisión gratuita de una cadena) son muchas peticiones cortas y las hace el reproductor; si son de la cuenta, a su turno.

`pruebas/proveedor.py` es un proveedor de los peores: una conexión, y tarda en soltarla. Cuenta lo que se le abre. Con él se prueba en las tres versiones
(`escritorio/pruebas/conexiones.js`, `ConexionesTest.java`, `android/pruebas/emulador.py`, `Prueba.unoEstricto`) que no haya nunca dos a la vez, que al cerrar no quede
ninguna y que no se insista.

**Reproductor del ordenador** (`nativo/reproductor.js`): mpv sin la configuración del usuario (`--config=no`). Los avisos de un
vídeo anterior se descartan por su `playlist_entry_id`. Si se pide abrir algo mientras mpv se cierra, se guarda en
`porAbrir`. Los controles son de la app: `mpv-config/scripts/telon.lua` (barra, rótulo del canal y avisos), que recibe el
programa y los datos con `script-message`; si no contesta al abrir, se vuelve a los de mpv. Lo que va mal lo escribe mpv por la salida de errores hasta la 0.40 y por la normal desde la 0.41: se leen las dos. Desde la 0.42 pide los vídeos con curl, que no reconecta ni pone límite a la espera: se le dice que use FFmpeg (`curl-enabled`). El panel de la derecha (partido, ayuda, diagnóstico) son rótulos ASS línea a línea (`lineasAss`).

**Películas y capítulos** (`datos/servidores.js`): `urls` lleva la dirección de la lista y la misma ruta (`/movie/…`, `/series/…`) en los demás
servidores de esa cuenta. El reproductor pasa a la siguiente según las reglas de `Turno`
y, si no hay manera, dice por qué (`FalloPeli.java`, `nativo/fallopeli.js`, `FalloPeli.swift`: iguales). Al salir devuelve `va` (el número de la que ha funcionado, que irá la
primera durante un día) y en `fallos` solo lo que es culpa del título: un 404 o un formato que el aparato no puede.

Si no hay manera, el reproductor se cierra y devuelve `fallo` (`{ causa, http, texto, archivo }`): `pantallas/nosve.js` dice por qué y le pregunta al
proveedor (`Proveedor.otraCopia`: `get_vod_info` y, si ese número ya no es el suyo, `get_vod_streams` de su grupo). Si la tiene con otro número o
extensión corrige la lista guardada (`Lista.corregir`, todo el grupo) y la abre. Una lista que se vuelve a leer con los números viejos se repasa sola.

**«Comprobar por qué no se ve»** (`datos/comprobar.js`): `Nativo.mirarInicio` (`MiraInicio.java`, `nativo/mirainicio.js`: iguales) pide solo el principio de un vídeo
y cuenta las redirecciones; entender lo que llega, la conclusión y el informe (sin cuenta ni direcciones: servidores A, B…) está todo en la web.

**Castellano y latino**: `Catalogo.otroIdioma(i)` empareja por título y año o, si no, por el mismo cartel de TMDB. `sinRepetir` deja una de cada pareja en las
portadas; en Películas y en Buscar están las dos, y la latina lleva su etiqueta.

**Siguiente capítulo**: la web manda `sig` (nombre del que viene). En los últimos 25 s sale la tarjeta (`Siguiente.java` en Android,
`tarjeta()` en `telon.lua`). Pedirlo cierra el vídeo con `resultado.siguiente = true`, y `alSalirDelReproductor` abre el otro.

**Grabar en HLS** (`nativo/hls.js` y `Hls.java`): se lee la lista, se bajan los trozos nuevos y se pegan. La cuenta
(`{U}`/`{P}`) se pone al pedir cada dirección; en los archivos de grabaciones y descargas nunca se guarda.

**Los aparatos de casa** (puerto 8738) hablan entre ellos con el protocolo «telon1», igual en `Hogar.java`, `nativo/hogar.js` y `Hogar.swift` (la criptografía, en `Cifra.*`; los
tres se comprueban con los mismos números, `pruebas/datos/cifra.json`, y Java contra Node de verdad en `HogarTest.java`):

- **Conectarse** (`/enlazar`): claves de un solo uso (P‑256) y un número de seis cifras que sale en uno y se escribe en el otro. El número nunca viaja: se comprueba cifra a cifra, como hace
  Bluetooth, así que quien esté en medio tiene una oportunidad entre un millón, y el número vale para un intento. De ahí sale una clave para esa pareja.
- **Hablar** (`/sesion` y `/c?s=…`): cada uno demuestra que tiene la clave y todo va con AES‑256‑GCM. Contestan 440 (sesión olvidada: se abre otra sola), 401 (no están conectados: `Teles.conPermiso`
  saca la ventanita del número, `pantallas/conectar.js`) o 426 (el otro tiene una versión anterior).
- **Presentarse** (`/casa`): una tele o un ordenador le da a un móvil las claves para los demás que ya conoce, y le dice a quién se ha quitado.
- **Abierto a cualquiera** solo está `/hola` (nombre e id), lo anterior y `POST /lista`, que va cerrada con la clave de un solo uso que lleva el código QR.

Desde la web se pide con `Teles.pedir(base, ruta, datos)`; quien contesta es `ReceptorService.hacer` o `nativo/receptor.js`. Nunca con `fetch`: la página no ve las claves.

**Transmitir a teles sin Telón** (`pantallas/transmitir.js`; en Android, `Emisor.java` es el servicio y `Emision.java` lo que manda, sin nada de Android para poder probarlo en el
ordenador). El móvil hace de puente: lee con las piezas de siempre (`Grabador`, `Colchon`, `Turno`: una sola conexión) y sirve a la tele por una dirección con una clave que cambia cada vez.

- **Google Cast** (`Cast.java`: los mensajes van a mano, sin las librerías de Google; se usa su reproductor de serie, CC1AD845). `Desmontador` saca imágenes y sonido con los extractores de
  Media3, `Remontador` hace los trozos y los escribe en fMP4 (`Fmp4.java`); si la tele no puede con ellos, en .ts (`Ts.java`). Muchos canales no mandan nunca
  una imagen IDR (la que borra todo lo anterior) y las teles no arrancan sin ella: `Enderezar.java` reescribe la primera imagen del trozo por el que la tele empieza o salta, y las que dependen de ella.
  Un canal que cambia de reloj sin cortar (publicidad, reposiciones) se sigue a continuación, moviendo lo mismo imagen y sonido.
  Cada trozo tiene que empezar **exactamente** cuando dice la lista (Shaka, el reproductor de Google, los compara y si no casan tira imágenes): lo comprueba `pruebas/trozos.py`. La
  imagen no se toca. El sonido que no es AAC pasa por `Sonido.java`. Una película es una lista HLS entera (los cortes salen de su índice) y se hace el trozo que pide la tele; un canal, una lista
  que avanza.
- **DLNA** (`Dlna.java`): el vídeo tal cual, con las cabeceras que piden las Samsung. Si no arranca, se le dice lo mismo con otro nombre de formato.
- Para otra clase de tele: otra `TeleAjena`.

Se prueba con `EmisionTest.java` y `RemontadorTest.java` contra `pruebas/tele_ajena.js` (una tele con Cast y otra con DLNA, de mentira) y `pruebas/trozos.py`, que compara imagen a imagen y
sonido a sonido lo que sale con lo que entró.

**Avisos de los usuarios** (`datos/informes.js`, `pantallas/informar.js`): la app deja el texto, ya limpio, en un buzón público de ntfy.sh (`Nativo.mandarWeb`: no hay ninguna clave de GitHub en
la app). Cada dos horas, `informes.yml` pasa `herramientas/informes.py`, que lo vuelve a limpiar, junta los repetidos y abre un Issue con la etiqueta «desde la app». GitHub apaga las tareas
programadas de un repositorio parado dos meses: se encienden otra vez en *Actions*.

**En pequeño**: en el ordenador es la misma ventana de mpv (`minimizar`, `ampliar`; en X11 la mueve `moverx11.js`, porque `geometry` solo cambia el tamaño); en el
iPhone, la misma pantalla metida en un recuadro (`Marco.swift`); en Android, su ventanita (PiP). Lo que se abre lleva un número (`vez`): si lo que se cierra es lo
de antes, `alSalirDelReproductor` no toca nada de lo nuevo. En la tele no lo hay a propósito: el mando no puede ser a la vez del vídeo y de la app.

**Mientras se ve algo** el reproductor del móvil repite en casa cada 50 s que la cuenta está en uso (`Casa.java`, `Casa.swift`: con el vídeo delante, el sistema
duerme la web). Android y el ordenador llaman a la web con `alGuardarSitio` (por dónde vas, cada minuto),
`alSoltarConexion` (peli en segundo plano: ya no ocupa la cuenta) y `alCanalReproductor` (canal nuevo).

### Aspecto

La idea: negro de sala de cine, y el color lo pone el contenido (la foto, el logo del canal, los escudos). El rojo solo dice «en
directo», «por dónde vas» o «estás aquí»; los botones principales son blancos. Títulos en Archivo estrecha y gruesa; iconos de Phosphor
rellenos. Lo que se mueve usa solo `transform` y `opacity`, para que vaya fluido en una tele barata; con «reducir movimiento» no hay
animaciones.

Las mismas letras e iconos están en los reproductores nativos: si se cambia uno en `nucleo/iconos.js` hay que pasar
`herramientas/graficos.py` (hace los `ic_*.xml` de Android y `controles-iconos.lua` de mpv). El icono de la app, `herramientas/iconos.py`.

Todo sale de las variables del principio de `estilo.css` (la paleta, con el significado de cada color, y los tamaños de las tarjetas). Dos clases en
`<html>` deciden el manejo: `tele` (pantalla de tele: se desplaza la página entera) y `teclado` (en el ordenador, desde
que se pulsa una flecha hasta que se mueve el ratón: marco blanco en lo seleccionado). `modoTele()` para lo que depende
de la pantalla; `conTeclado()` para lo que depende del foco. `escritorio` marca la app de Windows y Linux.

**Mando y flechas** (`pantallas/teclado.js`): la pantalla se parte en zonas (`ZONA`: menú, cabecera, cartelera y cuerpo). Las flechas buscan
primero dentro de su zona; solo si no queda nada en esa dirección se pasa a la de encima o la de debajo, y ◀ abre el menú. ▲ ▼ van a la línea
siguiente (`otraLinea`), sin saltarse ninguna aunque sea corta, y siguen la vertical de la que se partió (`rumbo`); dos columnas no se mezclan (`alLado`). Así no se comparan
las posiciones de lo que está fijo (cabecera, cartelera) con las de las filas, que se mueven. Lo que es solo para ratón y dedo va en `SOLO_RATON`.
Lo que quede debajo de algo fijo al subir se arregla con `scroll-margin-top` en `estilo.css`.

**Menú que se esconde** (`Lateral`, `comun.js`): clase `menu-oculto` en `<html>`; se mueve solo con `transform` y `opacity` y nunca se oculta del
todo (sin `visibility`), para que las flechas puedan entrar. Con las flechas, `Lateral.mirar()` pone `abierto` mientras el foco esté dentro.

**Listas a trozos** (canales, pelis, guía): se alargan solas al acercarse al final (`estado.vigia`) y, si con ▼ sostenido se llega antes, en ese momento
(`traerMas`). Del `IntersectionObserver` hay que mirar el último aviso (`e.at(-1)`): en una tele lenta llegan varios juntos. En las muy largas solo se
mide lo que queda cerca (`LARGAS`), y con la tecla sostenida se da un paso por imagen pintada.

**Avatares** (`nucleo/avatares.js`): dibujos propios en SVG de 100 × 100. Uno nuevo es una línea; si un aparato no lo conoce, enseña la inicial.

**Lo elegido al volver** (`senasDe` / `porSenas`, en `guardarSitio`): se guardan sus señas (`data-clave`, id o sus datos, y cuál es si hay varios) y se
busca al volver atrás o al repintarse sola la pantalla. Al llegar de nuevas, `elegidoEnRuta` y `restaurarFoco`: por `data-clave`, pero solo entre lo que se puede elegir. La portada de la tele
también lleva la clave de lo que enseña: si se elige por error, `focus()` no hace nada y las flechas se quedan mudas.

**¿Va en directo?** (`EnDirecto.java` y lo mismo en `telon.lua`): manda lo que hace la persona (parar más de 6 s, retroceder, pulsar «Volver al
directo»), no el retraso exacto, que sube y baja solo según llegan los trozos.

### Recetas

- **Pantalla nueva**: un archivo en `pantallas/` con `mostrarX()` (llama a `marco("Título", true)` y rellena el contenido), una línea en `RUTAS` (`navegacion.js`) y su `<script>` en `index.html`.
- **Ajuste nuevo**: valor por defecto en `Ajustes` (`base.js`), opciones en `OPCIONES_AJUSTES` y una fila `elegir(…)` (`ajustes.js`).
- **Guardar algo nuevo en el perfil (y que se sincronice)**: una letra más en `PARTES_PERFIL` (`perfil.js`) con el formato `{ clave: [..., hora] }`.
- **Algo que solo va en el móvil / en la tele**: `ES_MOVIL` / `ES_TELE`. `ES_MOVIL` es «aparato personal»:
  también es verdad en el ordenador (`EN_ESCRITORIO`). Para textos, `ESTE_APARATO` («este móvil» / «este ordenador»).
- **Algo nativo**: un método `@JavascriptInterface` en `MainActivity.Puente` (Android) y la misma función en
  `escritorio/nativo/` (apuntada en `FUNCIONES` de `nativo/index.js` y en `puente.js`: `SINCRONAS` si devuelve
  algo al momento, `ASINCRONAS` si contesta llamando a `window.al…`). En la web, comprobar que existe antes de
  usarlo (`if (Nativo.x)`), porque no todos los aparatos lo tienen.

## Pruebas

```
herramientas/preparar-web.sh                  # una vez (crea claves.js, aunque sea sin clave)
cd pruebas && python3 pruebas.py              # todas (unos 40 minutos; PARTE=2/5 hace solo la segunda de cinco partes; pip install playwright)
python3 pruebas.py sincronizar avisos         # solo algunas
```

Antes, `herramientas/revisar-nombres.sh` mira en unos segundos que no se use ningún nombre que no exista (también lo hace GitHub).

`pruebas_mando.py` recorre con las cuatro flechas todas las pantallas y ventanitas de la tele: al añadir una, apuntarla ahí.

Simulan un móvil, una tele y un navegador con una lista de ejemplo, una caja falsa
(sincronización y mando) y TMDB falso. **Pasarlas antes de cada versión.**

Pruebas de Android en el PC (lógica de goles y hora de emisión):

```
cd android && gradle testReleaseUnitTest
```

Las de conexiones necesitan el proveedor de mentira (sin él, se saltan):

```
python3 pruebas/proveedor.py --videos /tmp/videos && python3 pruebas/proveedor.py 9557 /tmp/videos &
cd android && TVSP_PROVEEDOR=http://127.0.0.1:9557 TVSP_VIDEOS=/tmp/videos gradle testReleaseUnitTest
```

App de escritorio (abre la app sin pantalla, comprueba `window.Nativo` y reproduce, corta, graba
(.ts y HLS) y descarga vídeos de prueba con mpv; necesita mpv, ffmpeg y, en Linux, xvfb):

```
cd escritorio && npm ci && pruebas/humo.sh
```

App de iPhone (en un Mac con Xcode; en GitHub se hace sola): la usa en un iPhone simulado como una persona, contra un proveedor de mentira que
cuenta las conexiones, y deja fotos de cada pantalla (`iphone/Fuentes/Prueba.swift`, `iphone/pruebas/servidor.py`):

```
brew install xcodegen ffmpeg && iphone/construir.sh simulador
iphone/pruebas/humo.sh "$PWD/iphone/construido/Build/Products/Debug-iphonesimulator/Telon.app"
```

GitHub pasa todas estas pruebas en cada cambio (también en Windows) antes de compilar.

## Compilar

```
cd android && ./construir.sh                  # APK en app/build/outputs/apk/release/ (Android SDK + Gradle 8.14)
cd escritorio && npm ci && npm run empezar   # probar la app de escritorio sin compilar
cd escritorio && ./construir.sh               # Linux: .deb y AppImage en dist/
cd escritorio && ./construir.sh --win         # Windows: instalador .exe (antes, herramientas/mpv-windows.sh)
iphone/construir.sh                           # iPhone: .ipa sin firmar en iphone/salida/ (en un Mac con Xcode y XcodeGen)
```

## Publicar una versión

1. Pasar las pruebas y apuntar los cambios en `docs/NOVEDADES.md` (todo) y en `docs/VERSIONES.md` (tres o cuatro puntos: es lo que sale en Releases,
   con las descargas que añade `herramientas/notas.py`; sin ese resumen no se publica).
2. En GitHub: **Actions → Probar y compilar → Run workflow**, escribir la versión (`3.29`) y pulsar *Run*.
   (O con una etiqueta: `git tag v3.29 && git push origin v3.29`.) GitHub pasa las pruebas, compila Android,
   Windows, Linux y iPhone y lo publica en Releases (Android: versión 3.29, código 3290), con la «fuente» de AltStore (`altstore.json`).

Secretos de GitHub (*Settings → Secrets and variables → Actions*), una sola vez:

| Secreto | Qué es |
|---|---|
| `TVSP_FIRMA_B64` | el `.jks` de la firma de Android en base64: `base64 -w0 tvsp.jks` |
| `TVSP_FIRMA_CLAVE` | contraseña del `.jks` |
| `TVSP_FIRMA_ALIAS` | alias de la clave (`tvsp`) |

Sin la firma, el APK sale firmado de prueba y **no se instala encima** de la versión oficial. Guarda el
`.jks` y su contraseña fuera del repositorio: si se pierden, nadie podrá actualizar la app sin desinstalarla.
