/* =============================================================================
   Directo.swift — Un canal en directo: se descarga UNA vez a un archivo que va rodando, y de ahí lo lee VLC.

   Lo mismo que Grabador.java en Android. Con el canal en el iPhone, y no solo en la conexión, se puede:
     · pausar el tiempo que haga falta y retroceder (Ajustes → «Cuánto se puede retroceder»);
     · volver al directo al momento, sin pedir nada otra vez al proveedor;
     · grabar lo que se ve (y lo que ya se ha visto del programa) con la misma conexión;
     · soltar la conexión al instante al salir, tarde VLC lo que tarde en cerrarse.
   Si el servidor corta, se vuelve a pedir y se sigue guardando detrás: lo de antes del corte no se pierde.
   ============================================================================= */
import Foundation
import Network

final class Directo: NSObject, URLSessionDataDelegate {
    /// Cada trozo del archivo que rueda. Los viejos se borran cuando sobran.
    private static let TROZO = 6_000_000
    let real: URL
    private let cola = DispatchQueue(label: "directo", qos: .userInitiated), carpeta: URL
    private var sesion: URLSession!, tarea: URLSessionDataTask?, oyente: NWListener?, puerto: UInt16 = 0
    private var cerrado = false, contestado = false, alSoltar: [() -> Void] = []

    /// Es una lista de trozos (HLS), aunque la dirección no lo diga: tiene que pedirla el reproductor directamente.
    var esLista: (() -> Void)?
    /// El servidor ha dicho que no, o ha cortado (en el hilo principal). El que lo usa decide si se pide otra vez.
    var alCortarse: (() -> Void)?

    // Lo guardado: del byte «primero» al «total». El trozo n tiene los bytes [n·TROZO, (n+1)·TROZO)
    private var primero = 0, total = 0, archivos: [Int: FileHandle] = [:]
    /// Por dónde se puede empezar a leer: byte, cuándo llegó y si es una imagen entera.
    private var marcas: [(byte: Int, t: TimeInterval)] = []
    /// Cortes: donde empieza lo de cada conexión nueva (VLC lee hasta ahí y se vuelve a abrir detrás).
    private var cortes: [Int] = [0]
    private var ts = Ts(), bytes = 0, desde = Date()
    private var minutos = 30.0, retroceso = true

    private final class Lector { let c: NWConnection; let desde: Int; var pos: Int, mandando = false, muerto = false; init(_ c: NWConnection, _ p: Int) { self.c = c; desde = p; pos = p } }
    private var lectores: [Lector] = []
    private var copia: (h: FileHandle, hechos: Int, fallo: Bool)?

    init(_ u: URL, ajustes a: [String: Any]) {
        real = u
        minutos = Double(a["minutos"] as? Int ?? Int(a["minutos"] as? String ?? "") ?? 30); retroceso = a["retroceso"] as? Bool ?? true
        carpeta = FileManager.default.temporaryDirectory.appendingPathComponent("directo-\(UUID().uuidString)")
        super.init()
        try? FileManager.default.createDirectory(at: carpeta, withIntermediateDirectories: true)
        let c = URLSessionConfiguration.ephemeral
        c.httpMaximumConnectionsPerHost = 1; c.requestCachePolicy = .reloadIgnoringLocalCacheData; c.httpShouldSetCookies = false; c.timeoutIntervalForRequest = 12; c.timeoutIntervalForResource = 7 * 86400
        let q = OperationQueue(); q.underlyingQueue = cola; q.maxConcurrentOperationCount = 1
        sesion = URLSession(configuration: c, delegate: self, delegateQueue: q)
    }
    /// Lo que quedara de otra vez (si iOS cerró la app a medias).
    static func limpiar() {
        let t = FileManager.default.temporaryDirectory
        for f in (try? FileManager.default.contentsOfDirectory(at: t, includingPropertiesForKeys: nil)) ?? [] where f.lastPathComponent.hasPrefix("directo-") { try? FileManager.default.removeItem(at: f) }
    }

