/* =============================================================================
   datos/cinegratis.js — Cine libre y gratis de Internet Archive (archive.org), para ver
   o descargar: descarga directa de su servidor, sin compartir nada con nadie.

   Allí sube cosas cualquiera y muchas dicen ser «de dominio público» sin serlo. Por eso NO
   se busca en todo, solo en lo que tiene sentido que sea libre:
     · hasta 1930 y marcado como dominio público (en EE. UU., de donde es el archivo, lo es
       todo lo publicado hasta entonces; en otros países puede depender del autor)
     · desde 2003 con licencia Creative Commons, que puso quien lo hizo
   y nunca en tráileres, grabaciones caseras ni material suelto.

   Solo se usan archivos de vídeo (SEGUROS) y siempre de archive.org.
   Lo que se abre se guarda en la fuente «cine» (datos/fuentes.js): así sale en Seguir viendo,
   favoritos y descargas como una película más.
   ============================================================================= */

const CineGratis = {
  ID: "cine",
  SEGUROS: /\.(mp4|m4v|mkv|webm|ogv|avi)$/i,
  IDIOMAS: [["", "Cualquier idioma"], ["es", "En español o subtituladas"], ["mudo", "Cine mudo"], ["en", "En inglés"], ["fr", "En francés"], ["it", "En italiano"], ["de", "En alemán"], ["pt", "En portugués"]],
  _LENGUA: { es: 'spa OR spanish OR español OR castellano', en: "eng OR english", fr: "fre OR fra OR french", it: "ita OR italian", de: "ger OR deu OR german", pt: "por OR portuguese" },

  /** Elegidas a mano (identificador, título, año, sinopsis, género). Comprobadas en archive.org. */
  SELECCION: [
    ["Sintel", "Sintel", "2010", "Una joven recorre medio mundo buscando a la cría de dragón que cuidó. Corto de animación de la Fundación Blender.", "Animación,Fantasía"],
    ["BigBuckBunny_124", "Big Buck Bunny", "2008", "Un conejo enorme y bonachón se harta de tres roedores que molestan a todo el bosque.", "Animación,Comedia"],
    ["Tears-of-Steel", "Tears of Steel", "2012", "Un grupo de científicos intenta arreglar el pasado para salvar Ámsterdam de los robots.", "Ciencia ficción"],
    ["CosmosLaundromatFirstCycle", "Cosmos Laundromat", "2015", "Una oveja sin ganas de nada conoce a un vendedor que le ofrece todas las vidas que quiera.", "Animación,Fantasía"],
    ["elephants_dream_voscastellano", "Elephants Dream", "2006", "Dos personajes recorren una máquina gigantesca que solo uno de ellos entiende. Con subtítulos en castellano.", "Animación,Ciencia ficción"],
    ["Caminandes1LlamaDrama", "Caminandes: Llama Drama", "2013", "Una llama de la Patagonia solo quiere cruzar la carretera.", "Animación,Comedia"],
    ["CaminandesLlamigos", "Caminandes: Llamigos", "2016", "La llama Koro se disputa las últimas bayas del invierno con un pingüino.", "Animación,Comedia"],
    ["agent327operationbarbershop", "Agente 327: Operación Barbería", "2017", "Un agente secreto entra en una barbería que esconde algo más que tijeras.", "Animación,Acción"],
    ["Sita_Sings_the_Blues", "Sita Sings the Blues", "2008", "El Ramayana contado con canciones de los años veinte y la ruptura de su autora. En inglés.", "Animación,Música"],
    ["ElHotelElectrico", "El hotel eléctrico", "1908", "Segundo de Chomón: un hotel donde el equipaje se deshace solo. Una joya del truco cinematográfico.", "Comedia,Fantasía"],
    ["The_General_Buster_Keaton", "El maquinista de La General", "1926", "Buster Keaton persigue su locomotora robada en plena guerra de Secesión.", "Comedia,Aventura"],
    ["SteamboatBillJr", "El héroe del río", "1928", "Buster Keaton, un barco viejo y el ciclón más famoso del cine mudo.", "Comedia"],
    ["OneWeek", "Una semana", "1920", "Unos recién casados montan una casa por piezas. Las piezas no están de acuerdo.", "Comedia"],
    ["CC_1917_06_17_TheImmigrant", "Charlot emigrante", "1917", "Charlot llega en barco a Nueva York sin un centavo.", "Comedia"],
    ["CC_1916_12_04_TheRink", "Charlot, héroe del patín", "1916", "Camarero desastroso de día, patinador brillante a la hora de comer.", "Comedia"],
    ["CC_1917_10_22_TheAdventurer", "Charlot, evadido", "1917", "Un preso fugado acaba de invitado en una fiesta elegante.", "Comedia"],
    ["Nosferatu_DVD_quality", "Nosferatu", "1922", "El conde Orlok se muda. La primera gran película de vampiros.", "Terror"],
    ["DasKabinettdesDoktorCaligariTheCabinetofDrCaligari", "El gabinete del doctor Caligari", "1919", "Un feriante, un sonámbulo y una serie de asesinatos entre decorados torcidos.", "Terror"],
    ["ThePhantomoftheOpera", "El fantasma de la Ópera", "1925", "Lon Chaney vive bajo la Ópera de París.", "Terror"],
    ["TheGolem_893", "El Golem", "1920", "Un rabino de Praga da vida a un gigante de barro.", "Terror,Fantasía"],
    ["The_Hunchback_of_Notre_Dame", "El jorobado de Notre Dame", "1923", "Lon Chaney es Quasimodo en una superproducción de la época.", "Drama"],
    ["lost_world", "El mundo perdido", "1925", "Una expedición encuentra dinosaurios. Los efectos abrieron el camino a todo lo que vino después.", "Aventura,Ciencia ficción"],
    ["20000LeaguesUndertheSea", "20.000 leguas de viaje submarino", "1916", "El capitán Nemo y las primeras imágenes submarinas del cine.", "Aventura"],
    ["iron_mask", "La máscara de hierro", "1929", "Douglas Fairbanks vuelve a ser D'Artagnan.", "Aventura"],
    ["BattleshipPotemkin", "El acorazado Potemkin", "1925", "El motín de un barco y la escalera de Odesa.", "Drama"],
    ["Intolerance", "Intolerancia", "1916", "Cuatro historias de cuatro épocas, contadas a la vez.", "Drama"],
    ["last_of_the_mohicans_1920", "El último mohicano", "1920", "Aventuras en la frontera durante la guerra entre franceses e ingleses.", "Aventura"],
  ],

  imagen: id => `https://archive.org/services/img/${encodeURIComponent(id)}`,
  fila(id, n, a, sin = "", gen = "", idi = "") {
    return [`mov:${this.ID}~${id}`, "P", n, this.imagen(id), String(a || ""), "Cine gratis", "Internet Archive", "", 0, gen, 0, sin, { cine: id, idi }];
  },
  /** Una fila, como elemento para pintar (aunque todavía no esté en el catálogo). */
  item(f) {
    const [c, , n, l, a, cat, g, u, o, gen, r, sin, mas] = f;
    return Catalogo.porClave.get(c) || { c, t: "Películas", n, l, a, cat, g, u, o, gen: gen ? gen.split(",") : [], r, sin, d: false, fu: this.ID, ...mas, b: normalizar(n), fila: f };
  },
  seleccion() { return this.SELECCION.map(x => this.item(this.fila(...x))); },

  /** Lo que se le pide al buscador de archive.org. */
  consulta(texto, idioma) {
    const palabras = normalizar(texto).replace(/[^a-z0-9 ]/g, " ").trim();
    const mudo = "(year:[1895 TO 1930] AND collection:(silent_films OR feature_films) AND licenseurl:*publicdomain*)";
    const libre = "(year:[2003 TO 2040] AND licenseurl:*creativecommons.org\\/licenses* AND collection:(feature_films OR short_films OR animationandcartoons)"
      + (this._LENGUA[idioma] ? ` AND language:(${this._LENGUA[idioma]})` : "") + ")";
    return `mediatype:movies AND ${idioma === "mudo" ? mudo : this._LENGUA[idioma] ? libre : `(${mudo} OR ${libre})`} AND NOT collection:(movie_trailers OR home_movies OR stock_footage)`
      + (palabras ? ` AND (title:(${palabras}) OR creator:(${palabras}) OR subject:(${palabras}))` : "");
  },
  ADULTO: /\b(erotic|porn|xxx|sex|nude|adult|desnud|sexual)/i,

  /** Buscar: devuelve elementos listos para pintar. */
  async buscar(texto = "", idioma = "", pagina = 1) {
    const url = "https://archive.org/advancedsearch.php?q=" + encodeURIComponent(this.consulta(texto, idioma))
      + ["identifier", "title", "year", "language", "subject"].map(c => "&fl[]=" + c).join("") + `&sort[]=downloads+desc&rows=60&page=${pagina}&output=json`;
    const r = JSON.parse(await pedirSinNavegador(url)).response || {}, uno = v => Array.isArray(v) ? v[0] : v || "";
    const elegidas = new Set(this.SELECCION.map(x => x[0]));
    const items = (r.docs || []).filter(d => /^[\w.-]+$/.test(d.identifier) && !this.ADULTO.test(`${uno(d.title)} ${[].concat(d.subject || []).join(" ")}`))
      .map(d => this.item(elegidas.has(d.identifier) ? this.fila(...this.SELECCION.find(x => x[0] === d.identifier)) : this.fila(d.identifier, this.titulo(uno(d.title)), d.year, "", "", idioma)));
    return { items, total: r.numFound || 0 };
  },
  /** "Charlie Chaplin's \"The Rink\"" → "The Rink" (el resto, sin comillas ni años sueltos). */
  titulo: t => String(t).replace(/^Charlie Chaplin'?s\s+/i, "").replace(/["“”]/g, "").replace(/_/g, " ").replace(/\s*\(\s*\d{4}\s*\)\s*$/, "").trim() || "Sin título",

  /** Ficha: que el elemento esté en el catálogo (y se quede guardado). */
  async abrir(item) {
    if (!Catalogo.porClave.has(item.c)) {
      const p = Fuentes.paquetes.get(this.ID) || { items: [], eps: {} };
      p.items = [item.fila, ...p.items].slice(0, 300);
      await Fuentes.poner({ id: this.ID, tipo: "cine", nombre: "Cine gratis" }, p, { callado: true });
      Catalogo.recomponer(); Meta.aplicarTodo();
    }
    ir("#/ficha/" + encodeURIComponent(item.c));
  },

  /**
   * Antes de ver o descargar: averiguar cuál es su archivo de vídeo. Devuelve false si no hay ninguno que valga.
   * Lo que no es de esta fuente pasa sin más.
   */
  async preparar(clave) {
    if (!String(clave).startsWith(`mov:${this.ID}~`)) return true;
    const id = clave.slice(clave.indexOf("~") + 1);
    let it = Catalogo.porClave.get(clave);
    if (it?.u) return true;
    try {
      const m = JSON.parse(await pedirSinNavegador(`https://archive.org/metadata/${encodeURIComponent(id)}`));
      const v = this.elegirArchivo(m.files || []);
      if (!v) { nota("Esta película no tiene ningún vídeo que se pueda ver aquí"); return false; }
      const dir = n => `https://archive.org/download/${encodeURIComponent(id)}/${n.split("/").map(encodeURIComponent).join("/")}`;
      const subs = (m.files || []).filter(f => /\.(srt|vtt)$/i.test(f.name)).slice(0, 12).map(f => ({ u: dir(f.name), n: f.name.replace(/^.*\/|\.\w+$/g, "") }));
      const p = Fuentes.paquetes.get(this.ID) || { items: [], eps: {} };
      let fila = p.items.find(i => i[0] === clave);
      if (!fila) {                                       // la ha mandado otro aparato: se añade aquí
        const s = this.SELECCION.find(x => x[0] === id), uno = x => Array.isArray(x) ? x[0] : x || "";
        fila = s ? this.fila(...s) : this.fila(id, this.titulo(uno(m.metadata?.title)), uno(m.metadata?.year));
        p.items.unshift(fila);
      }
      fila[7] = dir(v.name); fila[12] = { ...fila[12], subtitulos: subs };
      if (!fila[11] && m.metadata?.description) fila[11] = String([].concat(m.metadata.description)[0]).replace(/<[^>]+>/g, " ").replace(/&\w+;|https?:\S+/g, " ").replace(/\s+/g, " ").trim().slice(0, 450);
      await Fuentes.poner({ id: this.ID, tipo: "cine", nombre: "Cine gratis" }, p, { callado: true });
      Catalogo.recomponer(); Meta.aplicarTodo();
      return true;
    } catch (e) { nota("No se ha podido abrir. ¿Hay internet?"); return false; }
  },

  /** El vídeo que mejor va: MP4 de 480 líneas o más, sin pasarse de 2 GB; si no, el que haya. */
  elegirArchivo(files) {
    const nota = f => (/\.mp4$|\.m4v$/i.test(f.name) ? 4 : /\.(mkv|webm)$/i.test(f.name) ? 3 : 1) + (+f.height >= 480 ? 2 : 0) + (+f.height >= 720 ? .5 : 0) - (+f.size > 2e9 ? 4 : 0) - (/trailer|sample/i.test(f.name) ? 5 : 0);
    return files.filter(f => this.SEGUROS.test(f.name) && +f.size > 1e5).sort((a, b) => nota(b) - nota(a) || b.size - a.size)[0] || null;
  },
};
