/* =============================================================================
   datos/actualizar.js — ¿Hay una versión nueva de la app? Avisar e instalarla sin salir de ella.

   Se mira la última versión publicada en GitHub (como mucho cada 12 h). Si es más nueva y
   trae el archivo de este aparato con su huella SHA-256, se ofrece. La descarga, las
   comprobaciones y la instalación las hace la app nativa (Actualizador.java en Android,
   nativo/actualizar.js en el ordenador), que solo acepta archivos de este repositorio.
   En el iPhone, iOS no deja instalar la app desde la propia app: se pone al día solo la interfaz, que es casi todo
   (iphone/interfaz.py y Interfaz.swift). Si una versión necesita además la app nueva, se dice.
   Nunca se instala nada sin que se pulse «Actualizar».
   ============================================================================= */

const Actualizar = {
  API: "https://api.github.com/repos/ivannrd12/tv-series-peliculas/releases/latest",
  PAGINA: "https://github.com/ivannrd12/tv-series-peliculas/releases/latest",
  ARCHIVO: { android: /^TVSP-[\d.]+-android\.apk$/, iphone: /^TVSP-[\d.]+-iphone\.ipa$/, win: /-win-x64\.exe$/, deb: /-linux-amd64\.deb$/, appimage: /-linux-x86_64\.AppImage$/ },
  tipo: () => (EN_APP && Nativo.tipoInstalacion ? Nativo.tipoInstalacion() : ""),
  puede() { return !!this.ARCHIVO[this.tipo()]; },

  /** ¿a es más nueva que b? "3.20" > "3.9" */
  mayor(a, b) {
    const n = v => String(v).replace(/^v/, "").split(".").map(x => parseInt(x) || 0), x = n(a), y = n(b);
    for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
  },
  /** De lo que contesta GitHub, lo que interesa a este aparato (o null). interfaz: en el iPhone, si se puede poner al día desde aquí. */
  leer(r, tipo = this.tipo()) {
    if (r.draft || r.prerelease) return null;
    const huella = x => /^sha256:([0-9a-f]{64})$/i.exec(x?.digest || "")?.[1], sale = (x, mas = {}) => ({ version: String(r.tag_name).replace(/^v/, ""), url: x.browser_download_url, sha256: huella(x), tam: x.size, notas: this.notas(r.body || "", r.tag_name), ...mas });
    const l = r.assets || [], a = l.find(x => this.ARCHIVO[tipo]?.test(x.name));
    if (tipo === "iphone" && Nativo.actualizar && Nativo.versionInstalada) {
      const i = l.find(x => this.INTERFAZ.test(x.name) && huella(x));
      if (i && !this.mayor(this.INTERFAZ.exec(i.name)[1], Nativo.versionInstalada())) return sale(i, { interfaz: true });
    }
    return a && huella(a) ? sale(a) : null;
  },
  INTERFAZ: /^TVSP-[\d.]+-interfaz-([\d.]+)\.bin$/,
  /** Las novedades de esa versión (el primer apartado de docs/NOVEDADES.md), en puntos cortos. */
  notas(md, version) {
    const trozo = md.split(/^## /m).find(t => t.startsWith(String(version).replace(/^v/, "")) || t.startsWith("v" + String(version).replace(/^v/, ""))) || md;
    return [...trozo.matchAll(/^- +(.+)$/gm)].map(m => m[1].replace(/\*\*|`/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")).slice(0, 8);
  },

  get sabida() { try { return JSON.parse(localStorage.getItem("version-nueva") || "null"); } catch (e) { return null; } },
  /** La versión que se puede instalar ya (o null si esta es la última). */
  nueva() { const s = this.sabida; return s?.v && s.tipo === this.tipo() && this.mayor(s.v.version, Nativo.version()) ? s.v : null; },

  /** Si hay una a medias, por dónde va: { estado, valor, version } (o null). */
  enMarcha() { try { return (EN_APP && Nativo.actualizando && JSON.parse(Nativo.actualizando() || "null")) || null; } catch (e) { return null; } },
  /** La versión a la que se acaba de pasar, una sola vez (o ""): la que se ofrecía ya es la que hay. */
  reciente() {
    const s = this.sabida;
    if (!s?.v || s.dicha || s.tipo !== this.tipo() || s.v.version !== Nativo.version()) return "";
    localStorage.setItem("version-nueva", JSON.stringify({ ...s, dicha: 1 }));
    return s.v.version;
  },

  async mirar(forzar = false) {
    if (!this.puede()) return null;
    const s = this.sabida;
    if (forzar || !s || Date.now() - s.t > 12 * 3600e3) {
      const v = this.leer(JSON.parse(await pedirSinNavegador(this.API, { Accept: "application/vnd.github+json", "User-Agent": "TVSP" })));
      localStorage.setItem("version-nueva", JSON.stringify({ t: Date.now(), tipo: this.tipo(), v, ...(v?.version === Nativo.version() ? { dicha: 1 } : {}) }));
      Eventos.lanzar("version");
    }
    return this.nueva();
  },
};

/** Lo que contesta la app nativa mientras actualiza (se pinta en pantallas/actualizar.js). */
window.alActualizar = (estado, valor) => Eventos.lanzar("actualizando", { estado, valor });
