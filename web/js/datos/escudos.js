/* =============================================================================
   datos/escudos.js — Los escudos de verdad de los clubes que no están en ESPN.

   De dónde salen (direcciones públicas, comprobadas en diciembre de 2026):
     acb.com (static.acb.com)          los de la Liga Endesa
     EuroLeague (media-cdn.…)          los de Euroliga y EuroCup
     Wikipedia (thumb./upload.wikimedia.org) y ESPN   balonmano, fútbol sala, rugby, Primera Federación…
   El orden para un club: 1) el que da su liga hoy (baloncesto.js), 2) el de las tablas de aquí abajo,
   3) una búsqueda en Wikipedia, una vez por club (se recuerda semanas) y muy estricta: mejor el dibujo
   que el escudo de otro. Si ninguno vale, o la imagen no carga, se ve el dibujado (Clubes.dibujo).
   ============================================================================= */

/** Principio de cada dirección. "t:" es una miniatura de Wikipedia de 330 px (las SVG se piden en PNG). */
const SITIOS_ESCUDO = { a: "https://static.acb.com/img/www/", l: "https://static.acb.com/logos/", i: "https://media-cdn.incrowdsports.com/", c: "https://media-cdn.cortextech.io/", w: "https://upload.wikimedia.org/wikipedia/" };

