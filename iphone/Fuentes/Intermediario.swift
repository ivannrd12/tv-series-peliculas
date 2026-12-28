/* =============================================================================
   Intermediario.swift — Las pelis y los capítulos llegan a VLC pasando por aquí, con UNA sola conexión y un colchón.
   (Los canales, por Directo.swift.)

   VLC no lee una película de principio a fin: busca el índice al final, vuelve, y en muchos archivos (.avi, o .mp4 con
   el sonido guardado aparte) va saltando entre el vídeo y el sonido cada pocos segundos. Si cada salto es una conexión
   nueva, con las cuentas IPTV (una sola a la vez, y el servidor tarda un momento en soltar la de antes) la película se
   para a cada rato, el sonido se descuadra y acaba cerrándose.

   Por eso aquí (un servidor pequeño dentro de la app, solo para ella):
     · se guarda por adelantado lo que viene, en un archivo temporal que rueda: varios minutos;
     · VLC lee de ahí. Un salto a algo ya guardado no toca la conexión;
     · si va y viene entre dos sitios, se adelantan los dos;
     · si el servidor corta o dice que no, se vuelve a pedir desde el mismo byte mientras se ve lo guardado;
     · si no hay manera, se sabe por qué (lo que contestó el servidor);
     · al cerrar, la conexión se suelta al momento, aunque VLC tarde en cerrarse.
   Es lo que en Android hacen el búfer de ExoPlayer y FuentePaciente.java, y en el ordenador, mpv.
   ============================================================================= */
import Foundation
import Network

final class Intermediario: NSObject, URLSessionDataDelegate {
    /// Lo guardado va en bloques, cada uno lleno desde su principio.
    private static let BLOQUE = 262_144
    /// Si lo que VLC quiere está a menos de esto de lo que se está bajando, se espera; más lejos, se pide allí.
    private static let CERCA = 3_000_000
    /// Cuánto se espera para volver a pedir (el primer intento fallido, el segundo…). Mientras, se ve lo guardado.
    private static let ESPERAS: [TimeInterval] = [0.3, 0.5, 0.8, 1, 1, 1.5, 2, 3, 4, 6, 8]

    private let real: URL, cola = DispatchQueue(label: "intermediario", qos: .userInitiated)
    private var oyente: NWListener?, sesion: URLSession!, cerrado = false, alSoltar: [() -> Void] = []
    private let camino = NWPathMonitor()
    private var conDatos = false                                                    // con los datos del móvil se guarda menos por adelantado

    // Lo guardado: en qué hueco del archivo está cada bloque y cuántos bytes tiene
    private var archivo: Int32 = -1, bloques: [Int: (hueco: Int, n: Int)] = [:], huecos = 0, caben = 0
    /// Colchón bueno, colchón escaso, cuánto se adelanta como mucho y cuánto se conserva por detrás (bytes).
    private var bueno = 0, poco = 0, adelanto = 0, detras = 0

    // La película, según el servidor
    private var visto = false, total: Int?, tipo = "", rangos = false
    /// Lo que contestó si no quiso darla (para FalloPeli) y hasta cuándo se repite a VLC sin volver a preguntar.
    private var fallo: [String: Any]?, negado: (codigo: Int, hasta: Date)?

    // La única conexión con el servidor: por qué byte va, para quién, y si está parada porque ya hay bastante
    private var tarea: URLSessionDataTask?, va = 0, sirve: Lector?, parada = false, cambiando = false
    private var contestada = false, recibidos = 0, mirado = 0, intentos = 0, espera = Date.distantPast, conexiones = 0, cortes = 0

    /// Una petición de VLC. Las que ha cerrado hace poco se recuerdan: puede que vuelva por ahí.
    private final class Lector {
        let c: NWConnection, ini: Int, hasta: Int?, conRango: Bool, soloCabecera: Bool
        var pos: Int, t = Date(), vueltas = 0, conCabecera = false, mandando = false, muerto = false
        init(_ c: NWConnection, _ a: Int, _ b: Int?, _ r: Bool, _ s: Bool) { self.c = c; ini = a; pos = a; hasta = b; conRango = r; soloCabecera = s }
    }
    private var vivos: [Lector] = [], antes: [Lector] = [], ultimo: Lector?

