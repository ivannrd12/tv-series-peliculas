/* =============================================================================
   Directo.swift — Un canal en directo: se descarga UNA vez a un archivo que va rodando, y de ahí lo lee VLC.

   Lo mismo que Grabador.java en Android. Con el canal en el iPhone, y no solo en la conexión, se puede:
     · pausar el tiempo que haga falta y retroceder (Ajustes → «Cuánto se puede retroceder»);
     · volver al directo al momento, sin pedir nada otra vez al proveedor;
     · grabar lo que se ve (y lo que ya se ha visto del programa) con la misma conexión;
     · soltar la conexión al instante al salir, tarde VLC lo que tarde en cerrarse.
   Si el iPhone se queda sin sitio, se guarda menos y, si ni eso, un poco en la memoria: el canal no se corta.
   Si el servidor corta, se vuelve a pedir y se sigue guardando detrás: lo de antes del corte no se pierde. (De la conexión se encarga Conducto.swift.)
   ============================================================================= */
import Foundation
import Network

final class Directo: Conducto {
    /// Cada trozo del archivo que rueda. Los viejos se borran cuando sobran.
    private static let TROZO = 6_000_000
    private let carpeta: URL

    // Lo guardado: del byte «primero» al «total». El trozo n tiene los bytes [n·TROZO, (n+1)·TROZO)
    private var primero = 0, total = 0, archivos: [Int: FileHandle] = [:]
    private var ram: [Int: UnsafeMutableRawPointer] = [:], lleno = false            // sin sitio en el iPhone: los trozos nuevos, en la memoria
    private var maximo = 0
    /// Por dónde se puede empezar a leer: byte, cuándo llegó y si es una imagen entera.
    private var marcas: [(byte: Int, t: TimeInterval)] = []
    /// Cortes: donde empieza lo de cada conexión nueva (VLC lee hasta ahí y se vuelve a abrir detrás).
    private var cortes: [Int] = [0]
    private var ts = Ts(), bytes = 0, desde = Date()
    private let minutos: Double, retroceso: Bool

    private final class Lector { let c: NWConnection; let desde: Int; var pos: Int, mandando = false, muerto = false; init(_ c: NWConnection, _ p: Int) { self.c = c; desde = p; pos = p } }
    private var lectores: [Lector] = []
    private var copia: (h: FileHandle, hechos: Int, fallo: Bool)?

    init(_ u: URL, _ t: Turno, ajustes a: [String: Any]) {
        minutos = Double(a["minutos"] as? Int ?? Int(a["minutos"] as? String ?? "") ?? 30); retroceso = a["retroceso"] as? Bool ?? true
        carpeta = FileManager.default.temporaryDirectory.appendingPathComponent("directo-\(UUID().uuidString)")
        super.init(u, t, nombre: "directo")
        // Como mucho 4 GB, y nunca más de la cuarta parte de lo que queda libre
        let libre = (try? Carpetas.videos.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage) ?? 4_000_000_000
        maximo = min(4_000_000_000, Int(libre / 4))
        if maximo < 4 * Self.TROZO { enMemoria() }
        try? FileManager.default.createDirectory(at: carpeta, withIntermediateDirectories: true)
    }
    /// Lo que quedara de otra vez (si iOS cerró la app a medias).
    static func limpiar() {
        let t = FileManager.default.temporaryDirectory
        for f in (try? FileManager.default.contentsOfDirectory(at: t, includingPropertiesForKeys: nil)) ?? [] where f.lastPathComponent.hasPrefix("directo-") { try? FileManager.default.removeItem(at: f) }
    }

    // MARK: Lo que llega del servidor