/** Los de TABLA_CLUBES (clubes.js), por su id. En los de la ACB, la versión para fondo oscuro. */
const ESCUDOS_CLUBES = {
  // Liga Endesa
  1: "a:clubes2024/2324RealMadrid_Logoweb.png", 2: "a:clubes2024/2324BarcaLogoweb.png", 3: "a:clubes2024/2324UnicajaLogo.png", 4: "a:clubes2026/202627ValenciaBasket40Anys.png",
  5: "a:clubes2025/2526KosnerBaskoniaLogoNegativo.png", 6: "a:clubes2026/202526AsisaJoventutLogoNegativo.png", 7: "a:clubes2025/2526SanPabloLogo.png", 8: "a:clubes2022/logo_surnebb_neg.png",
  9: "a:clubes2024/2425LaLagunaTenerifeLogoneg.png", 10: "a:clubes2026/202627ucamcblogoverticalfondooscuro.png", 11: "a:clubes2026/202627KidsUsManresaLogoNegativo.png", 12: "a:clubes2024/2425CasademontZaragoza.png",
  13: "a:clubes2026/202627FIATCGironaLogoNegativo.png", 14: "l:1718/breogan_00.png", 15: "a:clubes2026/20252026MorabancAndorraLogoNegativo.png", 16: "a:clubes2026/202526IlernaLleidaLogoPositivo.png",
  17: "a:clubes2026/202627MonbusObradoiroLogoNegativo.png", 18: "a:clubes2026/202627LeymaCorunaLogoNegativoOK.png", 19: "t:en/c/c7/CB_Gran_Canaria_logo.svg", 20: "w:en/1/11/Coviran_Granada.png",
  // Euroliga
  31: "i:e3dff28a-9ec6-4faf-9d96-ecbc68f75780.png", 32: "i:789423ac-3cdf-4b89-b11c-b458aa5f59a6.png", 33: "c:1dU3kpCqReRp93/1BSdBWIjCiezrk/aa39750a-6203-49ee-a87d-edd0c6f0397d.png", 34: "c:1dU3kpCqReRp93/1BSdBWIjCgOCxM/a844756c-a58d-4666-93b8-48f7337bc79d.png",
  35: "i:0aa09358-3847-4c4e-b228-3582ee4e536d.png", 36: "c:1b533342-78f5-4932-b714-a7d80b5826b5.png", 37: "i:cbb1c3ad-03d5-426a-b5ef-2832a4eee484.png", 38: "c:1dU3kpCqReRp93/1BSdBWIjChWbHH/5c2f0ab6-f86a-4df0-b2f3-f9ab92f7267b.png",
  39: "c:1dU3kpCqReRp93/1BSdBWIjCiezvk/a92d4c3b-9f9c-4163-8a10-bcf8fc15893e.png", 40: "i:817b0e58-d595-4b09-ab0b-1e7cc26249ff.png", 41: "i:2681304e-77dd-4331-88b1-683078c0fb49.png", 42: "i:d2eef4a8-62df-4fdd-9076-276004268515.png",
  43: "i:e33c6d1a-95ca-4dbc-b8cb-0201812104cc.png", 44: "i:a033e5b3-0de7-48a3-98d9-d9a4b9df1f39.png", 45: "i:1efae090-16e2-4963-ae47-4b94f249c244.png", 46: "c:1dU3kpCqReRp93/1BSdBWIjHHNTU0/07707827-9461-400d-8acc-355150011194.png", 47: "t:en/d/d3/AS_Monaco_Basket.svg",
  // EuroCup
  48: "c:1dU3kpCqReRp93/1BSdBWIjHGF4tl/056002af-8da9-4134-b3b6-8d3ac5e8945b.png", 49: "c:1dU3kpCqReRp93/1BSdBWIjCjnONv/4976fa46-8eb4-471c-b6dd-4704866c5769.png", 50: "i:1d3274d8-da86-4d21-9e97-6810ab88babe.png", 51: "c:1dU3kpCqReRp93/1BSdBWIjCgOCpC/ba6e2d99-3ea9-4730-a0ce-830cccca4657.png",
  52: "c:1dU3kpCqReRp93/1BSdBWIjCjnOJl/0024f0d4-55d9-4ed0-be41-68c0e90c41d5.png", 53: "i:47161285-94b3-4266-9d23-b722e8600945.png", 54: "i:73b33d13-570e-4e49-a9cb-fe806831eaa7.png", 55: "i:d4225e1b-7c1b-4382-98d4-ca8511c64441.png",
  56: "c:1dU3kpCqReRp93/1BSdBWIjCcz1CG/e4ce6137-6d3f-4072-9480-c0b9a9cd617d.png", 57: "c:1dU3kpCqReRp93/1BSdBWIjCiezvp/6d6e8da8-550f-4d1f-8a06-4611227e0c31.png", 58: "c:1dU3kpCqReRp93/1BSdBWIjCgOCpC/b8ec3298-5030-4865-8469-722a21b471c3.png", 59: "c:ffcb6e37-31f4-48f6-91c2-a8c9a6f791a9.png",
  60: "c:102de468-9e41-4b8e-b44d-23bebb9e916f.png", 61: "c:1dU3kpCqReRp93/1BSdBWIjChWbHH/f1547a87-c0bf-41ab-bf7e-a0001649430d.png", 62: "c:1dU3kpCqReRp93/1BSdBWIjCgOCpC/c2de1d20-72f4-4453-95de-b4534db6d57f.png", 63: "c:ed0df5cd-c9e4-4387-bcd4-3606270cd255.png",
  64: "c:75ae96be-69f9-4e48-b5bd-b1056842db57.png", 65: "c:1dU3kpCqReRp93/1BSdBWIjChWbHH/0506e7c4-ec4b-460a-bc59-b033ad9e336c.png", 66: "c:5750bc8b-dd63-48e4-8586-10d4e5e2b4e2.png", 67: "c:1dU3kpCqReRp93/1BSdBWIjCgOCpC/0ab8fe2a-5972-48c5-bdff-f5159ca0abe7.png",
  68: "c:1dU3kpCqReRp93/1BSdBWIjCjnOS1/1e9e0379-db30-4234-89b0-19576709c285.png", 69: "c:1dU3kpCqReRp93/1BSdBWIjCgOCpC/de14cdb9-c0f7-485f-84ac-f305ace44723.png", 70: "c:1dU3kpCqReRp93/1BSdBWIjCgOCpC/55a49aa3-e91f-45cc-88d0-670896ce5825.png", 71: "c:1dU3kpCqReRp93/1BSdBWIjCgOCpC/6afb32b8-e6dc-4f79-b14a-2d99fdb34cde.png",
  72: "i:0415061b-5374-4a0d-bc04-8fcbc8ad0bb3.png", 73: "c:1dU3kpCqReRp93/1BSdBWIjChWbHH/72e5c4e0-abe1-43ce-bfb7-dcb025bb4adc.png", 74: "i:4ba35608-54ca-4800-a59c-f2571e6f8e13.png", 75: "i:ae3e2844-0615-41bb-a788-a4f0d54b8d5e.png", 76: "i:104f5074-9f23-47da-a21f-f2078db8244c.png",
  // Balonmano (sin escudo encontrado: Torrelavega) y fútbol sala (Palma, Valdepeñas y Manzanares)
  101: 83, 102: "w:en/5/5e/Ademar_Le%C3%B3n_handball_club.png", 103: "w:en/3/3a/CD_Bidasoa_Irun.png", 104: "w:en/6/6c/Granollers_handball_club.png", 105: "w:en/9/9b/CB_Ciudad_de_Logro%C3%B1o.png",
  107: "w:en/4/4a/BM_Ciudad_Encantada_%28handball_team%29_logo.jpg", 108: "w:en/e/e4/BM_Atl%C3%A9tico_Valladolid.png",
  201: 83, 202: "w:en/3/31/Escudo_Inter_F%C3%BAtbol_Sala.png", 203: "t:en/5/53/ElPozo_Murcia.png", 204: "w:en/9/99/Jimbee_Cartagena.png", 207: "w:en/a/af/Ja%C3%A9n_FS.png", 208: "w:en/e/ee/Xota_FS.jpg",
};

