/* Prueba.swift — Prueba automática en el iPhone simulado (iphone/pruebas/humo.sh). Solo en la compilación de pruebas: la app que se
   publica no la lleva. Hace lo que haría una persona y dice qué ha ido bien («PRUEBA ✓ …»); con «FOTO …» se hace una foto de la pantalla. */
#if DEBUG
import CryptoKit
import UIKit
import WebKit

@MainActor
enum Prueba {
    nonisolated static let base = ProcessInfo.processInfo.environment["TVSP_PRUEBA"] ?? ""
    nonisolated static var activa: Bool { !base.isEmpty }
    nonisolated static func seVe() {}
    nonisolated static func cerrado() {}
    private static var mal = 0
    private static var web: WKWebView { PantallaWeb.shared.web }

    nonisolated static func empezar() { if activa { Task { @MainActor in await todo(); print("PRUEBA FIN \(mal)"); fflush(stdout) } } }

    private static func espera(_ s: Double) async { try? await Task.sleep(nanoseconds: UInt64(s * 1e9)) }
    private static func js(_ c: String) async -> Any? {
        do { return try await web.callAsyncJavaScript(c, arguments: [:], in: nil, contentWorld: .page) }
        catch { let m = (error as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? error.localizedDescription; print("   js: \(m) en \(c.prefix(120))"); return nil }
    }
    private static func bien(_ c: String) async -> Bool { (await js("return !!(\(c))")) as? Bool ?? false }
    private static func mira(_ n: String, _ ok: Bool, _ x: Any? = nil) { if !ok { mal += 1 }; print("PRUEBA \(ok ? "✓" : "✗") \(n)\(ok || x == nil ? "" : "  → \(x!)")"); fflush(stdout) }
    private static func foto(_ n: String) async { await espera(0.6); print("FOTO \(n)"); fflush(stdout)
        let f = (ProcessInfo.processInfo.environment["TVSP_FOTOS"] ?? "") + "/\(n).hecha"; _ = await hasta(45) { FileManager.default.fileExists(atPath: f) } }
    private static func hasta(_ s: Double, _ f: () async -> Bool) async -> Bool { let t = Date(); while Date().timeIntervalSince(t) < s { if await f() { return true }; await espera(0.25) }; return await f() }
    private static func ir(_ r: String, _ s: Double = 1.2) async { _ = await js("ir(\(r.js))"); await espera(s) }
    private static var rep: Reproductor? { Reproductor.actual }
    private static func seVeVideo(_ s: Double = 14) async -> Bool { await hasta(s) { rep?.e.visto != nil } }
    private static func cerrar() async { rep?.salir(); _ = await hasta(5) { rep == nil }; await espera(1.2) }

    private static func todo() async {
        mira("la web carga", await hasta(240) { await bien("typeof Catalogo !== 'undefined' && document.querySelector('#url-lista, .perfiles, .marco, .lista-config')") })
        await foto("01-primera-vez")
        mira("es la app, en un móvil", await bien("EN_APP && ES_MOVIL && !EN_ESCRITORIO && !ES_TELE"))
        mira("Nativo contesta al momento", (await js("return Nativo.version()")) as? String == Puente.version, await js("return Nativo.version()"))
        mira("la cuenta se guarda y se pone", await bien("Nativo.guardarCuenta('a\"b', 'c/d') && Nativo.hayCuenta() && Nativo.completar('u={U}&p={P}') === 'u=a\\\\\"b&p=c/d'"), await js("return Nativo.completar('u={U}&p={P}')"))
        mira("otra cuenta", await bien("Nativo.guardarCuentaDe('l1', 'ana', 'x') && Nativo.completar('{U:l1}/{P:l1}/{U:l2}') === 'ana/x/{U:l2}'"))
        mira("se puede buscar con la voz", await bien("HAY_VOZ && !!Nativo.voz"))
        mira("hay sitio", ((await js("return Nativo.espacioLibre()")) as? NSNumber)?.doubleValue ?? 0 > 1000)
        mira("lo que no hay no se ofrece y lo que hay sí", await bien("HAY_VOZ && Nativo.actualizar && Nativo.versionInstalada() === Nativo.version() && !Nativo.enviarDlna && Grabaciones.disponible() && Nativo.avisosGol && Vigilancia.disponible() && MisVideos.disponible() && HAY_MANDO && HAY_GUARDADO"))
        // Casi todos los proveedores van por http: que iOS no lo prohíba (con el servidor de aquí al lado no se nota)
        let fuera = await withCheckedContinuation { c in MiraInicio.mirar("http://captive.apple.com/hotspot-detect.html", 2048) { c.resume(returning: $0) } }
        mira("el http de fuera está permitido", [200, 206].contains(fuera["http"] as? Int ?? 0), fuera)
        // El mando y lo de casa van por http a una dirección de la red (192.168…): iOS tampoco debe prohibirlo
        if let ip = ipDeCasa() { mira("una dirección de la red de casa contesta", await bien("(await pedir('\(base.replacingOccurrences(of: "127.0.0.1", with: ip))/mando', { o: 'ok' }, 6000)).ok === true"), await js("return await pedir('\(base.replacingOccurrences(of: "127.0.0.1", with: ip))/mando', { o: 'ok' }, 6000).catch(e => e.message)")) }
        mira("los avisos de gol y la vigilancia, con el código del ordenador", Vigia.shared.paraProbar == "goles true cuenta true", Vigia.shared.paraProbar)
        Vigia.shared.avisosGol(#"{"activo":true,"goles":true,"final":true,"rivales":false,"favoritos":[{"id":83,"n":"Barcelona","dep":"soccer"}],"ligas":[{"slug":"esp.1","tabla":true,"dep":"soccer","fam":"soccer"}],"cajas":[]}"#)
        let dia = await Vigia.shared.probarGol(); mira("y miran los partidos de hoy", dia.contains("\"partidos\""), [dia.prefix(200), Registro.texto.suffix(300)] as [Any]); Vigia.shared.avisosGol(#"{"activo":false}"#)
        // La lista, por su dirección, escribiéndola como una persona
        _ = await js("const u = document.querySelector('#url-lista'); u.value = \((base + "/lista.m3u").js); u.dispatchEvent(new Event('input')); document.querySelector('#cargar-url').click()")
        mira("la lista se descarga y se lee", await hasta(20) { await bien("Catalogo.items.length > 40") }, await js("return document.body.innerText.slice(0, 300)"))
        mira("y se borra (lleva la contraseña)", await bien("(await fetch('/datos/lista.m3u')).status === 404"))
        mira("la contraseña no está en la web", await bien("!JSON.stringify(Catalogo.items).includes('secreta') && JSON.stringify(Catalogo.items).includes('{P}')"))
        _ = await js("localStorage.setItem('bienvenida', '1'); localStorage.setItem('tmdbAviso', '1')")
        await espera(1)
        if await bien("document.querySelector('#nuevo')") {
            _ = await js("document.querySelector('#nuevo').click(); await new Promise(r => setTimeout(r, 400)); const t = document.querySelector('.dlg-texto'); t.value = 'Iván'; t.dispatchEvent(new Event('input')); [...document.querySelectorAll('.dialogo .boton')].at(-1).click(); await new Promise(r => setTimeout(r, 700)); document.querySelector('.dialogo [data-si]')?.click()")
        }
        mira("perfil abierto", await hasta(8) { await bien("Perfil.id && document.querySelector('.marco')") })
        if ProcessInfo.processInfo.environment["TVSP_SOLO"] == "pelis" { _ = await js("window.__clave = n => Catalogo.items.find(i => i.n === n).c; 0"); return await pelisDificiles() }
        _ = await js("""
        const b = Math.floor(Date.now() / 1000 / 3600) * 3600 - 3600; Catalogo.epg = { base: b, canales: {} };
        for (const i of Catalogo.items.filter(i => i.d)) Catalogo.epg.canales[i.c] = [[0, 150, 'Programa de ' + i.n], [150, 230, 'El tiempo'], [230, 400, 'Cine: Una tarde cualquiera']];
        const L = Catalogo.items.find(i => i.n.includes('LaLiga')); Catalogo.epg.canales[L.c] = [[0, 40, 'Previa'], [40, 180, 'DIRECTO LaLiga EA Sports: Barcelona - Real Madrid · LaLiga EA Sports'], [180, 400, 'Resumen']]; 0
        """)
        for (r, n) in [("#/inicio", "02-inicio"), ("#/s/TV", "03-directo"), ("#/s/Guía", "04-guia"), ("#/s/Deportes", "05-deportes"), ("#/cine", "06-cine"), ("#/s/Películas", "07-peliculas"), ("#/buscar", "08-buscar"), ("#/mio", "09-mio"), ("#/ajustes", "10-ajustes"), ("#/avisos", "11-avisos"), ("#/mando", "12-mando")] { await ir(r); await foto(n) }
        mira("nada pide salir de la app", await bien("(ir('#/mio'), await new Promise(r => setTimeout(r, 600)), !document.querySelector('[data-ir=salir]'))"))

        // --- Un canal
        _ = await js("window.__clave = n => Catalogo.items.find(i => i.n === n).c; reproducir(__clave('La 1 HD'))")
        mira("un canal se ve", await seVeVideo(), rep.map { "intento \($0.e.intento) urls \($0.e.urls.count) \(Registro.texto.suffix(600))" })
        await espera(1.5); rep?.canal(0); rep?.view.layoutIfNeeded(); await espera(0.1)
        _ = await seVeVideo(); controles("mostrar"); await foto("20-canal")
        mira("en horizontal", (rep?.view.bounds.width ?? 0) > (rep?.view.bounds.height ?? 0), rep?.view.bounds)
        rep?.canal(1); await espera(0.3); rep?.canal(1)
        mira("cambia de canal pasando rápido", rep?.e.titulo == "Antena 3", rep?.e.titulo)
        mira("y se ve", await seVeVideo())
        // Zapping como un loco: que no se congele ni se quede con varios a la vez
        for i in 0..<45 { rep?.canal(i % 7 == 0 ? -1 : 1); await espera([0.05, 0.12, 0.28, 0.3, 0.45, 0.7, 1.1, 0.26][i % 8]) }
        rep?.irACanal(2); mira("tras 45 cambios seguidos, el que toca se ve", await seVeVideo(25) && rep?.e.titulo == "Antena 3", [rep?.e.titulo ?? "", Registro.texto.suffix(300)] as [Any])
        for _ in 0..<6 { let c = rep?.e.clave ?? ""; await cerrar(); _ = await js("rep.abierto = -1e9; reproducir(\(c.js))"); await espera(0.7) }
        mira("abrir y cerrar seguido", await seVeVideo(25))
        mira("la web sabe el canal nuevo", await bien("Vivo.clave === __clave('Antena 3') || Conexion.queAqui.includes('Antena 3')"), await js("return [Vivo.clave, Conexion.queAqui].join()"))
        let hoja = await js("""
            const e = (id, n, co, co2) => ({ id, n, l: '', co, co2 }), f = { id: 1, liga: 'esp.1', deporte: 'soccer', comp: 'LaLiga', ronda: 'regular-season 17', ini: Date.now() / 1000 - 4000, estado: 'in', local: e(83, 'Barcelona', 'a50044', '004d98'), visit: e(86, 'Real Madrid', 'febe10', 'ffffff') };
            const s = (t, min, eq, n, n2 = '') => ({ t, min, eq, n, n2, orden: parseInt(min) }), antes = { ...Vivo };
            Object.assign(Vivo, { f, hora: Date.now(), otros: [], tabla: null, resumen: { racha: { 83: 'WWDWW', 86: 'WWWLW' }, alineaciones: [] }, m: { ...f, goles: [2, 1], tiempo: "67'", sucesos: [s('gol', "12'", 83, 'Delantero Uno', 'Medio Dos'), s('amarilla', "23'", 86, 'Central Tres'), s('gol', "38'", 86, 'Punta Cuatro'), s('cambio', "58'", 86, 'Entra Cinco', 'Sale Seis')],
              datos: [{ n: 'Posesión', v: ['59 %', '41 %'], x: [59, 41] }, { n: 'Tiros', v: ['14', '9'], x: [14, 9] }], mejores: [] } });
            const h = htmlPanelPartido(); Object.assign(Vivo, antes); return h
            """) as? String ?? ""
        mira("la web prepara los datos del partido", hoja.contains("Delantero Uno"), hoja.prefix(200))
        Reproductor.panelPartido(rep?.e.clave ?? "", hoja)
        controles("mostrar"); await foto("21-partido-boton"); controles("partido"); mira("y se ven en su panel", await hasta(12) { ((await rep?.hojaDelPartido?.js("document.querySelector('.pn')?.innerText")) as? String ?? "").contains("Delantero Uno") }); await espera(1); await foto("22-partido-panel"); controles("canales"); await foto("23-canales"); controles("cerrar")
        rep?.avisoPartido("⚽ <b>Gol del Betis</b><br>Betis 1-0 Sevilla"); await foto("24-gol")
        controles("diagnostico"); await espera(9); await foto("25-diagnostico"); controles("cerrar")
        rep?.pausa(); await espera(0.6); mira("pausa", rep?.e.pausaDesde != nil); rep?.pausa()
        rep?.aSegundoPlano(); await espera(2.5)
        mira("en segundo plano suelta la conexión", (await conexiones())["vivas"] as? Int == 0, await conexiones())
        rep?.aPrimerPlano(); mira("y al volver sigue", await seVeVideo())
        // Retroceder, pausar y volver al directo, sin pedir nada otra vez al servidor
        let antesDe = (await conexiones())["pedidas"] as? Int ?? 0
        mira("se puede retroceder", await hasta(25) { (rep?.e.ventana ?? 0) > 16 }, rep?.e.ventana); mira("en directo, la barra dice que es el directo", (rep?.e.atras ?? 99) < 9, rep?.e.atras)
        controles("mostrar"); await foto("28-directo")
        rep?.saltar(-10); await espera(1.5); mira("diez segundos atrás", await seVeVideo() && (9...22).contains(rep?.e.atras ?? 0), rep?.e.atras); controles("mostrar"); await foto("29-diez-atras")
        rep?.alDirecto(); await espera(1.5); mira("y volver al directo", await seVeVideo() && (rep?.e.atras ?? 99) < 9, rep?.e.atras)
        rep?.pausa(); await espera(6); rep?.pausa(); await espera(1.5); mira("tras una pausa sigue donde estaba", (rep?.e.atras ?? 0) > 6 && rep?.e.visto != nil, rep?.e.atras)
        for _ in 0..<6 { rep?.saltar(-2); await espera(0.12) }; await espera(1); mira("varios saltos seguidos", await seVeVideo() && (rep?.e.atras ?? 0) > 15, rep?.e.atras)
        mira("todo con la misma conexión", ((await conexiones())["pedidas"] as? Int ?? 0) == antesDe, await conexiones())
        // Grabar lo que se ve, seguir grabando con el vídeo cerrado y verla después
        rep?.grabar(); await espera(5); controles("mostrar"); await foto("2a-grabando")
        mira("graba lo que se ve", await bien("Grabaciones.enCurso()?.bytes > 500000"), await js("return Nativo.grabaciones()"))
        await cerrar(); await espera(4); let v1 = await conexiones()
        mira("con el vídeo cerrado sigue, con una sola conexión", v1["vivas"] as? Int == 1 && Grabadora.shared.estaGrabando, v1)
        let gb = ((await js("return Grabaciones.lista()[0].bytes")) as? NSNumber)?.intValue ?? 0; await espera(3); let gc = ((await js("return Grabaciones.lista()[0].bytes")) as? NSNumber)?.intValue ?? 0; mira("y crece", gc > gb + 20_000, [gb, gc])
        _ = await js("Grabaciones.parar()"); await espera(1.5); mira("al parar suelta la conexión", (await conexiones())["vivas"] as? Int == 0, await conexiones())
        await ir("#/s/Guardado", 1); await foto("2b-grabaciones")
        _ = await js("verGuardado(Grabaciones.lista()[0].id)"); mira("la grabación se ve", await seVeVideo() && rep?.e.archivo == true, [rep?.e.urls ?? [], Registro.texto.suffix(300)] as [Any]); await espera(2); mira("y se sabe lo que dura", (rep?.e.dur ?? 0) > 8, rep?.e.dur); await cerrar()
        _ = await js("Grabaciones.borrar(Grabaciones.lista()[0].id)"); mira("se borra", await bien("!Grabaciones.lista().length"))
        // La emisión gratuita de una cadena, con el reproductor de iOS
        Reproductor.abrir(["clave": "abierto", "titulo": "Una cadena", "directo": true, "gratis": true, "urls": [base + "/abierto/directo.m3u8"], "canales": [["c": "abierto", "n": "Una cadena", "u": [base + "/abierto/directo.m3u8"], "g": true]]])
        mira("la emisión de una cadena, con el reproductor de iOS", await seVeVideo(20) && Registro.texto.contains("con el reproductor de iOS"), Registro.texto.suffix(500)); await espera(2); controles("mostrar"); await foto("2c-cadena")
        rep?.saltar(-10); await espera(3); mira("y también retrocede", (rep?.e.atras ?? 0) > 7, [rep?.e.atras ?? -1, rep?.e.ventana ?? -1]); await cerrar()
        _ = await js("reproducir(__clave('Antena 3'))"); _ = await seVeVideo()
        rep?.irACanal(rep?.e.canales.firstIndex { $0.nombre == "Canal a trozos" } ?? 0); mira("un canal que en realidad es una lista de trozos", await seVeVideo(20) && rep?.e.titulo == "Canal a trozos", Registro.texto.suffix(400)); await espera(3)
        // Un canal que el proveedor no da: enseguida la emisión gratuita, y la próxima vez directamente ella, sin tocar la cuenta
        await cerrar(); _ = await js("Abierto.canales = { [canonCanal('Cadena negada')]: \((base + "/abierto/directo.m3u8").js) }; Abierto._porClave.clear()")
        var cuando = Date(); _ = await js("reproducir(__clave('Cadena negada'))"); mira("si el proveedor no lo da, la emisión gratuita, sin esperas", await seVeVideo() && rep?.e.intento == rep?.e.gi && Date().timeIntervalSince(cuando) < 9, [Date().timeIntervalSince(cuando), Registro.texto.suffix(500)] as [Any])
        mira("y en casa ya no sale en uso", await bien("!Conexion.viendoAqui && Funciona.via(__clave('Cadena negada')) === 'g'")); await cerrar()
        let pedidas1 = (await conexiones())["pedidas"] as? Int ?? 0; cuando = Date()
        _ = await js("reproducir(__clave('Cadena negada'))"); mira("la próxima vez, directamente", await seVeVideo() && rep?.e.intento == 0 && rep?.e.gi == 0, rep?.e.urls); mira("sin pedirle nada a la cuenta", ((await conexiones())["pedidas"] as? Int ?? -1) == pedidas1); await cerrar()
        // Uno que en .ts no contesta y en HLS sí: se cambia pronto, y luego se va directo
        cuando = Date(); _ = await js("reproducir(__clave('Canal lento'))"); mira("uno que no contesta: se prueba de otra forma a los 7 segundos", await seVeVideo(25) && rep?.e.intento == 1, [Date().timeIntervalSince(cuando), Registro.texto.suffix(400)] as [Any]); await cerrar()
        _ = await js("reproducir(__clave('Canal lento'))"); _ = await seVeVideo(25); await cerrar()
        cuando = Date(); _ = await js("reproducir(__clave('Canal lento'))"); mira("y si se repite, la siguiente vez entra a la primera", await seVeVideo(25) && rep?.e.intento == 0 && Date().timeIntervalSince(cuando) < 7, [Date().timeIntervalSince(cuando), rep?.e.urls ?? []] as [Any])
        rep?.irACanal(rep?.e.canales.firstIndex { $0.nombre == "Canal caído" } ?? 0); mira("un canal caído se dice", await hasta(45) { rep?.e.fallos.isEmpty == false }); await espera(8); await foto("26-canal-caido")
        await cerrar(); mira("se cierra", rep == nil)
        mira("vuelve a estar de pie", await hasta(4) { web.bounds.height > web.bounds.width }, web.bounds)
        mira("la web lo apunta", await bien("!Conexion.viendoAqui && Caidos.lista[__clave('Canal caído')]"), await js("return JSON.stringify(Caidos.lista)"))
        mira("la raya, bajo su pestaña", await bien("(() => { const b = document.querySelector('#sub .activo').getBoundingClientRect(), r = document.querySelector('#sub .raya').getBoundingClientRect(); return Math.abs(b.left - r.left) < 3 && Math.abs(b.width - r.width) < 3; })()")); await foto("27-tras-cerrar")

        // --- Una peli
        await ir("#/s/Películas", 0.8); _ = await js("ir('#/ficha/' + encodeURIComponent(__clave('Peli buena')))"); await foto("30-ficha")
        _ = await js("reproducir(__clave('Peli buena'))")
        mira("una peli .mkv se ve", await seVeVideo(), Registro.texto.suffix(500)); await espera(2)
        mira("se sabe lo que dura", abs((rep?.e.dur ?? 0) - 400) < 5, rep?.e.dur)
        rep?.irA(200); mira("salta a la mitad", await hasta(12) { (201.5...220).contains(rep?.e.pos ?? 0) }, rep?.e.pos); controles("mostrar"); await foto("31-peli")
        rep?.llena = true; await foto("32-peli-llena"); let iba = rep?.e.pos ?? 0; await cerrar()
        mira("se guarda por dónde ibas", await bien("Math.abs(Perfil.progreso(__clave('Peli buena')).pos - \(iba)) < 5"), await js("return JSON.stringify(Perfil.progreso(__clave('Peli buena')))"))
        _ = await js("reproducir(__clave('Peli buena'), -1)"); _ = await seVeVideo(); mira("sigue por ahí", await hasta(5) { (rep?.e.pos ?? 0) > 190 }, rep?.e.pos); await cerrar()
        _ = await js("reproducir(__clave('Peli con índice al final'))"); mira("un .mp4 con el índice al final se ve", await seVeVideo(), Registro.texto.suffix(500)); await cerrar()
        _ = await js("reproducir(__clave('Peli que ya no está'))"); mira("la que ya no está: lo dice", await hasta(30) { await bien("/ya no tiene este título/.test(document.querySelector('.dialogo')?.innerText || '')") }, await js("return document.querySelector('.dialogo')?.innerText")); await foto("33-no-esta")
        _ = await js("cerrarDialogo()"); await espera(1)
        _ = await js("reproducir(__clave('Peli rechazada'))"); mira("la rechazada: lo dice tras reintentar", await hasta(50) { await bien("/no deja verlo/.test(document.querySelector('.dialogo')?.innerText || '')") }, await js("return document.querySelector('.dialogo')?.innerText"))
        _ = await js("cerrarDialogo()"); await espera(1)

        _ = await js("reproducir(__clave('Peli de cuenta estricta'))"); mira("con una cuenta que rechaza la segunda conexión, se ve", await seVeVideo(20), Registro.texto.suffix(500))
        rep?.irA(300); mira("y deja saltar", await hasta(12) { (rep?.e.pos ?? 0) > 301.5 } && rep?.e.cortes == 0, rep?.e.pos); await cerrar()
        _ = await js("reproducir(__clave('Peli buena'), 0)"); _ = await hasta(10) { rep != nil }; rep?.irA(100); _ = await seVeVideo(20); mira("un salto pedido antes de que empiece no se pierde", await hasta(12) { (101.5...130).contains(rep?.e.pos ?? 0) }, rep?.e.pos); await cerrar()
        _ = await hasta(32) { Turno.mia.recientes < 6 }                                // (siete películas en 25 segundos: el freno haría esperar a esta)
        _ = await js("reproducir(__clave('Peli que se corta'))"); mira("una que el servidor corta cada poco", await seVeVideo(20)); await espera(9); mira("se sigue viendo sin enterarse", (rep?.e.pos ?? 0) > 6 && rep?.e.cortes == 0, [rep?.e.pos ?? 0, Double(rep?.e.cortes ?? -1)]); await cerrar()
        await pelisDificiles()

        // --- Capítulos
        _ = await js("window.__s = Catalogo.items.find(i => i.eps); ir('#/ficha/' + encodeURIComponent(__s.c))"); await foto("40-serie")
        _ = await js("reproducir(__s.eps[0].c)"); mira("un capítulo se ve", await seVeVideo())
        controles("mostrar"); await foto("41-capitulo"); let antes = rep; rep?.siguiente()
        mira("el siguiente, en la misma pantalla", await hasta(12) { rep === antes && rep?.e.clave.contains("|2") == true && rep?.e.visto != nil }, rep?.e.clave)
        _ = await hasta(10) { (rep?.e.dur ?? 0) > 0 && (rep?.e.pos ?? 0) > 0.5 }
        rep?.irA((rep?.e.dur ?? 0) - 4); mira("al acabar pone el que viene solo", await hasta(25) { rep?.e.clave.contains("|3") == true }, [rep?.e.clave ?? "", rep?.e.pos ?? 0, rep?.e.dur ?? 0] as [Any]); await cerrar()

        // --- Descargar y verla sin conexión
        _ = await js("const i = Catalogo.items.find(i => i.n === 'Peli buena'); accionBajada({ clave: i.c, titulo: i.n, sub: '', url: i.u, ext: 'mkv', imagen: '' }, null)")
        await ir("#/s/Guardado", 1); await foto("50-descargando")
        mira("se descarga", await hasta(60) { await bien("bajadas()[__clave('Peli buena')]?.estado === 'lista'") }, await js("return Nativo.descargas()")); await espera(2.5); await foto("51-guardado")
        _ = await js("reproducir(__clave('Peli buena'), 0)"); let v = await seVeVideo(); mira("y se ve desde el iPhone", v && rep?.e.archivo == true, rep?.e.urls); await cerrar()
        _ = await js("Nativo.borrarDescarga(__clave('Peli buena'))"); mira("se borra", await bien("Nativo.descargas() === '[]'"), await js("return Nativo.descargas()"))

        // --- Dos toques seguidos no amplían la pantalla
        mira("la pantalla no se amplía", web.scrollView.maximumZoomScale <= 1.001 && abs(web.scrollView.zoomScale - 1) < 0.001, [web.scrollView.minimumZoomScale, web.scrollView.maximumZoomScale, web.scrollView.zoomScale])
        // --- Encontrar la tele y el ordenador llamando a la puerta, sin que se anuncien
        _ = await js("window.__teles = null; const v = window.alEncontrarTeles; window.alEncontrarTeles = l => { window.__teles = l; v(l); }; Nativo.buscarTeles()")
        _ = await hasta(12) { await bien("window.__teles !== null") }
        mira("encuentra la tele que no se anuncia", await bien("Teles.app.some(t => t.nombre === 'Tele salón' && t.puerto === 8738)"), await js("return JSON.stringify([window.__teles, Teles.app, Teles.sinPermiso])"))
        // Conectarse con ella: sale un número allí y se escribe aquí. Es el código del ordenador (pruebas/casa_de_prueba.js), así que de paso se prueba que se entienden
        mira("las cuentas del cifrado dan lo mismo que en el ordenador", cuentas() == "", cuentas())
        _ = await js("Nativo.ponerNombre('iPhone de Iván'); localStorage.setItem('con-nombre', '1'); window.__tele = Teles.app.find(t => t.nombre === 'Tele salón')")
        mira("sin conectar no contesta", await bien("(await Teles.pedir(Teles.base(__tele), '/viendo').catch(e => e.message)) === 'HTTP 401'"))
        for vez in 1...2 {
            if vez == 1 { _ = await js("window.__con = null; Conectar.con(__tele).then(x => { window.__con = x; })") }
            _ = await hasta(10) { await bien("!!document.querySelector('.cn-numero:not(:disabled)') && Conectar.fallo !== true") }
            let n = (await deCasa("_num"))["numero"] as? String ?? "?"
            if vez == 1 { await foto("44-conectar") }
            _ = await js("const c = document.querySelector('.cn-numero'); c.value = '\(vez == 1 ? (n == "000000" ? "111111" : "000000") : n)'; c.dispatchEvent(new Event('input'))"); await espera(1.5)
            if vez == 1 { mira("con otro número no, y sale uno nuevo", await hasta(10) { let m = (await deCasa("_num"))["numero"] as? String; return m != nil && m != n }) }
        }
        mira("con el suyo, conectados", await hasta(10) { await bien("window.__con === true && Teles.conectada(__tele)") }, await js("return JSON.stringify([window.__con, Teles.enlazados(), document.querySelector('.dialogo')?.innerText])"))
        // Lo que se ve se le dice a esa tele, y que se ha cerrado, también: es lo que hace que en los demás no salga «en uso»
        _ = await js("reproducir(__clave('Antena 3'))"); _ = await seVeVideo(); await espera(1); let casa1 = await enCasa(); await cerrar(); let casa2 = await enCasa()
        mira("en casa se sabe qué se ve y que se ha cerrado", casa1.contains("Antena 3") && casa2 == "", [casa1, casa2])
        // Quién dice ser este iPhone, y que lo sigue diciendo mientras se ve algo (con el vídeo delante, la web no puede)
        _ = await js("reproducir(__clave('Antena 3'))"); _ = await seVeVideo(); Casa.latido(); await espera(1.5)
        let q1 = await deCasa(), pedido = q1["pedido"] as? [[String: Any]] ?? [], claro = Json.texto(q1["claro"] ?? "")
        mira("y repite que la cuenta sigue en uso, con su nombre", pedido.last { $0["metodo"] as? String == "POST" }.map { Json.texto($0) }.map { $0.contains("latido") && $0.contains("Antena 3") && $0.contains("iPhone de Iván") } ?? false, pedido.suffix(2))
        mira("nada de eso va a la vista", !claro.contains("Antena 3") && !claro.contains("viendo") && claro.contains("enlazar"), claro.prefix(300))
        // --- En pequeño: el vídeo sigue, sin tocar la conexión, y se puede usar la app
        rep?.minimizar(); mira("el vídeo se queda en pequeño", await hasta(6) { rep?.marco != nil }); await ir("#/s/Películas", 1.5); await foto("45-en-pequeno")
        mira("y la imagen cabe entera", rep.map { let (b, l) = $0.medidas; return b.width < 260 && !l.isEmpty && l.allSatisfy { abs($0.width - b.width) < 1 && abs($0.height - b.height) < 1 } } ?? false, rep.map { "\($0.medidas)" } ?? "?")
        let p0 = rep?.e.pos ?? 0, k0 = await conexiones(); await espera(4); let k1 = await conexiones()
        mira("sin cortarse ni volver a pedirlo", (rep?.e.pos ?? 0) > p0 + 2 && rep?.e.cortes == 0 && k0["pedidas"] as? Int == k1["pedidas"] as? Int, [p0, rep?.e.pos ?? -1, k0["pedidas"] ?? "?", k1["pedidas"] ?? "?"] as [Any])
        _ = await js("reproducir(__clave('Peli buena'), 0)"); mira("al abrir otra cosa, se ve a pantalla completa", await hasta(12) { rep?.marco == nil && rep?.presentingViewController != nil && rep?.e.titulo.contains("Peli buena") == true }); mira("y la película se ve", await seVeVideo())
        rep?.desfasar(0.3); await espera(0.5); mira("el sonido movido a mano se guarda para esa película", await bien("leerJSON('desfases', {})[__clave('Peli buena')] === 0.3"), await js("return localStorage.getItem('desfases')")); rep?.desfasar(0)
        rep?.minimizar(); _ = await hasta(6) { rep?.marco != nil }; await espera(1); let p1 = rep?.e.pos ?? 0; rep?.ampliar()
        mira("un toque la devuelve a su tamaño", await hasta(6) { rep?.marco == nil && rep?.presentingViewController != nil }); await espera(2.5); mira("sin haber parado", (rep?.e.pos ?? 0) > p1 + 1.2 && rep?.e.visto != nil, [p1, rep?.e.pos ?? -1]); await foto("46-otra-vez-grande")
        rep?.minimizar(); _ = await hasta(6) { rep?.marco != nil }; rep?.salir(); mira("se cierra desde el recuadro", await hasta(6) { rep == nil }); await espera(1.5)
        mira("y la conexión queda libre", (await conexiones())["vivas"] as? Int == 0 && !PantallaWeb.shared.view.subviews.contains { $0 is Marco })
        mira("busca por toda la red de casa", Registro.texto.contains("Aparatos de casa:"), Registro.texto.components(separatedBy: "\n").filter { $0.contains("Aparatos") })
        // --- Volver con el gesto
        await ir("#/inicio"); await ir("#/ajustes"); PantallaWeb.shared.volver(); await espera(1); mira("volver desde el borde", await bien("location.hash === '#/inicio'"), await js("return location.hash"))
        await espera(1.5)
        // (que a VLC le cueste no importa si la conexión ya está suelta: solo se apunta)
        mira("ninguna conexión tarda en cerrarse", Registro.texto.components(separatedBy: "\n").allSatisfy { !($0.contains("Tarda en cerrarse") && $0.contains("conexión")) }, Registro.texto.components(separatedBy: "\n").filter { $0.contains("Tarda en") })
        let c = await conexiones(); mira("nunca dos conexiones a la vez", c["maximo"] as? Int == 1, "máximo \(c["maximo"] ?? "?"): \((c["dobles"] as? [String] ?? []).joined(separator: "; "))")
        let err = await js("return __errores.filter(x => !/Load failed|network|no responde/i.test(x)).join(' | ')") as? String ?? "?"; mira("sin errores de JavaScript", err.isEmpty, err)
        await alDia()
    }
    /// Películas que VLC no lee seguidas o que están a medias, con un proveedor quisquilloso. (Solo esto: TVSP_SOLO=pelis iphone/pruebas/humo.sh …)
    private static func pelisDificiles() async {
        // Una .avi: VLC va y viene por el archivo, y este proveedor tarda dos segundos en soltar cada conexión
        _ = await js("reproducir(__clave('Peli que va a saltos'))"); mira("una en la que VLC va y viene se abre", await seVeVideo(30), Registro.texto.suffix(500))
        var peor = 0.0, sitio = rep?.e.pos ?? 0, cambio = Date(); let empieza = Date()
        while Date().timeIntervalSince(empieza) < 35 {
            await espera(0.2)
            let p = rep?.e.pos ?? 0, para = Date().timeIntervalSince(cambio)
            if p != sitio { if para > 1.5 { print("PRUEBA · parada de \(para) s en el segundo \(sitio), a los \(Date().timeIntervalSince(empieza)) s") }; sitio = p; cambio = Date() } else if para > 1 { print("PRUEBA · \(rep?.comoVa ?? "")") }
            peor = max(peor, para)
        }
        let dadas = (await conexiones())["dadas"] as? [String: Int] ?? [:]
        mira("y no se para ni una vez", peor < 2 && sitio > 30 && rep?.e.cortes == 0, [peor, sitio, Double(rep?.e.cortes ?? -1), Registro.texto.suffix(700)] as [Any]); mira("con cuatro conexiones como mucho", (dadas["2005"] ?? 99) <= 4, dadas)
        rep?.irA(75); mira("y se puede saltar", await hasta(20) { (76...90).contains(rep?.e.pos ?? 0) }, [rep?.e.pos ?? -1, Registro.texto.suffix(500)] as [Any]); await cerrar()
        // Un archivo a medio subir: se dice, en vez de cerrarse sin más
        _ = await js("reproducir(__clave('Peli incompleta'))"); _ = await seVeVideo(20); rep?.irA(112)
        mira("un archivo incompleto: lo dice", await hasta(60) { await bien("/incompleto/.test(document.querySelector('.dialogo')?.innerText || '')") }, [await js("return document.querySelector('.dialogo')?.innerText") ?? "", Registro.texto.suffix(700)] as [Any]); _ = await js("cerrarDialogo()"); await espera(1)
        await unoEstricto()
    }
    /// Con un proveedor de una sola conexión que tarda un segundo en soltarla (pruebas/proveedor.py): que no se abran de más, que nunca haya dos a la
    /// vez, que al salir no quede ninguna y que lo que se ve avance sin pararse, también las películas que VLC lee a saltos.
    private static func unoEstricto() async {
        let B = "http://127.0.0.1:9567", peli = { (n: Int, x: String) in "\(B)/movie/ivan/secreta/\(n).\(x)" }, canal = { (n: Int, x: String) in "\(B)/live/ivan/secreta/\(n).\(x)" }
        func pide(_ r: String) async -> [String: Any] { guard let (d, _) = try? await Red.sesion.data(from: URL(string: B + r)!) else { return [:] }; return (try? JSONSerialization.jsonObject(with: d) as? [String: Any]) ?? [:] }
        func caso(_ nombre: String, _ urls: [String], _ abiertas: Int, _ negadas: Int, s: Double = 12, tarda: Double = 12, fallo: String? = nil, pierde: Double = 2.5, suelta: Double = 1, directo: Bool = false, gi: Int = -1, inicio: Double = 0, _ mientras: (() async -> Bool)? = nil) async {
            _ = await pide("/cero?suelta=\(suelta)")
            let t0 = Date(); Reproductor.abrir(["clave": "x", "titulo": nombre, "directo": directo, "urls": urls, "gi": gi, "inicio": inicio, "canales": [] as [Any], "ajustes": [:] as [String: Any]])
            let r = rep; var ok = false, dice = ""
            if let fallo { _ = await hasta(s) { rep == nil }; let t = r?.e.sinManera?["texto"] as? String ?? ""; ok = t.contains(fallo); dice = t }
            else {
                let v = await hasta(tarda) { r?.e.visto != nil }, en = Date().timeIntervalSince(t0), p0 = r?.e.pos ?? 0, a = Date(); await espera(s)
                let va = (r?.e.pos ?? 0) - p0, deberia = Date().timeIntervalSince(a), sigue = await mientras?() ?? true
                ok = v && sigue && (directo || va > deberia - pierde); dice = String(format: "se ve en %.1f s", en) + (directo ? "" : String(format: ", avanza %.0f de %.0f", va, deberia)) + (sigue ? "" : ", lo de en medio mal")
            }
            rep?.salir(); await espera(0.5); let i = await pide("/informe"); _ = await hasta(5) { rep == nil }; await espera(0.8)
            let n = { (k: String) in i[k] as? Int ?? 99 }
            mira("conexiones, \(nombre): \(dice); abiertas \(n("abiertas")), negadas \(n("negadas")), a la vez \(n("max")), vivas \(n("vivas"))", ok && n("max") <= 1 && n("vivas") == 0 && n("abiertas") <= abiertas && n("negadas") <= negadas,
                 ((i["sucesos"] as? [String] ?? []).suffix(30) + Registro.texto.components(separatedBy: "\n").suffix(14)).joined(separator: " | "))
        }
        let saltar = { (a: Double) in { () async -> Bool in rep?.irA(a); return await hasta(12) { let p = rep?.e.pos ?? 0; return p > a + 1.5 && p < a + 20 } } }
        await caso("película", [peli(2001, "mp4")], 4, 8, saltar(150)); await caso("con el índice al final", [peli(2002, "mp4")], 5, 7); await caso(".mkv", [peli(2003, "mkv")], 6, 9, saltar(170))
        await caso(".avi", [peli(2004, "avi")], 6, 9, tarda: 16); await caso("con el sonido aparte", [peli(2005, "mp4")], 10, 13, s: 25, tarda: 20, pierde: 6)          // (aquí hasta los primeros segundos hacen falta tres sitios del archivo)
        await caso("que redirige", [peli(2011, "mkv")], 4, 7); await caso("que corta cada 2 MB", [peli(2006, "mkv")], 40, 5, suelta: 0)
        await caso("que ya no está", [peli(2008, "mp4")], 0, 0, s: 8, fallo: "ya no tiene"); await caso("rechazada", [peli(2009, "mp4")], 0, 6, s: 14, fallo: "no deja verlo"); await caso("que falla", [peli(2010, "mp4")], 0, 0, s: 12, fallo: "está fallando")
        await caso("canal", [canal(1001, "ts")], 1, 0, s: 5, tarda: 5, directo: true); await caso("canal que corta cada 5 s", [canal(1003, "ts")], 6, 6, s: 18, suelta: 0.2, directo: true)
        await caso("canal que se queda mudo", [canal(1011, "ts")], 2, 0, s: 30, suelta: 0.2, directo: true, { rep?.e.visto != nil }); await caso("canal que redirige", [canal(1007, "ts")], 1, 0, s: 4, tarda: 5, directo: true)
        await caso("HLS sin decirlo", [canal(1008, "ts")], 0, 0, s: 4, directo: true); await caso("no contesta, y por otra dirección sí", [canal(1005, "ts"), canal(1001, "ts")], 1, 0, s: 4, directo: true)
        await caso("no lo da, con emisión gratuita", [canal(1004, "ts"), canal(1004, "m3u8"), B + "/libre/cadena.m3u8"], 0, 4, s: 4, tarda: 6, directo: true, gi: 2)
        // El iPhone se queda sin sitio: se sigue con la memoria, sin cortes y sin pedirle nada más al servidor
        _ = await hasta(32) { Turno.mia.recientes < 6 }
        Conducto.sinDisco = true
        await caso("sin sitio en el iPhone", [peli(2001, "mp4")], 4, 8, saltar(150)); await caso("canal sin sitio en el iPhone", [canal(1001, "ts")], 1, 0, s: 8, tarda: 6, directo: true)
        Conducto.sinDisco = false; Task { await espera(5); Conducto.sinDisco = true }
        await caso("y se llena a mitad", [peli(2001, "mp4")], 4, 8); Conducto.sinDisco = false
        // Otro aparato de casa acaba de cerrar, y el proveedor aún cuenta la suya cuatro segundos
        _ = await pide("/cero?suelta=4"); do { let x = Red.sesion.dataTask(with: URL(string: canal(1001, "ts"))!) { _, _, _ in }; x.resume(); await espera(0.5); x.cancel(); await espera(0.3) }
        Reproductor.abrir(["clave": "x", "titulo": "Otro", "directo": true, "urls": [canal(1002, "ts")], "gi": -1, "canales": [] as [Any], "ajustes": [:] as [String: Any], "soltado": Date().timeIntervalSince1970 * 1000])
        let v = await seVeVideo(14), i = await pide("/informe"); mira("otro aparato acaba de cerrar: se espera y entra, con \(i["negadas"] ?? "?") negadas", v && i["negadas"] as? Int ?? 99 <= 6, (i["sucesos"] as? [String] ?? []).joined(separator: " | ")); await cerrar()
        mira("y no queda ninguna", (await pide("/informe"))["vivas"] as? Int == 0)
    }
    private static func conexiones() async -> [String: Any] {
        guard let (d, _) = try? await Red.sesion.data(from: URL(string: base + "/conexiones")!) else { return [:] }
        return (try? JSONSerialization.jsonObject(with: d) as? [String: Any]) ?? [:]
    }
    /// Ponerse al día sin volver a instalar la app; y si la nueva no arranca, volver a la de siempre.
    private static func alDia() async {
        func pide(_ v: String, _ sha: String? = nil) async {
            let f = "TVSP-\(v)-interfaz-3.28.bin", h = (try? await Red.sesion.data(from: URL(string: base + "/interfaz/\(f).sha")!)).map { String(decoding: $0.0, as: UTF8.self) } ?? ""
            _ = await js("window.__pasos = []; Eventos.escuchar('actualizando', p => __pasos.push(p)); progresoActualizar({ version: '\(v)', url: '\(base)/interfaz/\(f)', sha256: '\(sha ?? h)', tam: 1 })")
        }
        await pide("9.8", String(repeating: "0", count: 64)); mira("una interfaz con otra huella no se pone", await hasta(15) { await bien("__pasos.some(p => p.estado === 'error' && /dañado/.test(p.valor))") }, await js("return JSON.stringify(__pasos)"))
        await pide("9.8"); mira("la buena se pone y la app vuelve a empezar con ella", await hasta(40) { await bien("document.querySelector('meta[name=prueba]') && Nativo.version() === '9.8' && Catalogo.items.length > 40") }, [await js("return [Nativo.version(), typeof Catalogo, document.body?.innerText.slice(0, 200)].join()") ?? "", Registro.texto.suffix(400)] as [Any])
        await espera(2); mira("y dice que ha arrancado", UserDefaults.standard.integer(forKey: "interfaz-intentos") == 0 && Interfaz.propia != "9.8"); await foto("60-al-dia")
        await pide("9.9"); mira("una que no arranca: a los pocos segundos, la de la app", await hasta(60) { await bien("typeof Catalogo !== 'undefined' && Nativo.version() === Nativo.versionInstalada() && Catalogo.items.length > 40") }, [Interfaz.version, Registro.texto.suffix(400)] as [Any])
    }
    private static func deCasa(_ que: String = "_visto") async -> [String: Any] {
        guard let (d, _) = try? await Red.sesion.data(from: URL(string: "http://127.0.0.1:8738/\(que)")!) else { return [:] }
        return (try? JSONSerialization.jsonObject(with: d) as? [String: Any]) ?? [:]
    }
    /// Lo último que le ha dicho el iPhone a la tele de casa que está viendo.
    private static func enCasa() async -> String {
        let l = (await deCasa())["pedido"] as? [[String: Any]] ?? []
        return l.last { $0["ruta"] as? String == "/viendo" && $0["metodo"] as? String == "POST" }.flatMap { Json.objeto($0["cuerpo"] as? String ?? "")["que"] as? String } ?? "no ha dicho nada"
    }
    /// Lo que tienen que dar las cuentas de Cifra.swift (pruebas/datos/cifra.json). Devuelve la que no cuadra, o nada.
    private static func cuentas() -> String {
        guard let u = Bundle.main.url(forResource: "cifra", withExtension: "json"), let d = try? Data(contentsOf: u), let v = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return "falta cifra.json" }
        func t(_ k: String) -> String { v[k] as? String ?? "" }
        do {
            let c = try P256.KeyAgreement.PrivateKey(derRepresentation: Cifra.bytes(t("privadaC"))), k = t("clave"), az = v["azares"] as? [String] ?? [""], sid = t("sid"), kc = Cifra.sesion(k, t("a"), t("b"), t("idC"), t("idS"), sid, "c")
            let r: [(String, String)] = [("pubC", Cifra.publica(c)), ("compartido", Cifra.hex(try Cifra.secreto(c, t("pubS")))), ("sobre", Cifra.sobre(az[0], "c", 1, "4", t("pubC"), t("pubS"))),
                ("clave", Cifra.deEnlace(Cifra.bytes(t("compartido")), az, t("idC"), t("idS"), t("pubC"), t("pubS"))), ("confirmo", Cifra.confirmo(k, "s")), ("llamo", Cifra.llamo(k, t("idC"), t("idS"), t("a"))), ("sesionC", Cifra.hex(kc)),
                ("sesionS", Cifra.hex(Cifra.sesion(k, t("a"), t("b"), t("idC"), t("idS"), sid, "s"))), ("cerrado", Cifra.hex(try Cifra.cerrar(kc, 258, sid, Cifra.bytes(t("claro"))))), ("claro", Cifra.hex(try Cifra.abrir(kc, sid, Cifra.bytes(t("cerrado"))).claro))]
            for (n, x) in r where x != t(n) { return "\(n): \(x)" }
            var malo = Cifra.bytes(t("cerrado")); malo[20] ^= 1
            if (try? Cifra.abrir(kc, sid, malo)) != nil { return "cambiado y se ha abierto" }
            return try Cifra.separar(Cifra.bytes(t("claro"))).cabecera["n"] as? String == "Móvil de Iván" ? "" : "cabecera"
        } catch { return "\(error)" }
    }
    private static func ipDeCasa() -> String? {
        var l: UnsafeMutablePointer<ifaddrs>?, res: String?
        guard getifaddrs(&l) == 0 else { return nil }
        defer { freeifaddrs(l) }
        for x in sequence(first: l, next: { $0?.pointee.ifa_next }) { guard let i = x?.pointee, let a = i.ifa_addr, a.pointee.sa_family == UInt8(AF_INET), String(cString: i.ifa_name).hasPrefix("en") else { continue }
            var h = [CChar](repeating: 0, count: Int(NI_MAXHOST)); getnameinfo(a, socklen_t(a.pointee.sa_len), &h, socklen_t(h.count), nil, 0, NI_NUMERICHOST); res = res ?? String(cString: h) }
        return res
    }
    private static func controles(_ q: String) { rep?.paraProbar(q) }
}
extension Reproductor {
    func paraProbar(_ q: String) { (view.subviews.last as? Controles)?.paraProbar(q) }
    var hojaDelPartido: HojaPartido? { (view.subviews.last as? Controles)?.hojaDelPartido }
}
#endif
