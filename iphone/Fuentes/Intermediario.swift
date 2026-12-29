/* =============================================================================
   Intermediario.swift — Las pelis y los capítulos llegan a VLC pasando por aquí, con UNA sola conexión y un colchón.
   (Los canales, por Directo.swift; lo que tienen en común, en Conducto.swift.)

   VLC no lee una película de principio a fin: busca el índice al final, vuelve, y en muchos archivos (.avi, o .mp4 con
   el sonido guardado aparte) va saltando entre el vídeo y el sonido cada pocos segundos. Si cada salto es una conexión
   nueva, con las cuentas IPTV (una sola a la vez, y el servidor tarda un momento en soltar la de antes) la película se
   para a cada rato, el sonido se descuadra y acaba cerrándose.

   Por eso aquí:
     · se guarda por adelantado lo que viene, en un archivo temporal que rueda: varios minutos;
     · VLC lee de ahí. Un salto a algo ya guardado no toca la conexión;
     · si va y viene entre dos sitios, se adelantan los dos;
     · si el servidor corta o dice que no, se vuelve a pedir desde el mismo byte mientras se ve lo guardado;
     · si el iPhone no tiene sitio (o se llena a mitad), sigue con un poco de memoria. No es un corte: al servidor no se le pide nada otra vez.
   Lo mismo, con las mismas cuentas, que Peli en conducto.js (ordenador) y Colchon.java (Android).
   ============================================================================= */
import Foundation
import Network

final class Intermediario: Conducto {
    private static let MB = 1_000_000
    /// Lo guardado va en bloques, cada uno lleno desde su principio.
    private static let BLOQUE = 262_144
    /// Si lo que VLC quiere está a menos de esto de lo que se está bajando, se espera; más lejos, se pide allí.
    private static let CERCA = 3 * MB

    private let camino = NWPathMonitor()
    private var conDatos = false                                                    // con los datos del móvil se guarda menos por adelantado

    // Lo guardado: en qué hueco está cada bloque y cuántos bytes tiene. Los huecos del archivo son 0, 1, 2…; los de la memoria, -1, -2, -3…
    private var archivo: Int32 = -1, bloques: [Int: (hueco: Int, n: Int)] = [:], huecos = 0, caben = 0
    private var memoria: [UnsafeMutableRawPointer] = [], lleno = false
    private static let EN_MEMORIA = 32 * MB / BLOQUE
    /// Colchón bueno, colchón escaso, cuánto se adelanta como mucho y cuánto se conserva por detrás (bytes).
    private var bueno = 0, poco = 0, adelanto = 0, detras = 0

    // La película, según el servidor
    private var total: Int?, tipo = "", rangos = false, sabido = false
    // Lo que se está bajando: por qué byte va, cuánto ha llegado con esta conexión, y a dónde se quiere ir
    private var va = 0, recibidos = 0, mirado = 0, destino: Lector?, cambiando = false, luego: DispatchWorkItem?

    /// Una petición de VLC. Las que ha cerrado hace poco se recuerdan: puede que vuelva por ahí.
    private final class Lector {
        let c: NWConnection, ini: Int, hasta: Int?, conRango: Bool, soloCabecera: Bool
        var pos: Int, t = Date(), vueltas = 0, trozos = 0, conCabecera = false, mandando = false, muerto = false
        init(_ c: NWConnection, _ a: Int, _ b: Int?, _ r: Bool, _ s: Bool) { self.c = c; ini = a; pos = a; hasta = b; conRango = r; soloCabecera = s }
    }
    private var vivos: [Lector] = [], antes: [Lector] = [], ultimo: Lector?

