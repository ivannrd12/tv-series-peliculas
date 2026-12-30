# Telón

*Antes «TV, series y películas».*

App gratuita para ver **canales oficiales en abierto y tus propias listas IPTV (M3U)** con guía de programación, carátulas, perfiles,
grabaciones y datos de fútbol en directo. Funciona sin servidor ni PC encendido: todo vive en cada aparato.

| Aparato | Descarga | Cómo se instala |
|---|---|---|
| 📱 Móvil Android (7 o superior) | `TVSP-x.y-android.apk` | [Instalar en el móvil](docs/INSTALAR.md#móvil-android) |
| 📱 iPhone (iOS 16.4 o superior) | `TVSP-x.y-iphone.ipa` | [Instalar en el iPhone](docs/INSTALAR.md#iphone) |
| 📺 Tele con Google TV / Android TV | el mismo `.apk` | [Instalar en la tele](docs/INSTALAR.md#tele-google-tv--android-tv) |
| 🪟 Windows 10 y 11 (64 bits) | `TVSP-x.y.0-win-x64.exe` | [Instalar en Windows](docs/INSTALAR.md#windows) |
| 🐧 Linux Mint, Ubuntu, Debian | `TVSP-x.y.0-linux-amd64.deb` | [Instalar en Linux](docs/INSTALAR.md#linux-mint-ubuntu-debian) |
| 🐧 Cualquier otro Linux | `TVSP-x.y.0-linux-x86_64.AppImage` | [AppImage](docs/INSTALAR.md#cualquier-linux-appimage) |

Todo se descarga de la página **[Releases](../../releases/latest)** (última versión).

> **Importante:** la app **no trae ni busca contenido de pago**. Sin lista enseña las emisiones gratuitas de las
> propias cadenas; lo demás es lo que tú añadas. Usa únicamente contenido que tengas derecho a ver.

## Qué puede hacer (resumen)

- **Funciona sin lista**: canales oficiales en abierto de 19 países.
- **La misma interfaz en todo**: cartelera a pantalla completa, canales y partidos con sus colores, y todo a mano con el dedo, el
  mando, el ratón o el teclado.
- **Todo junto**: varias listas a la vez, tus propios vídeos y tu servidor Jellyfin.
- **Se actualiza sola** desde la app (Android, Windows y Linux), comprobando cada descarga.
- **Directos, películas y series** de tu lista, ordenados por secciones, con carátulas, sinopsis y notas
  (TMDB, con [tu propia clave gratuita](docs/INSTALAR.md#carátulas-y-sinopsis-tu-clave-de-tmdb)).
- **Guía de programación** (EPG) con buscador de programas y «qué echan ahora».
- **Partidos de hoy** con su resultado, escudos y canal; **ficha del partido** (goles, tarjetas, estadísticas, alineaciones, clasificación
  en directo) y **avisos de gol sin spoilers** (de ESPN, gratis y sin clave).
- **Recomendaciones** con lo que te gusta y en tu idioma: castellano o latino, elegido una vez.
- **Seguir viendo**, siguiente episodio automático, idioma de audio y subtítulos a elegir.
- **Pausa y retroceso en directo** (hasta 30 minutos), cambio de canal sin salir del vídeo y reconexión sola si se corta.
- **Grabar programas** (justo el programa, sin grabar sin fin) en el móvil y el ordenador.
- **Descargas** de películas y capítulos para verlos sin internet (móvil y ordenador).
- **Perfiles** con avatar, favoritos y vistos; se sincronizan solos con la tele de casa.
- **Transmitir a la tele** lo que eliges en el móvil o el ordenador, y desde Android también a teles sin Telón (Google Cast, DLNA); **usar el móvil como mando**.
- **Canales en abierto gratis** (emisiones oficiales de TDTChannels) para no gastar la conexión de tu cuenta.
- **Tu contraseña protegida**, aviso si usan tu cuenta fuera de casa y **diagnóstico de cortes** claro.

👉 **[Lista completa de funciones](docs/FUNCIONES.md)** · **[Guía de instalación](docs/INSTALAR.md)** · [Versiones, en corto](docs/VERSIONES.md) · [Novedades](docs/NOVEDADES.md)

## Para desarrolladores

```
web/          la interfaz (HTML + CSS + JavaScript sin frameworks), la misma en todos los aparatos
android/      app de Android (móviles y teles): mete la web dentro y añade reproductor, avisos, grabación…
escritorio/   app de Windows y Linux (Electron + mpv): la misma web y las mismas funciones nativas
iphone/       app de iPhone (Swift + motor de VLC): la misma web
pruebas/      pruebas automáticas de la interfaz (móvil, tele y navegador simulados)
herramientas/ scripts comunes (preparar la web con la clave de TMDB)
```

Cómo está hecha, cómo probarla y cómo publicar una versión: **[docs/DESARROLLO.md](docs/DESARROLLO.md)**.

## Licencia

Código bajo **[licencia MIT](LICENSE)**: puedes usarlo, cambiarlo y compartirlo libremente, siempre que
mantengas el aviso de autoría. Se ofrece tal cual, sin garantías.

Usa código y programas de otros, cada uno con su licencia: [mpv](https://mpv.io) (GPL, va incluido en el
instalador de Windows; su código está en github.com/mpv-player/mpv), [Electron](https://www.electronjs.org)
(MIT), [MobileVLCKit](https://code.videolan.org/videolan/VLCKit) de VideoLAN en el iPhone (LGPL 2.1), [ExoPlayer/Media3](https://developer.android.com/media/media3) (Apache 2.0), el decodificador
FFmpeg de [Jellyfin](https://github.com/jellyfin/jellyfin-androidx-media) (FFmpeg, LGPL/GPL), qrcode.js (MIT) y
hls.js (Apache 2.0). Datos de [TMDB](https://www.themoviedb.org) (esta app usa su API pero no está
respaldada ni certificada por TMDB), de JustWatch (a través de TMDB), de ESPN, de acb.com y de
la EuroLeague; escudos y fotos de estadios, también de Wikipedia. Los nombres y escudos son de sus clubes y ligas, que no tienen relación con esta app. Direcciones de canales en abierto de
[TDTChannels](https://github.com/LaQuay/TDTChannels) y [Free-TV/IPTV](https://github.com/Free-TV/IPTV). Letra
[Archivo](https://github.com/Omnibus-Type/Archivo) (OFL) e iconos [Phosphor](https://phosphoricons.com) (MIT).
