/* =============================================================================
   datos/jellyfin.js — Tu servidor Jellyfin de casa, como una fuente más.

   Se entra con «Quick Connect»: la app enseña un código de 6 cifras y se acepta en el
   propio Jellyfin (nunca se escribe la contraseña aquí). Lo que se guarda es el permiso que
   da el servidor, protegido como la cuenta IPTV: en las direcciones va como {P:id}.
   ============================================================================= */

const Jellyfin = {
  get aparato() { let d = localStorage.getItem("jf-aparato"); if (!d) localStorage.setItem("jf-aparato", d = "tvsp" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)); return d; },
  cabecera(token = "") {
    return `MediaBrowser Client="TV series y peliculas", Device="${ES_TELE ? "Tele" : EN_ESCRITORIO ? "Ordenador" : "Movil"}", DeviceId="${this.aparato}", Version="${VERSION_APP}"${token ? `, Token="${token}"` : ""}`;
  },
  async pedir(base, ruta, { token = "", datos } = {}) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20_000);
    try {
      const r = await fetch(base + ruta, { method: datos ? "POST" : "GET", signal: ctl.signal, headers: { Authorization: this.cabecera(token), ...(datos ? { "Content-Type": "application/json" } : {}) }, body: datos ? JSON.stringify(datos) : undefined });
      if (!r.ok) throw Object.assign(new Error(r.status === 401 ? "El servidor no da permiso" : `El servidor contesta con un error (${r.status})`), { estado: r.status });
      return await r.json();
    } catch (e) { throw e.estado ? e : new Error("No contesta ningún Jellyfin en esa dirección"); }
    finally { clearTimeout(t); }
  },
  /** "192.168.1.5" → "http://192.168.1.5:8096" */
  direccion(t) {
    t = t.trim().replace(/\/+$/, "").replace(/\/web(\/.*)?$/, "");
    if (!t) return "";
    if (!/^https?:\/\//i.test(t)) t = "http://" + t;
    try { const u = new URL(t); return u.origin + (u.port || u.protocol === "https:" ? "" : ":8096") + u.pathname.replace(/\/+$/, ""); } catch (e) { return ""; }
  },

  /** Pide un código. Devuelve { codigo, secreto }. */
  async empezar(base) {
    const s = await this.pedir(base, "/System/Info/Public");
    if (!/jellyfin/i.test(s.ProductName || "")) throw new Error("Ahí hay un servidor, pero no es Jellyfin");
    try { const r = await this.pedir(base, "/QuickConnect/Initiate", { datos: {} }); return { codigo: r.Code, secreto: r.Secret, nombre: s.ServerName || "Jellyfin" }; }
    catch (e) { throw new Error(e.estado === 401 ? "Tu Jellyfin tiene la conexión rápida desactivada: actívala en Panel → General → Conexión rápida" : e.message); }
  },
  /** ¿Ya lo han aceptado? null si todavía no; si sí, la fuente ya añadida. */
  async terminar(base, { secreto, nombre }) {
    if (!(await this.pedir(base, "/QuickConnect/Connect?secret=" + encodeURIComponent(secreto))).Authenticated) return null;
    const r = await this.pedir(base, "/Users/AuthenticateWithQuickConnect", { datos: { Secret: secreto } });
    const f = { id: "j" + Fuentes.idDe(base).slice(1), tipo: "jellyfin", nombre, url: base };
    Cuenta.guardar({ u: r.User.Id, p: r.AccessToken }, f.id);
    await this.actualizar(f);
    return Fuentes.de(f.id);
  },

  async actualizar(f) {
    const token = Cuenta.completar(`{P:${f.id}}`), usuario = Cuenta.completar(`{U:${f.id}}`), base = f.url;
    const pedir = tipos => this.pedir(base, `/Users/${usuario}/Items?Recursive=true&IncludeItemTypes=${tipos}&Fields=Overview,Genres,DateCreated,MediaSources&EnableUserData=false&ImageTypeLimit=1&SortBy=DateCreated&SortOrder=Ascending`, { token });
    const [a, b] = [await pedir("Movie,Series"), await pedir("Episode")];
    await Fuentes.poner({ id: f.id, tipo: "jellyfin", nombre: f.nombre, url: base }, this.paquete(a.Items || [], b.Items || [], f, base));
  },
  paquete(titulos, capitulos, f, base) {
    const items = [], eps = {}, series = new Map();
    const video = x => `${base}/Videos/${x.Id}/stream${x.MediaSources?.[0]?.Container ? "." + x.MediaSources[0].Container.split(",")[0] : ""}?static=true&mediaSourceId=${x.MediaSources?.[0]?.Id || x.Id}&api_key={P:${f.id}}`;
    titulos.forEach((x, i) => {
      const serie = x.Type === "Series", c = `${serie ? "ser" : "mov"}:${x.Id}`;
      items.push([c, serie ? "S" : "P", x.Name, x.ImageTags?.Primary ? `${base}/Items/${x.Id}/Images/Primary?maxHeight=480` : "", String(x.ProductionYear || ""), f.nombre, f.nombre,
        serie ? "" : video(x), i, (x.Genres || []).join(","), Math.round((x.CommunityRating || 0) * 10) / 10, (x.Overview || "").slice(0, 450)]);
      if (serie) { series.set(x.Id, c); eps[c] = []; }
    });
    for (const x of capitulos) if (series.has(x.SeriesId)) eps[series.get(x.SeriesId)].push([x.ParentIndexNumber ?? 1, x.IndexNumber ?? 0, video(x), x.Name || ""]);
    for (const l of Object.values(eps)) l.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    return { items: items.filter(i => i[1] === "P" || eps[i[0]].length), eps: Object.fromEntries(Object.entries(eps).filter(([, l]) => l.length)), entradas: items.length };
  },
};