    /// Empieza a descargar y a escuchar a VLC. ok(true) cuando ya se le puede dar una dirección (iOS puede no dejar).
    func empezar(_ ok: @escaping (Bool) -> Void) {
        let p = NWParameters.tcp
        p.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)         // solo desde el propio iPhone
        var dicho = false
        let decir = { (b: Bool) in DispatchQueue.main.async { if !dicho { dicho = true; ok(b) } } }
        guard let o = try? NWListener(using: p) else { return decir(false) }
        oyente = o
        o.stateUpdateHandler = { [weak self] s in
            switch s {
            case .ready: self?.puerto = o.port?.rawValue ?? 0; decir(true)
            case .failed, .cancelled: decir(false)
            default: break
            }
        }
        o.newConnectionHandler = { [weak self] c in guard let self else { return c.cancel() }; c.start(queue: self.cola); self.leerPeticion(c, Data()) }
        o.start(queue: cola)
        cola.async { self.pedir() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { decir(false) }
    }
    /// Otra vez, tras un corte: se sigue guardando detrás de lo que hay.
    func otraVez() { cola.async { self.pedir() } }
    private func pedir() {
        guard !cerrado, tarea == nil else { return }
        contestado = false; ts = Ts(); desdeCuando = nil
        var q = URLRequest(url: real)
        q.setValue(Red.AGENTE, forHTTPHeaderField: "User-Agent")
        q.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        let x = sesion.dataTask(with: q)
        tarea = x; x.resume()
    }

    /// Cierra todo y borra lo guardado. «luego»: cuando la conexión con el servidor esté cerrada de verdad.
    func cerrar(_ luego: (() -> Void)? = nil) {
        cola.async {
            if let luego { self.alSoltar.append(luego) }
            if self.cerrado { if self.tarea == nil { self.soltado() }; return }
            self.cerrado = true
            self.oyente?.cancel()
            for l in self.lectores { l.muerto = true; l.c.cancel() }
            self.lectores = []
            self.terminarCopia()
            if let x = self.tarea { x.cancel() } else { self.soltado() }
        }
    }
    private func soltado() {
        let l = alSoltar; alSoltar = []
        sesion.invalidateAndCancel()
        for h in archivos.values { try? h.close() }
        archivos = [:]
        try? FileManager.default.removeItem(at: carpeta)
        l.forEach { DispatchQueue.main.async(execute: $0) }
    }

    // MARK: Lo que llega del servidor

    /// Lo que contestó si no quiso darlo, con la forma de MiraInicio, y cuánto aguantó la última conexión (segundos).
    private(set) var fallo: [String: Any]?, duro = 0.0
    /// ¿Ha mandado ya algo del canal?
    private(set) var llega = false
    private var desdeCuando: Date?

