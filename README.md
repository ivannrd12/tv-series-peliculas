# TV, series y películas

App gratuita para ver **tu propia lista IPTV (M3U)** con guía de programación, carátulas, perfiles,
grabaciones y datos de fútbol en directo. Funciona sin servidor ni PC encendido: todo vive en cada aparato.

| Aparato | Descarga | Cómo se instala |
|---|---|---|
| 📱 Móvil Android (7 o superior) | `TVSP-x.y-android.apk` | [Instalar en el móvil](docs/INSTALAR.md#móvil-android) |
| 📺 Tele con Google TV / Android TV | el mismo `.apk` | [Instalar en la tele](docs/INSTALAR.md#tele-google-tv--android-tv) |
| 🪟 Windows 10 y 11 (64 bits) | `TVSP-x.y.0-win-x64.exe` | [Instalar en Windows](docs/INSTALAR.md#windows) |
| 🐧 Linux Mint, Ubuntu, Debian | `TVSP-x.y.0-linux-amd64.deb` | [Instalar en Linux](docs/INSTALAR.md#linux-mint-ubuntu-debian) |
| 🐧 Cualquier otro Linux | `TVSP-x.y.0-linux-x86_64.AppImage` | [AppImage](docs/INSTALAR.md#cualquier-linux-appimage) |

Todo se descarga de la página **[Releases](../../releases/latest)** (última versión).

> **Importante:** la app **no trae canales, películas ni series**. Solo reproduce la lista que tú le
> des (la de tu proveedor). Usa únicamente contenido que tengas derecho a ver.

## Qué puede hacer (resumen)

- **Directos, películas y series** de tu lista, ordenados por secciones, con carátulas, sinopsis y notas
  (TMDB, con [tu propia clave gratuita](docs/INSTALAR.md#carátulas-y-sinopsis-tu-clave-de-tmdb)).
- **Guía de programación** (EPG) con buscador de programas y «qué echan ahora».
- **Partidos de hoy** con escudos, competición y canal; **ficha del partido** (clasificación en directo,
  racha, alineaciones, qué se juegan) y **avisos de gol sin spoilers** (de ESPN, gratis y sin clave).
- **Seguir viendo**, siguiente episodio automático, idioma de audio y subtítulos a elegir.
- **Pausa y retroceso en directo** (hasta 30 minutos) y cambio de canal sin salir del vídeo.
- **Grabar programas** (justo el programa, sin grabar sin fin) en el móvil y el ordenador.
- **Descargas** de películas y capítulos para verlos sin internet (móvil y ordenador).
- **Perfiles** con avatar, favoritos y vistos; se sincronizan solos con la tele de casa.
- **Enviar a la tele** lo que eliges en el móvil, y **usar el móvil como mando** (de la tele o del ordenador).
- **Canales en abierto gratis** (emisiones oficiales de TDTChannels) para no gastar la conexión de tu cuenta.
- **Tu contraseña protegida**, aviso si usan tu cuenta fuera de casa y **diagnóstico de cortes** claro.

👉 **[Lista completa de funciones](docs/FUNCIONES.md)** · **[Guía de instalación](docs/INSTALAR.md)** · [Novedades](docs/NOVEDADES.md)

## Para desarrolladores

```
web/          la interfaz (HTML + CSS + JavaScript sin frameworks), la misma en todos los aparatos
android/      app de Android (móviles y teles): mete la web dentro y añade reproductor, avisos, grabación…
escritorio/   app de Windows y Linux (Electron + mpv): la misma web y las mismas funciones nativas
pruebas/      pruebas automáticas de la interfaz (móvil, tele y navegador simulados)
herramientas/ scripts comunes (preparar la web con la clave de TMDB)
```

Cómo está hecha, cómo probarla y cómo publicar una versión: **[docs/DESARROLLO.md](docs/DESARROLLO.md)**.