    init(_ u: URL) {
        real = u
        super.init()
        let c = URLSessionConfiguration.ephemeral
        c.httpMaximumConnectionsPerHost = 1; c.requestCachePolicy = .reloadIgnoringLocalCacheData; c.httpShouldSetCookies = false; c.timeoutIntervalForRequest = 12; c.timeoutIntervalForResource = 12 * 3600
        let q = OperationQueue(); q.underlyingQueue = cola; q.maxConcurrentOperationCount = 1
        sesion = URLSession(configuration: c, delegate: self, delegateQueue: q)
    }

    /// Se pone a escuchar y da la dirección para VLC (nil si iOS no deja o no hay sitio: entonces, la de verdad).
    func empezar(_ ok: @escaping (URL?) -> Void) {
        let p = NWParameters.tcp
        p.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)         // solo desde el propio iPhone
        guard hacerSitio(), let o = try? NWListener(using: p) else { return ok(nil) }
        oyente = o
        var dicho = false
        let decir = { (u: URL?) in DispatchQueue.main.async { if !dicho { dicho = true; ok(u) } } }
        let ext = real.pathExtension.isEmpty ? "mkv" : real.pathExtension
        o.stateUpdateHandler = { s in
            switch s {
            case .ready: decir(o.port.flatMap { URL(string: "http://127.0.0.1:\($0.rawValue)/video.\(ext)") })
            case .failed, .cancelled: decir(nil)
            default: break
            }
        }
        o.newConnectionHandler = { [weak self] c in guard let self else { return c.cancel() }; c.start(queue: self.cola); self.leerPeticion(c, Data()) }
        o.start(queue: cola)
        camino.pathUpdateHandler = { [weak self] p in self?.conDatos = p.isExpensive || p.isConstrained }
        camino.start(queue: cola)
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { decir(nil) }
    }

    /// Cierra todo. «luego»: cuando la conexión con el servidor esté cerrada de verdad.
    func cerrar(_ luego: (() -> Void)? = nil) {
        cola.async {
            if let luego { self.alSoltar.append(luego) }
            if !self.cerrado {
                self.cerrado = true
                self.oyente?.cancel(); self.camino.cancel()
                for l in self.vivos { l.muerto = true; l.c.cancel() }
                self.vivos = []; self.antes = []; self.sirve = nil
                if self.conexiones > 3 || self.cortes > 0 { Registro.apuntar("Película: \(self.conexiones) conexiones con el servidor, \(self.cortes) cortes o rechazos") }
            }
            if let x = self.tarea { self.anular(x) } else { self.soltado() }
        }
    }
    private func soltado() {
        let l = alSoltar; alSoltar = []
        sesion.invalidateAndCancel()
        if archivo >= 0 { close(archivo); archivo = -1 }
        l.forEach { DispatchQueue.main.async(execute: $0) }
    }
    /// Por qué no ha querido darlo el servidor, con la forma de MiraInicio (nil: no se sabe).
    func porque(_ ok: @escaping ([String: Any]?) -> Void) { cola.async { let f = self.fallo; DispatchQueue.main.async { ok(f) } } }
    /// ¿Ha llegado VLC a leer hasta el último byte? (si no se sabe lo que dura, así se distingue el final de un corte)
    func hastaElFinal(_ ok: @escaping (Bool) -> Void) { cola.async { let b = self.ultimo.map { u in self.total.map { u.pos >= $0 } ?? false } ?? false; DispatchQueue.main.async { ok(b) } } }

    // MARK: Lo guardado

    /// Un archivo temporal sin nombre: al cerrarlo (o si la app se cierra sola) el sitio queda libre.
    private func hacerSitio() -> Bool {
        let libre = (try? Carpetas.videos.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage) ?? 2_000_000_000
        let cabe = min(480_000_000, Int(libre / 4))
        guard cabe > 40_000_000 else { return false }
        let f = FileManager.default.temporaryDirectory.appendingPathComponent("pelicula-\(UUID().uuidString)").path
        archivo = open(f, O_RDWR | O_CREAT | O_EXCL, 0o600)
        guard archivo >= 0 else { return false }
        unlink(f)
        caben = cabe / Self.BLOQUE
        bueno = min(24_000_000, max(6_000_000, cabe / 20)); poco = bueno / 4; adelanto = cabe * 2 / 5; detras = cabe / 15
        return true
    }
    /// El primer byte que falta, contando desde «pos».
    private func falta(_ pos: Int) -> Int {
        var b = pos / Self.BLOQUE
        while let x = bloques[b], x.n == Self.BLOQUE { b += 1 }
        return max(pos, b * Self.BLOQUE + (bloques[b]?.n ?? 0))
    }
    private func leer(_ pos: Int, _ hasta: Int) -> Data? {
        guard let x = bloques[pos / Self.BLOQUE] else { return nil }
        let o = pos % Self.BLOQUE, n = min(x.n - o, hasta - pos)
        guard n > 0 else { return nil }
        var d = Data(count: n)
        let leidos = d.withUnsafeMutableBytes { pread(archivo, $0.baseAddress, n, off_t(x.hueco * Self.BLOQUE + o)) }
        return leidos == n ? d : nil
    }
    /// Guarda lo que llega (desde el byte «va»). false: no se puede escribir.
    private func guardar(_ d: Data) -> Bool {
        d.withUnsafeBytes { (p: UnsafeRawBufferPointer) -> Bool in
            var i = 0
            while i < p.count {
                let b = va / Self.BLOQUE, o = va % Self.BLOQUE, k = min(Self.BLOQUE - o, p.count - i)
                if bloques[b] == nil { bloques[b] = (hueco(), 0) }
                let x = bloques[b]!
                if o <= x.n && o + k > x.n {                                        // (lo que ya se tenía no se vuelve a escribir)
                    let sobra = x.n - o, n = k - sobra
                    guard pwrite(archivo, p.baseAddress! + i + sobra, n, off_t(x.hueco * Self.BLOQUE + x.n)) == n else { return false }
                    bloques[b]!.n = o + k
                }
                va += k; i += k
            }
            return true
        }
    }
    /// Dónde poner un bloque nuevo. Si no cabe, en el sitio del más antiguo que no le haga falta a nadie.
    private func hueco() -> Int {
        if huecos < caben { huecos += 1; return huecos - 1 }
        let utiles = (vivos + antes).map { (max(0, $0.pos - detras) / Self.BLOQUE)...(falta($0.pos) / Self.BLOQUE) }, ahora = va / Self.BLOQUE
        let sobra = bloques.keys.filter { b in abs(b - ahora) > 2 && !utiles.contains { $0.contains(b) } }.min() ?? bloques.keys.filter { $0 != ahora }.min()!
        return bloques.removeValue(forKey: sobra)!.hueco
    }

    // MARK: Qué se baja ahora

    /// Cuánto tiene por delante (si llega hasta el final, no necesita más).
    private func porDelante(_ l: Lector) -> Int { let f = falta(l.pos); return total.map { f >= $0 } == true ? .max : f - l.pos }

    /// Se llama cada vez que algo cambia: llega algo, VLC lee, pide o cierra, o se corta.
    private func decidir() {
        guard !cerrado, !cambiando else { return }
        antes.removeAll { Date().timeIntervalSince($0.t) > 120 }
        let todos = (antes + vivos).filter { $0.pos < total ?? .max }
        guard let p = todos.last, espera <= Date() else { return }                  // el que manda: lo último que ha pedido VLC
        if visto && !rangos { return sinSaltos(p) }
        let tiene = porDelante(p), tope = conDatos ? min(adelanto, 60_000_000) : adelanto
        if tiene == 0 && !p.muerto {                                                // VLC está esperando esto
            if tarea != nil, va <= p.pos, p.pos - va < Self.CERCA { sirve = p; return seguir() }
            return ir(p)
        }
        let otros = todos.dropLast().filter { $0.vueltas > 1 }                      // por donde VLC va y viene (una vuelta la da siempre, al abrir)
        guard tarea != nil else {
            if tiene < tope / 2 { return ir(p) }
            if let l = otros.first(where: { porDelante($0) < poco }) { ir(l) }
            return
        }
        if let s = sirve, s !== p, otros.contains(where: { $0 === s }) {            // adelantando el otro sitio: hasta que tenga bastante, o al principal le falte
            if va - s.pos < bueno && tiene >= poco { return seguir() }
            return tiene < tope / 2 ? ir(p) : parar()
        }
        if sirve !== p {
            guard p.pos <= va, falta(p.pos) >= va / Self.BLOQUE * Self.BLOQUE else { return tiene < bueno ? ir(p) : parar() }
            sirve = p                                                               // lo que se está bajando también le vale
        }
        let lleva = va - p.pos
        if lleva >= bueno, let l = otros.first(where: { porDelante($0) < poco }) { return ir(l) }
        if lleva > tope { return parar() }
        if !parada || lleva < tope / 2 { seguir() }
    }
    /// Un servidor que no deja empezar a medias: del principio al final, y si se corta, otra vez desde el principio (lo ya guardado no se repite).
    private func sinSaltos(_ p: Lector) {
        sirve = p
        if tarea == nil { if falta(p.pos) < total ?? .max { pedir(0) } } else if va - p.pos > adelanto { parar() } else if !parada || va - p.pos < adelanto / 2 { seguir() }
    }
    private func seguir() { if parada { parada = false; tarea?.resume() } }
    private func parar() { if !parada, let x = tarea { parada = true; x.suspend() } }
    /// Lo que se baja pasa a ser lo que le falta a «l».
    private func ir(_ l: Lector) {
        let b = falta(l.pos) / Self.BLOQUE, a = b * Self.BLOQUE + (bloques[b]?.n ?? 0)          // (los bloques se llenan desde su principio)
        sirve = l
        guard let x = tarea else { return pedir(a) }
        if va == a { return seguir() }
        cambiando = true                                                            // hasta que la de ahora no esté cerrada de verdad (didComplete) no se pide otra
        anular(x)
    }
    private func anular(_ x: URLSessionDataTask) { if parada { parada = false; x.resume() }; x.cancel() }

    private func pedir(_ desde: Int) {
        va = desde; contestada = false; recibidos = 0; mirado = 0; parada = false; conexiones += 1
        var q = URLRequest(url: real)
        q.setValue(Red.AGENTE, forHTTPHeaderField: "User-Agent")
        q.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        q.setValue("bytes=\(desde)-", forHTTPHeaderField: "Range")
        let x = sesion.dataTask(with: q)
        tarea = x; x.resume()
    }
    private func otraVez(_ porque: String) {
        let t = Self.ESPERAS[min(intentos, Self.ESPERAS.count - 1)]
        intentos += 1; cortes += 1
        if cortes <= 12 { Registro.apuntar("Película: \(porque) en el byte \(va); se pide otra vez desde ahí (\(intentos))\(sirve.map { l in let d = porDelante(l); return d == .max ? "" : ", con \(d / 1_000_000) MB guardados" } ?? "")") }
        espera = Date().addingTimeInterval(t)
        cola.asyncAfter(deadline: .now() + t + 0.01) { [weak self] in self?.decidir() }
    }

    func urlSession(_ s: URLSession, dataTask x: URLSessionDataTask, didReceive r: URLResponse, completionHandler ok: @escaping (URLSession.ResponseDisposition) -> Void) {
        guard x === tarea, !cambiando, !cerrado, let h = r as? HTTPURLResponse else { return ok(.cancel) }
        let codigo = h.statusCode, t = h.value(forHTTPHeaderField: "Content-Type") ?? ""
        if !(200..<300).contains(codigo) || t.lowercased().hasPrefix("text/html") {
            fallo = ["http": codigo, "tipo": t, "b64": Data("<html".utf8).base64EncodedString()]
            return ok(.cancel)                                                      // (se decide en didComplete)
        }
        if codigo != 206 && va > 0 {
            if visto && rangos { fallo = ["http": codigo, "tipo": t, "b64": ""]; return ok(.cancel) }          // antes sí dejaba: otra vez
            va = 0
        }
        if !visto {
            visto = true; rangos = codigo == 206; tipo = t
            total = h.value(forHTTPHeaderField: "Content-Range")?.split(separator: "/").last.flatMap { Int($0) } ?? (codigo == 200 ? Int(h.value(forHTTPHeaderField: "Content-Length") ?? "") : nil)
        }
        fallo = nil; contestada = true
        ok(.allow)
        vivos.forEach(mandar)
    }
    func urlSession(_ s: URLSession, dataTask x: URLSessionDataTask, didReceive d: Data) {
        guard x === tarea, !cambiando, !cerrado else { return }
        recibidos += d.count
        if recibidos > Self.BLOQUE { intentos = 0 }
        guard guardar(d) else {                                                     // no queda sitio en el iPhone: a partir de ahora, con lo que hay
            caben = max(8, min(caben, bloques.count) - 8)
            if let b = bloques.first(where: { $0.value.n == 0 }) { bloques[b.key] = nil }
            adelanto = min(adelanto, caben * Self.BLOQUE / 3); detras = min(detras, adelanto / 4); bueno = min(bueno, adelanto / 2); poco = bueno / 4
            cambiando = true; return anular(x)
        }
        vivos.forEach(mandar)
        if rangos, recibidos - mirado > 1_000_000 {
            mirado = recibidos
            if falta(va) - va > Self.CERCA { cambiando = true; return anular(x) }    // se ha llegado a algo que ya se tenía: a por lo que falte
            decidir()
        }
    }
    func urlSession(_ s: URLSession, task x: URLSessionTask, didCompleteWithError e: Error?) {
        guard x === tarea else { return }
        tarea = nil; parada = false
        if cerrado { return soltado() }
        if cambiando { return cola.asyncAfter(deadline: .now() + 0.08) { self.cambiando = false; self.decidir() } }          // un respiro para que el servidor lo note
        if contestada {
            if total == nil && e == nil { total = va; return vivos.forEach(mandar) }          // no había dicho cuánto era: hasta aquí
            if va >= total ?? .max { return decidir() }
            return otraVez("el servidor ha cortado")
        }
        let c = fallo?["http"] as? Int ?? 0
        if fallo == nil { fallo = ["error": e.map(MiraInicio.error) ?? "corta"] }
        if visto { return otraVez(c > 0 ? "el servidor contesta \(c)" : "el servidor no contesta") }
        // Ni se ha abierto. Puede que el servidor aún no haya soltado la conexión de antes: una vez más. Si no está (404), no hay nada que esperar
        if intentos == 0 && ![404, 410].contains(c) && !(200..<300).contains(c) { otraVez(c > 0 ? "el servidor contesta \(c)" : "el servidor no contesta"); espera = Date().addingTimeInterval(1.2); return cola.asyncAfter(deadline: .now() + 1.21) { [weak self] in self?.decidir() } }
        negado = (c > 0 ? c : 502, Date().addingTimeInterval(4)); intentos = 0
        let l = vivos; vivos = []
        l.forEach { negar($0, negado!.codigo) }
    }

    #if DEBUG
    var comoVa: String { cola.sync { "va \(va) de \(total ?? -1) parada \(parada) cambiando \(cambiando) tarea \(tarea != nil) espera \(espera.timeIntervalSinceNow) bloques \(bloques.count) · " + (antes + vivos).map { "[\($0.ini) \($0.pos) falta \(falta($0.pos)) mandando \($0.mandando) muerto \($0.muerto) vueltas \($0.vueltas)\($0 === sirve ? " sirve" : "")]" }.joined(separator: " ") } }
    #endif

    // MARK: VLC pide

    private func leerPeticion(_ c: NWConnection, _ hay: Data) {
        c.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] d, _, fin, e in
            guard let self, !self.cerrado, e == nil, let d else { return c.cancel() }
            let todo = hay + d
            guard let r = todo.range(of: Data("\r\n\r\n".utf8)) else { return fin || todo.count > 65536 ? c.cancel() : self.leerPeticion(c, todo) }
            self.atender(c, String(decoding: todo[..<r.lowerBound], as: UTF8.self))
        }
    }
    private func atender(_ c: NWConnection, _ cabecera: String) {
        let l = cabecera.components(separatedBy: "\r\n"), rango = l.first { $0.lowercased().hasPrefix("range:") }
        var a = 0, b: Int?
        if let r = rango?.split(separator: "=").last?.split(separator: "-", omittingEmptySubsequences: false) { a = Int(r[0].trimmingCharacters(in: .whitespaces)) ?? 0; b = r.count > 1 ? Int(r[1].trimmingCharacters(in: .whitespaces)) : nil }
        let t = Lector(c, a, b, rango != nil, l[0].hasPrefix("HEAD"))
        if let n = negado, n.hasta > Date() { return negar(t, n.codigo) }           // acaba de decir que no: VLC insiste varias veces seguidas
        // ¿Vuelve cerca de donde ya estuvo? Entonces va y viene entre dos sitios
        for v in antes + vivos where (-4_000_000...16_000_000).contains(a - v.pos) || (-4_000_000...0).contains(a - v.ini) {
            t.vueltas = max(t.vueltas, v.vueltas + 1)
            antes.removeAll { $0 === v }
        }
        if vivos.count > 5 { morir(vivos[0]) }
        vivos.append(t); ultimo = t
        #if DEBUG
        print("PRUEBA · VLC pide desde \(a)")
        #endif
        vigilar(t)
        mandar(t)
        decidir()
    }
    /// VLC cierra su lado.
    private func vigilar(_ l: Lector) {
        l.c.receive(minimumIncompleteLength: 1, maximumLength: 4096) { [weak self] _, _, fin, e in
            guard let self, !l.muerto else { return }
            if fin || e != nil { self.morir(l); self.decidir() } else { self.vigilar(l) }
        }
    }
    private func morir(_ l: Lector) {
        guard !l.muerto else { return }
        l.muerto = true; l.t = Date(); l.c.cancel()
        vivos.removeAll { $0 === l }
        antes = Array((antes + [l]).suffix(3))
    }
    private func negar(_ l: Lector, _ codigo: Int) {
        l.muerto = true
        let c = (400..<600).contains(codigo) ? codigo : 502
        l.c.send(content: Data("HTTP/1.1 \(c) No\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".utf8), isComplete: true, completion: .contentProcessed { _ in l.c.cancel() })
    }
    private func cabecera(_ l: Lector) {
        l.conCabecera = true
        if let total, rangos, l.pos >= total, total > 0 { l.muerto = true; vivos.removeAll { $0 === l }
            return l.c.send(content: Data("HTTP/1.1 416 No\r\nContent-Range: bytes */\(total)\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".utf8), isComplete: true, completion: .contentProcessed { _ in l.c.cancel() }) }
        if !rangos { l.pos = 0 }
        let fin = min(l.hasta.map { $0 + 1 } ?? .max, total ?? .max), parte = rangos && l.conRango && total != nil
        var c = "HTTP/1.1 \(parte ? "206 Partial Content" : "200 OK")\r\nContent-Type: \(tipo.isEmpty ? "application/octet-stream" : tipo)\r\nConnection: close\r\n"
        if rangos { c += "Accept-Ranges: bytes\r\n" }
        if parte, let total { c += "Content-Range: bytes \(l.pos)-\(fin - 1)/\(total)\r\n" }
        if total != nil { c += "Content-Length: \(fin - l.pos)\r\n" }
        l.c.send(content: Data((c + "\r\n").utf8), completion: .contentProcessed { _ in })
        if l.soloCabecera { acabar(l) }
    }
    /// Le da a VLC lo siguiente que haya guardado. Cuando se lo queda, lo de después.
    private func mandar(_ l: Lector) {
        guard visto, !l.mandando, !l.muerto, !cerrado else { return }
        if !l.conCabecera { cabecera(l); if l.muerto { return } }
        let fin = min(l.hasta.map { $0 + 1 } ?? .max, total ?? .max)
        if l.pos >= fin { return acabar(l) }
        guard let d = leer(l.pos, fin) else { return }                              // aún no ha llegado: en cuanto llegue
        l.mandando = true; l.pos += d.count; l.t = Date()
        l.c.send(content: d, completion: .contentProcessed { [weak self] e in
            guard let self else { return }
            l.mandando = false
            if e != nil { self.morir(l) }
            self.decidir(); self.mandar(l)
        })
    }
    private func acabar(_ l: Lector) {
        l.muerto = true
        vivos.removeAll { $0 === l }
        l.c.send(content: nil, isComplete: true, completion: .contentProcessed { _ in self.cola.asyncAfter(deadline: .now() + 5) { l.c.cancel() } })
    }
}