    private var prueba = Data()                                                    // lo primero que manda, hasta saber qué es
    override func alPedir(_ desde: Int?) { ts = Ts(); prueba = Data() }
    override func haCundido(_ desde: Date?) -> Bool { desde.map { Date().timeIntervalSince($0) > 20 } ?? false }
    /// Hasta aquí lee VLC; lo que venga será de otra conexión, y se abre aparte.
    override func hacePedir() -> Bool {
        if cortes.last != total { cortes.append(total) }
        for l in lectores { mandar(l) }
        return true
    }
    override func llega(_ d: Data) {
        var d = d
        if !visto {
            prueba.append(d); d = prueba
            let t = String(decoding: d.prefix(200), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            if t.hasPrefix("#extm3u"), let e = enlace { return eraLista(e) }
            if t.hasPrefix("<!doctype") || t.hasPrefix("<html") || t.hasPrefix("<?xml") || t.hasPrefix("{\"") { return noEsVideo() }
            if d.count < 376 { return }
            prueba = Data()
        }
        buena()
        bytes += d.count
        if bytes > 40_000_000 { bytes = 0; desde = Date() }
        let ahora = Date().timeIntervalSince1970
        for b in ts.mirar(d, total) { marcas.append((b, ahora)) }
        if marcas.isEmpty || (!ts.conClaves && ahora - marcas.last!.t > 1) { marcas.append((ts.alineado(total), ahora)) }          // (sin marcas de imagen entera: una por segundo)
        guardar(d)
        if let k = copia, !k.fallo { do { try k.h.write(contentsOf: d); copia!.hechos += d.count } catch { copia!.fallo = true; Registro.apuntar("Grabación: no cabe más en el iPhone") } }
        for l in lectores { mandar(l) }
    }
    override func soltar() {
        for l in lectores { l.muerto = true; l.c.cancel() }
        lectores = []
        terminarCopia()
        for h in archivos.values { try? h.close() }
        archivos = [:]
        for r in ram.values { r.deallocate() }
        ram = [:]; primero = total
        try? FileManager.default.removeItem(at: carpeta)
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
            poner(d.subdata(in: (d.startIndex + hecho)..<(d.startIndex + hecho + k)), n, total % Self.TROZO)
            total += k; hecho += k
        }
        quitarViejos()
    }
    private func poner(_ d: Data, _ n: Int, _ o: Int) {
        if !lleno {
            if escribe(d, n, o) { return }
            if total - primero > 4 * Self.TROZO {                                  // se guarda menos hacia atrás
                maximo = (total - primero) / 2
                Registro.apuntar("Sin sitio en el iPhone: se podrá retroceder menos")
                quitarViejos()
                if escribe(d, n, o) { return }
            }
            enMemoria()
        }
        if ram[n] == nil {
            let r = UnsafeMutableRawPointer.allocate(byteCount: Self.TROZO, alignment: 16)
            if o > 0, let h = archivos[n] { try? h.seek(toOffset: 0); if let ya = try? h.read(upToCount: o) { ya.copyBytes(to: UnsafeMutableRawBufferPointer(start: r, count: Self.TROZO)) } }
            ram[n] = r
        }
        d.copyBytes(to: UnsafeMutableRawBufferPointer(start: ram[n]! + o, count: Self.TROZO - o))
    }
    private func escribe(_ d: Data, _ n: Int, _ o: Int) -> Bool {
        #if DEBUG
        if Conducto.sinDisco { return false }
        #endif
        guard let h = archivo(n) else { return false }
        do { try h.seek(toOffset: UInt64(o)); try h.write(contentsOf: d); return true } catch { return false }
    }
    private func enMemoria() { lleno = true; maximo = 3 * Self.TROZO; Registro.apuntar("Sin sitio en el iPhone: el canal se guarda en la memoria") }
    private func quitarViejos() {
        // Lo que ya no hace falta: más viejo que los minutos elegidos, o si queda poco sitio (sin retroceso, solo lo justo para que VLC no se quede sin nada)
        let tope = Date().timeIntervalSince1970 - (retroceso ? minutos * 60 : 25)
        while (primero / Self.TROZO + 2) * Self.TROZO < total {
            let n = primero / Self.TROZO, fin = (n + 1) * Self.TROZO
            guard let t = marcas.last(where: { $0.byte <= fin })?.t, t < tope || total - primero > maximo else { break }
            if let h = archivos.removeValue(forKey: n) { try? h.close() }
            if let r = ram.removeValue(forKey: n) { r.deallocate() }
            try? FileManager.default.removeItem(at: carpeta.appendingPathComponent("\(n)"))
            primero = fin
            marcas.removeAll { $0.byte < fin }
            while cortes.count > 1, cortes[1] <= fin { cortes.removeFirst() }
        }
    }
    private func leer(_ pos: Int, _ n: Int) -> Data? {
        let t = pos / Self.TROZO, k = min(n, Self.TROZO - pos % Self.TROZO, total - pos)
        guard k > 0 else { return nil }
        if let r = ram[t] { return Data(bytes: r + pos % Self.TROZO, count: k) }
        guard let h = archivo(t) else { return nil }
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

    override func atender(_ c: NWConnection, _ cabecera: String) {
        let linea = cabecera.components(separatedBy: "\r\n")[0].split(separator: " ")
        guard linea.count > 1, let b = Int(linea[1].dropFirst().split(separator: ".").first ?? "") else { return c.cancel() }
        c.send(content: Data("HTTP/1.1 200 OK\r\nContent-Type: video/mp2t\r\nConnection: close\r\n\r\n".utf8), completion: .contentProcessed { _ in })
        if linea[0] == "HEAD" { return c.send(content: nil, isComplete: true, completion: .contentProcessed { _ in c.cancel() }) }
        let l = Lector(c, max(b, primero))
        lectores.append(l)
        vigilar(l)
        // Con lo que hace falta para entender lo que viene (qué pistas hay): sin esto se perdería la primera imagen
        if b > 0, !ts.tablas.isEmpty { c.send(content: ts.tablas, completion: .contentProcessed { _ in }) }
        mandar(l)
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