/** Los que no están en TABLA_CLUBES, por deporte: "como los llama la guía" → escudo (un número = el de ESPN). */
const ESCUDOS_NOMBRE = {
  // Primera Federación 2026-27 (falta Coria: hay dos clubes con ese nombre). Los filiales llevan el escudo de su club.
  futbol: { "aguilas": "t:en/5/56/%C3%81guilas_FC_logo.svg", "alcorcon": "t:en/2/28/AD_Alcorc%C3%B3n_logo.svg", "algeciras": "t:en/d/d8/Algeciras_CF_logo.svg", "antequera": "t:en/1/16/Antequera_CF_logo.svg",
    "arenas,arenas club,arenas de getxo": "t:en/2/23/Arenas_Club_de_Getxo_logo.svg", "atletico de madrid b,atletico madrid b,atletico madrileno": 1068, "aviles,real aviles,aviles industrial,real aviles industrial": "t:en/b/b2/Real_Avil%C3%A9s_Industrial_CF_logo.svg",
    "barakaldo": "t:en/d/df/Barakaldo_CF_logo.svg", "bilbao athletic": 93, "cacereno": "t:en/c/c1/CP_Cacere%C3%B1o_logo.svg", "cartagena,fc cartagena": 5419, "cultural,cultural leonesa": 10629, "deportivo fabril,fabril": 90,
    "europa,ce europa": "t:commons/c/c2/Club_Esportiu_Europa.svg", "extremadura": "t:en/7/71/CD_Extremadura_logo.svg", "gimnastic,nastic,gimnastic de tarragona": "t:en/b/be/Gimn%C3%A0stic_de_Tarragona_logo.svg", "hercules": "t:en/8/84/Hercules_CF_crest.svg",
    "huesca,sd huesca": 5413, "ibiza,ud ibiza": "t:en/c/ce/UD_Ibiza_logo.svg", "jaen,real jaen": "t:en/6/64/Real_Ja%C3%A9n_logo.svg", "juventud torremolinos,juventud de torremolinos": "t:en/6/63/Juventud_de_Torremolinos_CF_logo.svg", "logrones,ud logrones": 7206,
    "lugo,cd lugo": "t:en/0/09/CD_Lugo_logo.svg", "merida,ad merida": "t:en/8/8c/M%C3%A9rida_AD_logo.svg", "mirandes": 4515, "murcia,real murcia,real murcia cf": "t:en/9/93/Real_Murcia_CF_logo.svg", "ourense,ud ourense": "t:en/b/b8/UD_Ourense_logo.svg",
    "ponferradina": 5463, "pontevedra": "t:en/9/90/Pontevedra_CF_logo.svg", "racing ferrol,racing de ferrol": "t:en/1/1c/Racing_de_Ferrol_logo.svg", "rayo majadahonda": 9028, "real madrid castilla,castilla,rm castilla": 86, "real union": "t:en/d/dd/Real_Uni%C3%B3n_logo.svg",
    "sant andreu": "t:en/3/34/UE_Sant_Andreu_logo.svg", "teruel,cd teruel": "t:en/a/a9/CD_Teruel_logo.svg", "unionistas,unionistas de salamanca": "t:en/f/fa/Unionistas_de_Salamanca_CF_logo.svg", "villarreal b": 102, "zamora,zamora cf": "t:en/4/44/Zamora_CF_logo.svg", "zaragoza,real zaragoza": 91 },
  // Liga Femenina Endesa (los que comparten club con la masculina salen de la tabla)
  baloncesto: { "spar girona,uni girona": "w:en/8/82/Uni_Girona_2016.png", "movistar estudiantes,estudiantes": "t:commons/4/4b/Club_Baloncesto_Estudiantes_Madrid_%28logo%29.svg", "kutxabank araski,araski": "w:en/1/15/Araski_AES_new_logo.png",
    "inversus gernika bizkaia,lointek gernika bizkaia,gernika": "w:en/b/b1/Gernika_KESB.png" },
  balonmano: { "bada huesca,huesca": "w:en/5/5c/Huesca_handball_club.png", "puente genil,angel ximenez puente genil": "w:en/7/7b/BM_Puente_Genil.png", "villa de aranda,tubos aranda villa de aranda": "w:en/e/e9/CB_Villa_de_Aranda.png" },
  "futbol sala": { "o parrulo,o parrulo ferrol": "w:en/3/3f/O%27Parrulo_FS.png" },
  rugby: { "unio esportiva santboiana,santboiana": "w:en/9/9c/Santboiana.jpg", "ampo ordizia,ordizia": "w:en/6/68/Ordizia_RE.PNG", "bordeaux begles,union bordeaux begles": "t:en/b/b1/UnionBordeauxBeglesLogo.svg", "section paloise": "w:en/8/8a/Section_Paloise_2024.png",
    "leicester tigers": "t:en/a/ac/Leicester_Tigers_logo.svg", "getxo,getxo rugby": "t:en/e/e1/Getxo_RT.png", "el salvador,silverstorm el salvador": "w:en/7/76/El_salvador_rugby.jpg", "complutense cisneros,cisneros": "w:en/5/58/Cisneros_logo.png",
    "ciencias,ciencias sevilla,real ciencias": "w:en/a/aa/Ciencias_Shield.jpg", "la vila,huesitos la vila": "w:en/1/1c/CR_La_Vila.png" },
  hockey: { "igualada": "w:en/1/15/Igualada_HC_logo.jpg", "vic": "w:en/b/b2/Pat%C3%AD_Vic_logo.png", "reus deportiu,reus": "w:en/f/f7/Reus_Deportiu_logo.jpg", "liceo,hc liceo,deportivo liceo": "t:commons/c/cf/HCLiceoLogo.jpg" },
};