    func urlSession(_ s: URLSession, dataTask x: URLSessionDataTask, didReceive r: URLResponse, completionHandler ok: @escaping (URLSession.ResponseDisposition) -> Void) {
        guard x === tarea, !cerrado, let h = r as? HTTPURLResponse else { return ok(.cancel) }
        let codigo = h.statusCode, tipo = (h.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased()
        if (200..<300).contains(codigo), ["mpegurl", "dash+xml"].contains(where: { tipo.contains($0) }) || ["m3u8", "mpd"].contains(h.url?.pathExtension.lowercased() ?? "") {
            ok(.cancel)
            return DispatchQueue.main.async { self.esLista?() }
        }
        if !(200..<300).contains(codigo) { fallo = ["http": codigo, "tipo": tipo, "b64": ""]; return ok(.cancel) }
        fallo = nil; contestado = true; desdeCuando = Date()
        ok(.allow)
    }
    func urlSession(_ s: URLSession, dataTask x: URLSessionDataTask, didReceive d: Data) {
        guard x === tarea, !cerrado else { return }
        bytes += d.count; llega = true
        if bytes > 40_000_000 { bytes = 0; desde = Date() }
        let ahora = Date().timeIntervalSince1970
        for b in ts.mirar(d, total) { marcas.append((b, ahora)) }
        if marcas.isEmpty || (!ts.conClaves && ahora - marcas.last!.t > 1) { marcas.append((ts.alineado(total), ahora)) }          // (sin marcas de imagen entera: una por segundo)
        guardar(d)
        if let k = copia, !k.fallo { do { try k.h.write(contentsOf: d); copia!.hechos += d.count } catch { copia!.fallo = true; Registro.apuntar("Grabación: no cabe más en el iPhone") } }
        for l in lectores { mandar(l) }
    }
    func urlSession(_ s: URLSession, task x: URLSessionTask, didCompleteWithError e: Error?) {
        guard x === tarea else { return }
        tarea = nil; duro = desdeCuando.map { Date().timeIntervalSince($0) } ?? 0
        if cerrado { return soltado() }
        if !contestado && fallo == nil { fallo = ["error": e.map(MiraInicio.error) ?? "corta"] }
        if cortes.last != total { cortes.append(total) }                          // hasta aquí lee VLC; lo que venga será de otra conexión
        for l in lectores { mandar(l) }
        DispatchQueue.main.async { self.alCortarse?() }
    }

    // MARK: El archivo que rueda

    private func archivo(_ n: Int) -> FileHandle? {
        if let h = archivos[n] { return h }
        let f = carpeta.appendingPathComponent("\(n)")
        if !FileManager.default.fileExists(atPath: f.path) { FileManager.default.createFile(atPath: f.path, contents: nil) }
        let h = try? FileHandle(forUpdating: f)
        archivos[n] = h
        return h
    }
    private func guardar(_ d: Data) {
        var hecho = 0
        while hecho < d.count {
            let n = total / Self.TROZO, cabe = Self.TROZO - total % Self.TROZO, k = min(cabe, d.count - hecho)
            if let h = archivo(n) { try? h.seek(toOffset: UInt64(total % Self.TROZO)); try? h.write(contentsOf: d.subdata(in: (d.startIndex + hecho)..<(d.startIndex + hecho + k))) }
            total += k; hecho += k
        }
        // Lo que ya no hace falta: más viejo que los minutos elegidos, o si queda poco sitio (sin retroceso, solo lo justo para que VLC no se quede sin nada)
        let tope = Date().timeIntervalSince1970 - (retroceso ? minutos * 60 : 25)
        while (primero / Self.TROZO + 2) * Self.TROZO < total {
            let n = primero / Self.TROZO, fin = (n + 1) * Self.TROZO
            guard let t = marcas.last(where: { $0.byte <= fin })?.t, t < tope || total - primero > Self.maximo else { break }
            if let h = archivos.removeValue(forKey: n) { try? h.close() }
            try? FileManager.default.removeItem(at: carpeta.appendingPathComponent("\(n)"))
            primero = fin
            marcas.removeAll { $0.byte < fin }
            while cortes.count > 1, cortes[1] <= fin { cortes.removeFirst() }
        }
    }
    /// Como mucho 4 GB, y nunca más de la cuarta parte de lo que queda libre.
    private static let maximo: Int = {
        let libre = (try? Carpetas.videos.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage) ?? 4_000_000_000
        return max(60_000_000, min(4_000_000_000, Int(libre / 4)))
    }()
    private func leer(_ pos: Int, _ n: Int) -> Data? {
        let t = pos / Self.TROZO, k = min(n, Self.TROZO - pos % Self.TROZO, total - pos)
        guard k > 0, let h = archivo(t) else { return nil }
        try? h.seek(toOffset: UInt64(pos % Self.TROZO))
        return try? h.read(upToCount: k)
    }

    // MARK: Por dónde se lee

    /// Cuánto se puede retroceder ahora, en segundos.
    func atrasMaximo(_ ok: @escaping (Double) -> Void) { cola.async { let v = self.marcas.first.map { Date().timeIntervalSince1970 - $0.t } ?? 0; DispatchQueue.main.async { ok(self.retroceso ? v : 0) } } }
    /// La dirección para VLC de lo que llegó hace «atras» segundos, y de cuándo es exactamente.
    func direccion(atras: Double, _ ok: @escaping (URL?, TimeInterval) -> Void) {
        cola.async {
            let t = Date().timeIntervalSince1970 - max(0, atras)
            let m = self.marcas.last { $0.t <= t } ?? self.marcas.first
            self.dar(m?.byte ?? self.primero, m?.t ?? Date().timeIntervalSince1970, ok)
        }
    }
    /// La dirección de lo que empieza en ese byte (lo primero tras un corte; al abrir, el 0).
    func direccion(byte: Int, _ ok: @escaping (URL?, TimeInterval) -> Void) {
        cola.async { let b = max(byte, self.primero); self.dar(b, self.marcas.first { $0.byte >= b }?.t ?? Date().timeIntervalSince1970, ok) }
    }
    private func dar(_ b: Int, _ t: TimeInterval, _ ok: @escaping (URL?, TimeInterval) -> Void) {
        let u = puerto > 0 ? URL(string: "http://127.0.0.1:\(puerto)/\(b).ts") : nil
        DispatchQueue.main.async { ok(u, t) }
    }
    /// Dónde empieza lo que viene detrás de un trozo que acabó en un corte (puede que aún no haya nada: quien lo lea, espera).
    func siguienteCorte(_ byte: Int, _ ok: @escaping (Int) -> Void) { cola.async { let c = self.cortes.first { $0 > byte } ?? self.total; DispatchQueue.main.async { ok(c) } } }
    /// Lo que está llegando, en bits por segundo.
    func velocidad(_ ok: @escaping (Double) -> Void) { cola.async { let v = Double(self.bytes) * 8 / max(1, Date().timeIntervalSince(self.desde)); DispatchQueue.main.async { ok(v) } } }

    // MARK: VLC pide

    private func leerPeticion(_ c: NWConnection, _ antes: Data) {
        c.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] d, _, fin, e in
            guard let self, !self.cerrado, e == nil, let d else { return c.cancel() }
            let todo = antes + d
            guard let r = todo.range(of: Data("\r\n\r\n".utf8)) else { return fin || todo.count > 65536 ? c.cancel() : self.leerPeticion(c, todo) }
            let linea = String(decoding: todo[..<r.lowerBound], as: UTF8.self).components(separatedBy: "\r\n")[0].split(separator: " ")
            guard linea.count > 1, let b = Int(linea[1].dropFirst().split(separator: ".").first ?? "") else { return c.cancel() }
            c.send(content: Data("HTTP/1.1 200 OK\r\nContent-Type: video/mp2t\r\nConnection: close\r\n\r\n".utf8), completion: .contentProcessed { _ in })
            if linea[0] == "HEAD" { return c.send(content: nil, isComplete: true, completion: .contentProcessed { _ in c.cancel() }) }
            let l = Lector(c, max(b, self.primero))
            self.lectores.append(l)
            self.vigilar(l)
            // Con lo que hace falta para entender lo que viene (qué pistas hay): sin esto se perdería la primera imagen
            if b > 0, !self.ts.tablas.isEmpty { c.send(content: self.ts.tablas, completion: .contentProcessed { _ in }) }
            self.mandar(l)
        }
    }
    private func vigilar(_ l: Lector) {
        l.c.receive(minimumIncompleteLength: 1, maximumLength: 4096) { [weak self] _, _, fin, e in
            guard let self, !l.muerto else { return }
            if fin || e != nil { l.muerto = true; l.c.cancel(); self.lectores.removeAll { $0 === l } } else { self.vigilar(l) }
        }
    }
    private func mandar(_ l: Lector) {
        guard !l.mandando, !l.muerto, !cerrado else { return }
        if l.pos < primero { l.pos = primero }                                    // en pausa más tiempo del que se guarda: lo más antiguo que hay
        let corte = cortes.first { $0 > l.desde }                                 // (VLC lee hasta el corte; lo de detrás se abre aparte. Si aún no hay nada detrás, espera)
        if let corte, l.pos >= corte { return acabar(l) }
        guard let d = leer(l.pos, min(256_000, (corte ?? Int.max) - l.pos)), !d.isEmpty else { return }          // al día: cuando llegue más
        l.mandando = true; l.pos += d.count
        l.c.send(content: d, completion: .contentProcessed { [weak self] e in
            guard let self else { return }
            l.mandando = false
            if e != nil { l.muerto = true; l.c.cancel(); self.lectores.removeAll { $0 === l } } else { self.mandar(l) }
        })
    }
    private func acabar(_ l: Lector) {
        l.muerto = true
        l.c.send(content: nil, isComplete: true, completion: .contentProcessed { _ in self.cola.asyncAfter(deadline: .now() + 5) { l.c.cancel() } })
        lectores.removeAll { $0 === l }
    }

    // MARK: Grabar lo que se ve

    /// Copiar a un archivo todo lo que llegue desde ahora y lo que ya hay desde «t» (el principio del programa). ok(false): no se puede escribir.
    func copiar(a f: URL, desde t: TimeInterval, _ ok: @escaping (Bool) -> Void) {
        cola.async {
            FileManager.default.createFile(atPath: f.path, contents: nil)
            guard !self.cerrado, let h = try? FileHandle(forWritingTo: f) else { return DispatchQueue.main.async { ok(false) } }
            self.copia = (h, 0, false)
            if !self.ts.tablas.isEmpty { try? h.write(contentsOf: self.ts.tablas) }
            // (de golpe, pero a trozos: son cientos de MB como mucho y el disco va mucho más deprisa que el canal)
            var p = self.marcas.first { $0.t >= t - 2 }?.byte ?? self.marcas.last?.byte ?? self.total
            while p < self.total, let d = autoreleasepool(invoking: { self.leer(p, 4_000_000) }), !d.isEmpty {
                do { try h.write(contentsOf: d) } catch { self.copia!.fallo = true; break }
                p += d.count; self.copia!.hechos += d.count
            }
            DispatchQueue.main.async { ok(true) }
        }
    }
    /// ok(bytes, se ha escrito todo)
    func estadoCopia(_ ok: @escaping (Int, Bool) -> Void) { cola.async { let k = self.copia; DispatchQueue.main.async { ok(k?.hechos ?? 0, k?.fallo != true) } } }
    func dejarDeCopiar(_ ok: @escaping () -> Void) { cola.async { self.terminarCopia(); DispatchQueue.main.async(execute: ok) } }
    private func terminarCopia() { if let k = copia { try? k.h.synchronize(); try? k.h.close(); copia = nil } }
}