    init(_ u: URL, _ t: Turno) {
        super.init(u, t, nombre: "pelicula")
        camino.pathUpdateHandler = { [weak self] p in self?.conDatos = p.isExpensive || p.isConstrained }
        camino.start(queue: cola)
    }
    /// La dirección para VLC (cuando ya se está escuchando).
    var direccion: URL? { URL(string: "http://127.0.0.1:\(puerto)/video.\(real.pathExtension.isEmpty ? "mkv" : real.pathExtension)") }
    /// ¿Ha llegado VLC a leer hasta el último byte? (si no se sabe lo que dura, así se distingue el final de un corte)
    func hastaElFinal(_ ok: @escaping (Bool) -> Void) { cola.async { let b = self.ultimo.map { u in self.total.map { u.pos >= $0 } ?? false } ?? false; DispatchQueue.main.async { ok(b) } } }

    // MARK: Lo guardado

    /// Un archivo temporal sin nombre: al cerrarlo (o si la app se cierra sola) el sitio queda libre.
    override func preparar() -> Bool {
        let libre = (try? Carpetas.videos.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage) ?? 2_000_000_000
        let f = FileManager.default.temporaryDirectory.appendingPathComponent("pelicula-\(UUID().uuidString)").path
        let cabe = min(480 * Self.MB, Int(libre / 4))
        if cabe >= Self.EN_MEMORIA * Self.BLOQUE { archivo = open(f, O_RDWR | O_CREAT | O_EXCL, 0o600) }
        if archivo >= 0 { unlink(f); caben = cabe / Self.BLOQUE; medidas(cabe); return true }
        Registro.apuntar("Queda muy poco sitio en el iPhone: la película se guarda en la memoria")
        lleno = true; medidas(Self.EN_MEMORIA * Self.BLOQUE)
        return true
    }
    private func medidas(_ cabe: Int) { bueno = min(24 * Self.MB, cabe / 8); poco = bueno / 4; adelanto = cabe * 2 / 5; detras = cabe / 12 }
    /// El primer byte que falta, contando desde «pos».
    private func falta(_ pos: Int) -> Int {
        var b = pos / Self.BLOQUE
        while let x = bloques[b], x.n == Self.BLOQUE { b += 1 }
        return max(pos, b * Self.BLOQUE + (bloques[b]?.n ?? 0))
    }
    private func leer(_ pos: Int, _ hasta: Int, _ cuanto: Int) -> Data? {
        guard let x = bloques[pos / Self.BLOQUE] else { return nil }
        let o = pos % Self.BLOQUE, n = min(x.n - o, hasta - pos, cuanto)
        guard n > 0 else { return nil }
        if x.hueco < 0 { return Data(bytes: memoria[-x.hueco - 1] + o, count: n) }
        var d = Data(count: n)
        let leidos = d.withUnsafeMutableBytes { pread(archivo, $0.baseAddress, n, off_t(x.hueco * Self.BLOQUE + o)) }
        return leidos == n ? d : nil
    }
    /// Guarda lo que llega (desde el byte «va»).
    private func guardar(_ d: Data) {
        d.withUnsafeBytes { (p: UnsafeRawBufferPointer) in
            var i = 0
            while i < p.count {
                let b = va / Self.BLOQUE, o = va % Self.BLOQUE, k = min(Self.BLOQUE - o, p.count - i)
                if bloques[b] == nil { bloques[b] = (hueco(b), 0) }
                let x = bloques[b]!
                if o <= x.n && o + k > x.n {                                        // (lo que ya se tenía no se vuelve a escribir)
                    let sobra = x.n - o, n = k - sobra
                    if x.hueco >= 0, !escribe(p.baseAddress! + i + sobra, n, x.hueco * Self.BLOQUE + x.n) { sinSitio(b) }
                    let h = bloques[b]!.hueco
                    if h < 0 { memcpy(memoria[-h - 1] + x.n, p.baseAddress! + i + sobra, n) }
                    bloques[b]!.n = o + k
                }
                va += k; i += k
            }
        }
    }
    private func escribe(_ p: UnsafeRawPointer, _ n: Int, _ donde: Int) -> Bool {
        #if DEBUG
        if Conducto.sinDisco { return false }
        #endif
        return pwrite(archivo, p, n, off_t(donde)) == n
    }
    /// El iPhone se ha quedado sin sitio a mitad de este bloque: pasa a la memoria, y los que vengan van ahí o donde los más antiguos.
    private func sinSitio(_ b: Int) {
        if !lleno { Registro.apuntar("Sin sitio en el iPhone: se sigue con la memoria y se guarda menos por adelantado") }
        lleno = true; caben = huecos
        var h: Int
        repeat { h = hueco(b) } while h >= 0                                        // (el hueco del archivo se da por perdido)
        let x = bloques[b]!
        if x.n > 0 { _ = pread(archivo, memoria[-h - 1], x.n, off_t(x.hueco * Self.BLOQUE)) }
        bloques[b]!.hueco = h
        medidas((bloques.count - memoria.count + Self.EN_MEMORIA) * Self.BLOQUE)
    }
    /// Dónde poner un bloque nuevo. Si no cabe, en el sitio del más antiguo que no le haga falta a nadie.
    private func hueco(_ ahora: Int) -> Int {
        if huecos < caben { huecos += 1; return huecos - 1 }
        if lleno, memoria.count < Self.EN_MEMORIA { memoria.append(.allocate(byteCount: Self.BLOQUE, alignment: 16)); return -memoria.count }
        let utiles = (vivos + antes).map { (max(0, $0.pos - detras) / Self.BLOQUE)...(falta($0.pos) / Self.BLOQUE) }
        let sobra = bloques.keys.filter { b in abs(b - ahora) > 2 && !utiles.contains { $0.contains(b) } }.min() ?? bloques.keys.filter { abs($0 - ahora) > 2 }.min() ?? bloques.keys.filter { $0 != ahora }.min()!
        return bloques.removeValue(forKey: sobra)!.hueco
    }

