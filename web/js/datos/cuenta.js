/* =============================================================================
   datos/cuenta.js — El usuario y la contraseña de la cuenta IPTV, protegidos.

   Las direcciones de las listas tipo Xtream llevan el usuario y la contraseña dentro:
     http://servidor:8080/live/USUARIO/CLAVE/1234.ts
     http://servidor:8080/get.php?username=USUARIO&password=CLAVE&type=m3u_plus
   Al cargar la lista se cambian por {U} y {P} en TODO lo que se guarda (catálogo,
   dirección de la lista), y el usuario y la contraseña se guardan aparte:
     · en la app Android, cifrados con el almacén de claves del aparato (Cuenta.java);
       Android los vuelve a poner justo antes de reproducir, descargar o bajar la lista;
     · en un navegador (sin la app), en el propio navegador.
   Así no aparecen en pantalla, en el diagnóstico ni en la sincronización.
   ============================================================================= */

const Cuenta = {
  // .../[live/|movie/|series/|timeshift/]USUARIO/CLAVE/123[.ext]
  RE_ENTRADA: /^https?:\/\/[^/]+\/(?:live\/|movie\/|series\/|timeshift\/)?([^/{}?#]+)\/([^/{}?#]+)\/\d+(?:\.\w+)?(?:[?#].*)?$/,

  /** Usuario y contraseña de la dirección de la lista (get.php?username=…&password=…). */
  deDireccion(url) {
    try {
      const q = new URL(url).searchParams;
      const u = q.get("username") || q.get("user"), p = q.get("password") || q.get("pass");
      return u && p && !u.includes("{") ? { u, p } : null;
    } catch (e) { return null; }
  },

  /** Si la lista viene de un archivo: el usuario y la contraseña que se repiten en las entradas. */
  deEntradas(paquete) {
    const cuenta = new Map();
    const urls = paquete.items.map(i => i[7]).filter(Boolean).slice(0, 300)
      .concat(Object.values(paquete.eps).flat().map(e => e[2]).slice(0, 100));
    for (const u of urls) {
      const m = u.match(this.RE_ENTRADA);
      if (m) { const k = m[1] + "\n" + m[2]; cuenta.set(k, (cuenta.get(k) || 0) + 1); }
    }
    const [mejor, n] = [...cuenta].sort((a, b) => b[1] - a[1])[0] || [];
    if (!mejor || n < urls.length * 0.5) return null;            // no está claro: mejor no tocar nada
    const [u, p] = mejor.split("\n");
    return { u, p };
  },

  /** Cambia el usuario y la contraseña de un texto por {U} y {P} (o {U:id} y {P:id}: los de otra lista, ver fuentes.js). */
  tapar(texto, c, id = "") {
    const U = id ? `{U:${id}}` : "{U}", P = id ? `{P:${id}}` : "{P}";
    if (!texto || !c) return texto;
    const e = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return texto
      .replace(new RegExp(`/${e(c.u)}/${e(c.p)}/`, "g"), `/${U}/${P}/`)
      .replace(new RegExp(`([?&](?:username|user)=)${e(encodeURIComponent(c.u))}(?=&|$)`, "g"), "$1" + U)
      .replace(new RegExp(`([?&](?:password|pass)=)${e(encodeURIComponent(c.p))}(?=&|$)`, "g"), "$1" + P);
  },

  /** Tapa usuario y contraseña en todo el paquete y la dirección; los guarda aparte. Devuelve true si había. */
  proteger(paquete, fuente, id = "") {
    const c = this.deDireccion(fuente?.url || "") || this.deEntradas(paquete);
    if (!c) return false;
    for (const i of paquete.items) if (i[7]) i[7] = this.tapar(i[7], c, id);
    for (const lista of Object.values(paquete.eps)) for (const e of lista) e[2] = this.tapar(e[2], c, id);
    if (fuente?.url) fuente.url = this.tapar(fuente.url, c, id);
    this.guardar(c, id);
    return true;
  },

  guardar(c, id = "") {
    if (id) {
      if (EN_APP && Nativo.guardarCuentaDe && Nativo.guardarCuentaDe(id, c.u, c.p)) { localStorage.removeItem("cuenta:" + id); return; }
      localStorage.setItem("cuenta:" + id, JSON.stringify(c)); return;
    }
    if (EN_APP && Nativo.guardarCuenta && Nativo.guardarCuenta(c.u, c.p)) { localStorage.removeItem("cuenta"); return; }
    localStorage.setItem("cuenta", JSON.stringify(c));          // navegador: no hay almacén cifrado
  },

  /** Lo contrario de tapar: para lo que tiene que salir del aparato tal cual. */
  completar(texto) {
    if (!texto || !/\{[UP](:\w+)?\}/.test(texto)) return texto;
    texto = texto.replace(/\{([UP]):(\w+)\}/g, (t, k, id) => { const x = JSON.parse(localStorage.getItem("cuenta:" + id) || "null"); return x ? encodeURIComponent(x[k.toLowerCase()]) : t; });
    if (EN_APP && Nativo.completar) return Nativo.completar(texto);
    const c = JSON.parse(localStorage.getItem("cuenta") || "null");
    return c ? texto.replaceAll("{U}", encodeURIComponent(c.u)).replaceAll("{P}", encodeURIComponent(c.p)) : texto;
  },

  /** Para enseñar una dirección en pantalla: sin usuario ni contraseña. */
  ocultar(texto) {
    return (texto || "").replace(/\{[UP](:\w+)?\}/g, "•••").replace(/([?&](?:username|password|user|pass)=)[^&]*/gi, "$1•••");
  },

  /** ¿Hay algo sin proteger (de versiones anteriores)? */
  sinProteger: (paquete, fuente) => !!Cuenta.deDireccion(fuente?.url || "") ||
    (!JSON.stringify(paquete.items.slice(0, 50)).includes("{U}") && !!Cuenta.deEntradas(paquete)),
};