/** Cómo se busca cada deporte en Wikipedia (inglesa: es la que guarda los escudos) y lo que tiene que decir de la página. */
const BUSCA_ESCUDO = { futbol: ["football club", /\bfootball (club|team)\b/], "futbol de fuera": ["football club", /\bfootball (club|team)\b/], baloncesto: ["basketball club", /\bbasketball\b/], balonmano: ["handball club", /\bhandball\b/], "futbol sala": ["futsal club", /\bfutsal\b/],
  rugby: ["rugby club", /\brugby\b/], hockey: ["hockey club", /\bhockey\b/], voleibol: ["volleyball club", /\bvolleyball\b/], waterpolo: ["water polo club", /\bwater polo\b/] };

const Escudos = {
  DIAS: 30, DIAS_NO: 10,                          // cuánto se recuerda lo encontrado, y lo que no se encontró
  _hoy: new Map(),                                // "club:3" → el que ha dado su liga (baloncesto.js)
  _dibujoDe: new Map(),                           // dirección → l ("club:3"): para volver al dibujo si no carga
  _malos: new Set(),                              // los que no han cargado
  _cola: [], _pedidos: new Set(),

  direccion(c) {
    if (!c) return "";
    if (typeof c === "number") return logoEquipo(c);
    if (/^https:/.test(c)) return c;
    const s = c[0], r = c.slice(2);
    if (s !== "t") return SITIOS_ESCUDO[s] + r;
    const archivo = r.split("/").pop();
    return `https://thumb.wikimedia.org/wikipedia/${r.replace("/", "/thumb/")}/330px-${archivo}${/\.svg$/i.test(archivo) ? ".png" : ""}`;
  },
  _porNombre: new Map(Object.entries(ESCUDOS_NOMBRE).flatMap(([dep, l]) => Object.entries(l).flatMap(([nombres, c]) => nombres.split(",").map(n => [dep + "|" + n, c])))),

  /** El de verdad de un club ("club:3" o "club:TER:c1:c2:futbol|teruel"), o "" si no se conoce o no ha cargado. */
  real(l) {
    const p = l.split(":"), k = p.slice(4).join(":");
    const u = this._hoy.get(l) || this.direccion(p.length === 2 ? ESCUDOS_CLUBES[p[1]] : this._porNombre.get(k)) || (k && this.sabido(k)) || "";
    if (!u || this._malos.has(u)) return "";
    this._dibujoDe.set(u, l);
    return u;
  },
  /** La liga dice cuál lleva hoy (cambian cada verano): manda sobre la tabla. */
  poner(l, url) { if (/^https:\/\//.test(url || "")) this._hoy.set(l, url); },

  // ------------------------------------------------------------- buscar los que faltan
  _mem: null,
  memoria() { return this._mem ||= (() => { try { return JSON.parse(localStorage.getItem("escudos") || "{}"); } catch (e) { return {}; } })(); },
  sabido(k) { return this.memoria()[k]?.[0] || ""; },
  /** Buscar el de un club que solo se conoce por la guía: uno detrás de otro, sin prisa y una vez cada muchos días. */
  buscar(k, nombre) {
    const deporte = k.split("|")[0], ya = this.memoria()[k];
    if (!BUSCA_ESCUDO[deporte] || this._porNombre.has(k) || this._pedidos.has(k) || (ya && Date.now() - ya[1] < (ya[0] ? this.DIAS : this.DIAS_NO) * 864e5)) return;
    this._pedidos.add(k); this._cola.push([k, nombre, deporte]);
    this._t ||= setTimeout(() => this.siguiente(), 4000);          // primero, lo que se está pintando
  },
  async siguiente() {
    const x = this._cola.shift();
    if (!x || this._pedidos.size > 40) { this._t = null; return; }
    const [k, nombre, deporte] = x;
    try {
      const u = this.elegir(JSON.parse(await pedirAWikipedia("en", `${nombre} ${BUSCA_ESCUDO[deporte][0]}`, 5, 330, "&pilicense=any")), nombre, deporte), m = this.memoria();
      m[k] = [u, Date.now()];
      try { localStorage.setItem("escudos", JSON.stringify(Object.fromEntries(Object.entries(m).sort((a, b) => b[1][1] - a[1][1]).slice(0, 300)))); } catch (e) { /* sin sitio: solo en memoria */ }
      if (u) this.cambiar(k, u);
    } catch (e) { /* sin red: otro día */ }
    this._t = setTimeout(() => this.siguiente(), 1200);
  },
  /**
   * De lo que contesta Wikipedia, el escudo de ese club y de ningún otro: la página se tiene que llamar igual (sin contar «FC», «Club»…),
   * decir que es un club de ese deporte, que exista hoy, y tener de imagen un escudo (no una foto). Si valen dos páginas, ninguna.
   */
  elegir(j, nombre, deporte) {
    const palabras = t => [...new Set(Clubes_llave(t.replace(/\(.*?\)/g, "")).split(" ").filter(p => p && !/^(fc|cf|cb|bm|fs|cd|ud|sd|ad|ca|cp|ce|ue|rc|rk|hc|bc|kk|sc|ac|as|afc|club|de|del|la|el|the|unio|esportiva|deportivo|rugby|football|basket|basketball|basquet|handball|balonmano|futsal|hockey|volleyball)$/.test(p)))].sort().join(" ");
    const mio = palabras(nombre), re = BUSCA_ESCUDO[deporte][1];
    if (!mio) return "";
    const valen = Object.values(j.query?.pages || {}).filter(p => { const d = normalizar(p.description), f = p.pageimage || "";
      return palabras(p.title || "") === mio && re.test(d) && !/player|coach|season|league|competition|stadium|arena|venue|born|defunct|former|american football|women|reserve|national|futsal/.test(deporte === "futbol sala" ? d.replace("futsal", "") : d)
        && p.thumbnail?.source && !/flag|map|kit|stadium/i.test(f) && (/\.(svg|png)$/i.test(f) || /logo|crest|escud|badge/i.test(f)); });
    return valen.length === 1 ? valen[0].thumbnail.source.split("?")[0] : "";
  },
  /** Ya se sabe el de un club: ponerlo donde ahora se ve su dibujo, sin repintar nada. */
  cambiar(k, url) {
    for (const i of document.images) { const l = Clubes._deDibujo.get(i.getAttribute("src")); if (l && l.split(":").slice(4).join(":") === k) { this._dibujoDe.set(url, l); i.src = url; } }
  },
};

// Un escudo de verdad que no carga (sin red, o la página lo ha cambiado de sitio): el dibujado, en la misma imagen y antes de que la pantalla la dé por perdida
document.addEventListener("error", ev => {
  const i = ev.target, u = i?.tagName === "IMG" && i.getAttribute("src"), l = u && Escudos._dibujoDe.get(u);
  if (!l) return;
  ev.stopImmediatePropagation();
  Escudos._malos.add(u); i.src = Clubes.dibujo(l);
}, true);
addEventListener("online", () => Escudos._malos.clear());