/// Lo justo de MPEG-TS: las tablas que dicen qué pistas hay (PAT y PMT) y dónde empieza cada imagen entera, para saltar ahí.
struct Ts {
    private(set) var tablas = Data(), conClaves = false
    private var pat = Data(), pmt = Data(), pidPmt = -1, pidVideo = -1, resto = Data(), base = -1

    /// Dónde empieza el paquete que contiene (o precede a) ese byte.
    func alineado(_ b: Int) -> Int { base < 0 ? b : b - (b - base) % 188 }

    /// Los bytes (contando desde «total», donde empieza d) en que empieza una imagen entera.
    mutating func mirar(_ d: Data, _ total: Int) -> [Int] {
        var r: [Int] = []
        let todo = resto + d, origen = total - resto.count, n = todo.count
        var i = 0
        todo.withUnsafeBytes { (p: UnsafeRawBufferPointer) in
            if base < 0 {                                                        // dónde caen los paquetes: tres seguidos que empiezan por 0x47
                while i + 377 < n, !(p[i] == 0x47 && p[i + 188] == 0x47 && p[i + 376] == 0x47) { i += 1 }
                if i + 377 >= n { return }
                base = origen + i
            }
            while i + 188 <= n {
                defer { i += 188 }
                guard p[i] == 0x47 else { continue }
                let pid = Int(p[i + 1] & 0x1F) << 8 | Int(p[i + 2]), empieza = p[i + 1] & 0x40 != 0, af = p[i + 3] >> 4 & 3
                if pid == 0 || pid == pidPmt { if empieza { tabla(UnsafeRawBufferPointer(rebasing: p[i..<(i + 188)]), pid, af) } }
                else if pid == pidVideo, empieza, af & 2 != 0, p[i + 4] > 0, p[i + 5] & 0x40 != 0 { conClaves = true; r.append(origen + i) }
            }
        }
        resto = i < n ? todo.subdata(in: (todo.startIndex + i)..<todo.endIndex) : Data()
        if base < 0 && resto.count > 200_000 { resto = Data() }                   // no es TS
        return r
    }
    private mutating func tabla(_ p: UnsafeRawBufferPointer, _ pid: Int, _ af: UInt8) {
        var i = 4 + (af & 2 != 0 ? Int(p[4]) + 1 : 0)
        guard i < 188 else { return }
        i += Int(p[i]) + 1                                                        // (puntero al principio de la sección)
        guard i + 12 < 188 else { return }
        let largo = Int(p[i + 1] & 0x0F) << 8 | Int(p[i + 2]), fin = min(188, i + 3 + largo - 4)
        if pid == 0, p[i] == 0 {
            var k = i + 8
            while k + 4 <= fin { if Int(p[k]) << 8 | Int(p[k + 1]) != 0 { pidPmt = Int(p[k + 2] & 0x1F) << 8 | Int(p[k + 3]); break }; k += 4 }
            pat = Data(p)
        } else if p[i] == 2 {
            var k = i + 12 + (Int(p[i + 10] & 0x0F) << 8 | Int(p[i + 11]))
            while k + 5 <= fin {
                if [0x01, 0x02, 0x10, 0x1B, 0x24].contains(p[k]) { pidVideo = Int(p[k + 1] & 0x1F) << 8 | Int(p[k + 2]); break }
                k += 5 + (Int(p[k + 3] & 0x0F) << 8 | Int(p[k + 4]))
            }
            pmt = Data(p)
        }
        if !pat.isEmpty && !pmt.isEmpty { tablas = pat + pmt }
    }
}
