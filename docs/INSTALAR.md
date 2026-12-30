# Cómo instalar la app

Todo se descarga de **Releases** (en la página del proyecto en GitHub, a la derecha), en la última versión.
Es gratis y no pide cuenta. Después de instalar, mira [Primeros pasos](#primeros-pasos).

- [Móvil Android](#móvil-android)
- [iPhone](#iphone)
- [Tele (Google TV / Android TV)](#tele-google-tv--android-tv)
- [Windows](#windows)
- [Linux Mint, Ubuntu, Debian](#linux-mint-ubuntu-debian)
- [Cualquier Linux (AppImage)](#cualquier-linux-appimage)
- [Actualizar y desinstalar](#actualizar)

---

## Móvil Android

Necesitas Android 7 o superior.

1. En el móvil, abre la última versión en Releases y descarga **`TVSP-…-android.apk`**.
2. Ábrelo desde las notificaciones o desde *Archivos → Descargas*.
3. Si Android pregunta, permite **«Instalar aplicaciones desconocidas»** para el navegador o el gestor de
   archivos que uses (solo hace falta la primera vez).
4. Si sale un aviso de **Play Protect** («aplicación no reconocida»), pulsa *Más detalles → Instalar de todas
   formas*. Sale porque la app no está en Google Play, no porque tenga nada malo.
5. Abre **Telón** y acepta las notificaciones si quieres avisos de programas o de gol.

## iPhone

Necesitas iOS 16.4 o superior y un ordenador (Windows, Mac o Linux). Apple no deja instalar apps de fuera de su tienda sin más: hay que firmarlas
con una cuenta de Apple. Puede ser una nueva solo para esto; la de los Ajustes del iPhone no se toca.

Lo más sencillo es **[iloader](https://github.com/nab138/iloader)**, un programa gratuito y de código abierto:

1. En el ordenador, instala **iTunes** (en Windows, el que se descarga de la web de Apple) y después [iloader](https://iloader.app).
2. Descarga **`TVSP-…-iphone.ipa`** de la última versión en Releases.
3. Conecta el iPhone por cable, desbloquéalo y pulsa **Confiar**.
4. Abre iloader, entra con tu cuenta de Apple, elige tu iPhone y pulsa **Import IPA**: elige el archivo.
5. En el iPhone: *Ajustes → General → VPN y gestión de dispositivos* → confía en tu cuenta.
6. *Ajustes → Privacidad y seguridad → Modo de desarrollador*: actívalo. El iPhone se reinicia.
7. Abre Telón. La primera vez pregunta si puede buscar aparatos en tu red: di que sí para manejar la tele y el ordenador.

**Cada 7 días** hay que repetir los pasos 3 y 4: con una cuenta gratuita, Apple hace caducar las apps a la semana. No se pierde nada, pero no
borres Telón: se instala encima. Para una versión nueva se hace igual, con el archivo nuevo.

**Con AltStore**: si ya usas [AltStore](https://altstore.io), añade esta dirección en **Sources** y la instala y la renueva él, con el iPhone y el ordenador en la
misma Wi‑Fi: `https://github.com/ivannrd12/tv-series-peliculas/releases/latest/download/altstore.json`

## Tele (Google TV / Android TV)

Es el mismo archivo `.apk` que en el móvil: la app detecta sola que está en una tele.
Hay dos formas; la primera es la más cómoda.

### Opción A: desde el móvil con «Send files to TV»

1. Instala **Send files to TV** desde Google Play en la tele y en el móvil (es gratis).
2. En la tele, activa las fuentes desconocidas para esa app:
   - En **Google TV**: *Ajustes → Sistema → Información* y pulsa 7 veces sobre *Compilación del SO de Android TV*
     hasta que diga que eres desarrollador. Después *Ajustes → Aplicaciones → Seguridad y restricciones →
     Fuentes desconocidas* y activa **Send files to TV**.
   - En Android TV antiguo: *Ajustes → Seguridad → Fuentes desconocidas*.
3. Descarga el `.apk` en el móvil (como arriba, sin instalarlo), abre Send files to TV en los dos aparatos,
   en la tele pulsa *Receive* y en el móvil *Send* → elige el `.apk` → tu tele.
4. En la tele, abre el archivo recibido y pulsa **Instalar**.

### Opción B: directamente en la tele con «Downloader»

1. Instala **Downloader** (de AFTVnews) desde Google Play en la tele.
2. Activa sus fuentes desconocidas como en el paso 2 de la opción A.
3. En Downloader escribe esta dirección (siempre baja la última versión):
   `https://github.com/ivannrd12/tv-series-peliculas/releases/latest/download/TVSP-android.apk`
4. Cuando termine, pulsa **Instalar**.

La primera vez que abras la app en la tele verás un **código QR**: escanéalo con el móvil para mandarle tu
lista sin teclear con el mando.

## Windows

Windows 10 u 11 de 64 bits. El reproductor (mpv) ya va incluido: no hay que instalar nada más.

1. Descarga **`TVSP-…-win-x64.exe`** y ábrelo.
2. Si aparece **«Windows protegió su PC»**, pulsa *Más información → Ejecutar de todas formas*.
   Sale porque el instalador no está firmado con un certificado de pago.
3. Elige la carpeta (o deja la que propone) y termina. Se crea un acceso en el escritorio y en el menú Inicio.
4. La primera vez, si el **Firewall** pregunta, permite el acceso en **redes privadas**: hace falta para
   manejar el ordenador con el móvil y para recibir lo que mandas desde el móvil.

Las grabaciones y descargas se guardan en *Vídeos\TV, series y películas*.

**¿Grabas programas o quieres avisos?** La app tiene que estar abierta a esa hora. En *Ajustes → Este ordenador* activa
**«Abrir al encender el ordenador»**: se queda junto al reloj, sin ventana. (Igual en Linux.)

## Linux Mint, Ubuntu, Debian

Paquete `.deb` de 64 bits. Se instala para **todos los usuarios** del ordenador e instala solo el
reproductor mpv si no lo tienes.

1. Descarga **`TVSP-…-linux-amd64.deb`**.
2. Haz doble clic sobre él (en Linux Mint se abre el instalador de paquetes) y pulsa *Instalar paquete*.
   O en una terminal, desde la carpeta de descargas:
   ```
   sudo apt install ./TVSP-*-linux-amd64.deb
   ```
3. Ábrela desde el menú: **Telón** (o escribiendo `tvsp` en una terminal).

Las grabaciones y descargas se guardan en *Vídeos/TV, series y películas* de cada usuario.

## Cualquier Linux (AppImage)

Para distribuciones que no usan `.deb` (Fedora, Arch, openSUSE…). No se instala: es un único archivo.

1. Instala el reproductor **mpv** con el gestor de tu distribución, por ejemplo:
   `sudo dnf install mpv` · `sudo pacman -S mpv` · `sudo zypper install mpv`
2. Descarga **`TVSP-…-linux-x86_64.AppImage`**, dale permiso de ejecución
   (clic derecho → *Propiedades → Permisos → Permitir ejecutar*, o `chmod +x TVSP-*.AppImage`) y ábrelo.
3. Si no arranca y dice algo de **FUSE**, instala `libfuse2` (en Ubuntu 24.04: `libfuse2t64`).

---

## Primeros pasos

1. **Elige cómo empezar**: *Empezar sin lista* (canales gratis) o pon la tuya: pega la dirección M3U de tu proveedor o elige el archivo. En la tele y en el ordenador puedes escanear el QR
   con el móvil y mándala desde allí.
2. **Crea tu perfil** y elige avatar.
3. Pon tu **clave de TMDB** para ver carátulas y sinopsis (ver el apartado siguiente). La app te lo
   propone una vez; si lo dejas para luego, está en *Ajustes → Tu contenido y tu cuenta → Carátulas y sinopsis*.
4. En **Ajustes** elige idioma de audio y subtítulos, tus **competiciones y equipos favoritos** y, si quieres,
   los avisos de gol (desactivados por defecto).
5. Si tienes la app en la tele y en el móvil, en la misma Wi‑Fi se encuentran solos: los perfiles se
   sincronizan y puedes **transmitir** a la tele o usar el móvil como **mando**. La primera vez hay que conectarlos: la tele (o el ordenador) enseña un
   número y lo escribes en el móvil. Conecta primero la tele: los demás aparatos conectados con ella se conocen solos.
6. **¿Tu tele no tiene Telón?** Desde el móvil Android puedes transmitirle igual si tiene Google Cast o DLNA: pulsa el botón *Transmitir* de arriba y elígela.
   Si no sale, escribe ahí su dirección (en la tele, *Ajustes → Red*).

## Carátulas y sinopsis: tu clave de TMDB

Las carátulas, sinopsis, notas, reparto y «Dónde ver» vienen de **TMDB** (The Movie Database). Es gratis
para uso personal, pero cada persona necesita **su propia clave**: la app no trae ninguna. Sin clave todo
lo demás funciona igual (canales, guía, deportes, grabar…).

1. Crea una cuenta en **[themoviedb.org](https://www.themoviedb.org/signup)** y confirma el correo.
2. Entra en **[Ajustes → API](https://www.themoviedb.org/settings/api)** y pulsa *Crear / Request an API key*.
3. Elige **Developer** (uso personal, no comercial) y acepta las condiciones.
4. Rellena el formulario. Unas respuestas que valen:
   - *Tipo de uso*: Personal · *Nombre de la aplicación*: Telón
   - *URL de la aplicación*: la de este proyecto en GitHub · *Resumen*: «Carátulas y sinopsis para mi reproductor IPTV personal»
   - Tus datos de contacto.
5. Copia la **Clave de la API** (*API Key*, 32 letras y números). También vale el *token de lectura*, el largo.
6. En la app: *Ajustes → Tu contenido y tu cuenta → Carátulas y sinopsis*, pégala y pulsa **Guardar**. La app comprueba que funciona.

**En la tele no hace falta teclearla**: ponla en el móvil y llega sola a la tele de casa (y a los demás
aparatos de la misma Wi‑Fi) al sincronizar. Si solo tienes la tele, puedes escribirla en ella usando el
móvil como mando.

## Actualizar

**Desde la app** (a partir de la 3.20): cuando hay una versión nueva, la app avisa. Pulsa **Actualizar** y no pierdes nada. También
en *Ajustes → Actualizar la app*. Solo descarga de esta página, y antes de instalar comprueba que el archivo es el publicado.

- **Android (móvil y tele)**: la primera vez pide permiso para que la app se actualice; actívalo y vuelve: sigue sola. Desde Android 12 no pregunta
  más. Google Play Protect sí puede avisar con cada versión, porque la app no está en su tienda: pulsa **Analizar app** o *Más detalles →
  Instalar de todas formas*. Con una versión recién publicada, Google puede tardar unos minutos en dejarla pasar: déjala abierta y la app lo repite sola. Al acabar, ábrela desde la notificación (en la tele, si tiene
  «Mostrar sobre otras apps», se abre sola).
- **iPhone**: desde la 3.27, la app se pone al día sola cuando lo nuevo es la interfaz, que es lo normal. Si la versión cambia también el reproductor o las grabaciones,
  te dice que instales el archivo nuevo por cable con iloader ([como la primera vez](#iphone)) o desde AltStore.
- **Windows y AppImage**: se cierra, se actualiza y se abre sola.
- **Linux .deb**: pide la contraseña del ordenador, como al instalar cualquier programa.

**A mano** (para pasar de una versión anterior a la 3.20, o si algo falla): instala el archivo nuevo encima, igual que la primera vez.

## Desinstalar

- **Android**: mantén pulsado el icono → *Desinstalar* (en la tele: *Ajustes → Aplicaciones*).
- **iPhone**: mantén pulsado el icono → *Eliminar app*. Lo descargado se borra con ella.
- **Windows**: *Configuración → Aplicaciones → TV, series y películas → Desinstalar*.
- **Linux .deb**: desde el gestor de software o con `sudo apt remove tvsp-escritorio`.
- **AppImage**: borra el archivo.

Las grabaciones y descargas no se borran al desinstalar: están en tu carpeta de Vídeos.

## Problemas frecuentes

- **En el iPhone, Telón no se abre** («ya no está disponible»): ha pasado una semana sin renovarse. Vuelve a instalarla encima con iloader, sin borrarla
  (en AltStore, *Refresh All*). Tus perfiles, tu lista y lo descargado siguen ahí.
- **El iPhone no encuentra la tele o el ordenador**: *Ajustes de iOS → Telón → Red local*, activado. Si ya lo está, apágalo y enciéndelo, y si no, reinicia el iPhone: a veces iOS lo pierde al instalar otra vez la app. Si sigue sin salir, en *Mando → Escribir la
  dirección* pon la que aparece en ese aparato, en *Ajustes → Dirección en tu red*. En Windows, permite Telón en el Firewall (redes privadas).
- **«Falta el reproductor mpv»** (Linux AppImage): instálalo → `sudo apt install mpv`.
- **El móvil no encuentra la tele o el ordenador**: tienen que estar en la misma Wi‑Fi, y en Windows hay
  que permitir la app en el Firewall (redes privadas).
- **«Tiene una versión anterior de Telón»**: los aparatos de casa se entienden con la 3.29 o una posterior. Actualiza ese.
- **Pide el número otra vez**: en uno de los dos se quitó al otro (*Ajustes → Aparatos conectados*) o se reinstaló la app. Conéctalos de nuevo.
- **Una tele sin Telón no abre un vídeo**: prueba con otro canal o con otra versión de la película (si es 4K, la de Full HD). Si es una LG o una Samsung de antes de 2024,
  mira en sus ajustes que deje «contenido compartido» o «DLNA».
- **Se corta al apagar la pantalla del móvil** mientras transmites: en Android, *Ajustes → Batería*, y deja a Telón «Sin restricciones».
- **Cualquier otra cosa**: *Ajustes → Avisar de un fallo o una mejora*.
- **Una película va con el sonido descuadrado**: suele venir así en el archivo. En los controles del vídeo, *Cuadrar el sonido con la imagen* (en el
  ordenador, K y L).
- **Cuánto ocupa**: *Ajustes → Mostrar opciones de desarrollador → Lo que ocupa Telón*. Lo temporal se borra solo.
- **Un canal se corta**: en el reproductor, *Ajustes → ¿Por qué se corta?* (en el ordenador, tecla **D**) te dice si es la Wi‑Fi, internet,
  el proveedor o el canal.
- **Sale «en uso» y nadie está viendo nada**: mira que todos los aparatos tengan la última versión y estén en la misma Wi‑Fi. Si lo dice de «fuera de casa», tu
  proveedor cuenta una conexión desde hace rato que no es de ninguno.
  *Ajustes → Mostrar opciones de desarrollador → Mediciones de la conexión* enseña qué dice el proveedor y qué ve cada aparato de casa. Conviene tener la misma versión
  de la app en todos.
- **Linux sin llavero** (algunos escritorios ligeros): tu usuario y contraseña IPTV se guardan en un archivo que solo
  puede leer tu usuario, pero con un cifrado básico. Con GNOME Keyring o KWallet instalado se cifran de verdad.
- **No salen carátulas**: falta tu clave de TMDB o no es correcta → *Ajustes → Tu contenido y tu cuenta → Carátulas y sinopsis*
  (ver [cómo conseguirla](#carátulas-y-sinopsis-tu-clave-de-tmdb)).