    // MARK: Lo que manda el servidor

    override var principio: Int? { 0 }
    override func alPedir(_ desde: Int?) { va = desde ?? 0; recibidos = 0; mirado = 0 }
    override func responde(_ h: HTTPURLResponse, _ desde: Int?) -> Bool {
        let codigo = h.statusCode
        if codigo != 206, desde ?? 0 > 0 { if sabido && rangos { return false }; va = 0 }          // (antes dejaba empezar a medias: otra vez)
        if !sabido {
            sabido = true; rangos = codigo == 206; tipo = h.value(forHTTPHeaderField: "Content-Type") ?? ""
            total = h.value(forHTTPHeaderField: "Content-Range")?.split(separator: "/").last.flatMap { Int($0) } ?? (codigo == 200 ? Int(h.value(forHTTPHeaderField: "Content-Length") ?? "") : nil)
        }
        cola.async { self.vivos.forEach(self.mandar) }
        return true
    }
    override func llega(_ d: Data) {
        if !visto, recibidos == 0 {                                                 // ¿un aviso en vez de una película?
            let t = String(decoding: d.prefix(200), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            if t.hasPrefix("#extm3u"), let e = enlace { return eraLista(e) }
            if t.hasPrefix("<!doctype") || t.hasPrefix("<html") || t.hasPrefix("{\"") { return noEsVideo() }
        }
        buena(); recibidos += d.count
        guardar(d)
        vivos.forEach(mandar)
        if rangos, recibidos - mirado > Self.MB {
            mirado = recibidos
            if falta(va) - va > Self.CERCA { return irse() }                        // se ha llegado a algo que ya se tenía: a por lo que falte
            decidir()
        }
    }
    override func acabado() -> Bool {
        if total == nil { total = va; vivos.forEach(mandar); return true }          // no había dicho cuánto era: hasta aquí
        if va < total! { return false }
        cola.async { self.decidir() }
        return true
    }
    override func haCundido(_ desde: Date?) -> Bool { recibidos > Self.MB }         // (algunos cortan cada pocos megas: mientras avance, no es un fallo)
    override func hacePedir() -> Bool {
        if let total, va >= total { cola.async { self.decidir() }; return false }
        if let p = principal, delante(p) > adelanto / 2 { return false }            // hay de sobra: ya se pedirá cuando haga falta
        return true
    }
    override func desdeDonde() -> Int? { principal.map(inicio) ?? va }
    override func soltar() {
        camino.cancel(); luego?.cancel()
        for l in vivos { l.muerto = true; l.c.cancel() }
        vivos = []; antes = []; destino = nil
        if archivo >= 0 { close(archivo); archivo = -1 }
        bloques = [:]; memoria.forEach { $0.deallocate() }; memoria = []
    }

    // MARK: Qué se baja ahora

    /// Cuánto tiene por delante (si llega hasta el final, no necesita más).
    private func delante(_ l: Lector) -> Int { let f = falta(l.pos); return total.map { f >= $0 } == true ? .max : f - l.pos }
    private var utiles: [Lector] { antes.removeAll { Date().timeIntervalSince($0.t) > 120 }; return (antes + vivos).filter { $0.pos < total ?? .max } }
    /// El que manda: lo último que ha pedido VLC.
    private var principal: Lector? { utiles.last }
    /// Por dónde hay que pedir para que tenga lo que le falta (los bloques se llenan desde su principio).
    private func inicio(_ l: Lector) -> Int {
        if !rangos { return 0 }
        var b = falta(l.pos) / Self.BLOQUE
        let x = bloques[b]
        if x == nil, l.trozos == 0, !l.muerto { for _ in 0..<2 where b > 0 && bloques[b - 1] == nil { b -= 1 } }          // en un salto a un sitio nuevo, un poco antes: VLC suele volver un paso atrás
        return b * Self.BLOQUE + (x?.n ?? 0)
    }

    /// Se llama cada vez que algo cambia: llega algo, VLC lee, pide o cierra, o se corta.
    private func decidir() {
        guard !cerrado, sabido, !rendido, !cambiando, !esperando else { return }
        let todos = utiles, e = enlace
        guard let p = todos.last else { return }
        let seguir = { if e?.parada == true { e?.seguir() } }, parar = { if e?.parada == false { e?.parar() } }
        let tope = conDatos ? min(adelanto, 60 * Self.MB) : adelanto
        guard rangos else {                                                         // no deja empezar a medias: del principio al final
            if e == nil { if falta(p.pos) < total ?? .max { pedir(0) } } else if va - p.pos > tope { parar() } else if va - p.pos < tope / 2 { seguir() }
            return
        }
        let tiene = delante(p), ya = Date()
        // De quién es lo que se está bajando: lo último que se ha pedido a lo que le viene bien
        let base = va / Self.BLOQUE * Self.BLOQUE, de = e == nil ? nil : todos.last { $0.pos <= va && falta($0.pos) >= base }
        if tiene == 0 && !p.muerto {
            if e != nil, va <= p.pos, p.pos - va < Self.CERCA { return seguir() }
            // ¿Está VLC esperando esto? (se le da todo lo que hay, aunque solo quiera un poco: si no se va en un momento, es que quiere más)
            if p.mandando { return }
            if p.trozos > 0, ya.timeIntervalSince(p.t) < 0.06 { return masTarde(0.065) }
            // Si el proveedor tarda en soltar, irse nada más llegar sale caro (habrá que volver): antes, un poco más de lo de aquí
            if let de, let d = desdeCuando, e?.parada == false {
                let queda = (de.vueltas > 2 ? 1.5 : min(turno.tarda, 0.8)) - ya.timeIntervalSince(d)
                if queda > 0 { return masTarde(queda + 0.005) }
            }
            return ir(p)
        }
        let falto = { todos.first { l in l !== p && (l.vueltas > 1 || ya.timeIntervalSince(l.t) < 5) && self.delante(l) < self.poco } }          // otro sitio por donde va y viene, y del que queda poco
        guard e != nil else { if let l = tiene < tope / 2 ? p : falto() { ir(l) }; return }
        guard let de else { return tiene < bueno ? ir(p) : parar() }
        let lleva = va - de.pos
        if de !== p {                                                               // adelantando el otro sitio: hasta que tenga bastante, o al principal le falte
            if lleva < (tiene >= poco ? bueno : poco) { return seguir() }
            return tiene < tope / 2 ? ir(p) : parar()
        }
        if lleva >= bueno, let l = falto() { return ir(l) }
        if lleva > tope { return parar() }
        if lleva < tope / 2 { seguir() }
    }
    private func masTarde(_ t: TimeInterval) { luego?.cancel(); let w = DispatchWorkItem { [weak self] in self?.decidir() }; luego = w; cola.asyncAfter(deadline: .now() + t, execute: w) }
    private func ir(_ l: Lector) {
        destino = l
        if let e = enlace, va == inicio(l) { e.seguir(); return }
        irse()
    }
    /// Se cierra la conexión y, en un momento, se pide lo que más falta haga entonces.
    private func irse() {
        dejar()
        if cambiando { return }
        cambiando = true
        cola.asyncAfter(deadline: .now() + 0.02) {
            self.cambiando = false
            guard !self.cerrado, self.enlace == nil else { return }
            let p = self.principal, l = p.map { !$0.muerto && self.delante($0) == 0 } == true ? p : self.destino ?? p
            self.destino = nil
            if let l, self.inicio(l) < self.total ?? .max { self.pedir(self.inicio(l)) } else { self.decidir() }
        }
    }

    #if DEBUG
    var comoVa: String { cola.sync { "va \(va) de \(total ?? -1) parada \(enlace?.parada == true) cambiando \(cambiando) enlace \(enlace != nil) esperando \(esperando) tarda \(turno.tarda) bloques \(bloques.count) · " + (antes + vivos).map { "[\($0.ini) \($0.pos) falta \(falta($0.pos)) mandando \($0.mandando) muerto \($0.muerto) vueltas \($0.vueltas)]" }.joined(separator: " ") } }
    #endif

    // MARK: VLC pide

    override func atender(_ c: NWConnection, _ cabecera: String) {
        let l = cabecera.components(separatedBy: "\r\n"), rango = l.first { $0.lowercased().hasPrefix("range:") }
        var a = 0, b: Int?
        if let r = rango?.split(separator: "=").last?.split(separator: "-", omittingEmptySubsequences: false) { a = Int(r[0].trimmingCharacters(in: .whitespaces)) ?? 0; b = r.count > 1 ? Int(r[1].trimmingCharacters(in: .whitespaces)) : nil }
        let t = Lector(c, a, b, rango != nil, l[0].hasPrefix("HEAD")), MB = Self.MB
        // ¿Vuelve cerca de donde ya estuvo? Entonces va y viene entre dos sitios
        for v in antes + vivos where (-4 * MB...16 * MB).contains(a - v.pos) || (-4 * MB...0).contains(a - v.ini) {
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
        guard sabido, !l.mandando, !l.muerto, !cerrado else { return }
        if !l.conCabecera { cabecera(l); if l.muerto { return } }
        let fin = min(l.hasta.map { $0 + 1 } ?? .max, total ?? .max)
        if l.pos >= fin { return acabar(l) }
        guard let d = leer(l.pos, fin, l.trozos == 0 ? 65_536 : Self.BLOQUE) else { return }          // aún no ha llegado: en cuanto llegue (el primer trozo, pequeño: a veces VLC solo quiere eso)
        l.mandando = true; l.pos += d.count; l.trozos += 1; l.t = Date()
        l.c.send(content: d, completion: .contentProcessed { [weak self] e in
            guard let self else { return }
            l.mandando = false; l.t = Date()
            if e != nil { self.morir(l) }
            self.mandar(l); self.decidir()
        })
    }
    private func acabar(_ l: Lector) {
        l.muerto = true; l.t = Date()
        vivos.removeAll { $0 === l }
        if l.pos < total ?? .max { antes = Array((antes + [l]).suffix(3)) }
        l.c.send(content: nil, isComplete: true, completion: .contentProcessed { _ in self.cola.asyncAfter(deadline: .now() + 5) { l.c.cancel() } })
    }
}
