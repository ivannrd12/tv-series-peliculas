/* =============================================================================
   Intermediario.swift — Lo que gasta la cuenta llega a VLC pasando por aquí, con UNA sola conexión.

   VLC, para buscar el índice de un vídeo o saltar a otro punto, abre la conexión nueva antes de
   cerrar la que tenía. Casi todas las cuentas IPTV admiten una sola: el servidor rechaza la
   segunda y la película «no se abre». Aquí (un servidor pequeño dentro de la app, solo para ella)
   se cierra siempre la anterior antes de pedir la siguiente, y además:
     · si el servidor aún no ha soltado la de antes y dice que no, se insiste con paciencia;
     · si se corta a medias, se sigue por donde iba sin que VLC se entere;
     · si no hay manera, se sabe por qué (lo que contestó el servidor);
     · al cerrar, la conexión se suelta al momento, aunque VLC tarde en cerrarse. Por eso los canales también pasan por aquí.
   Es lo que en Android hace FuentePaciente.java.
   ============================================================================= */
import Foundation
import Network

final class Intermediario: NSObject, URLSessionDataDelegate {
    /// Un canal: no tiene final, así que no se pide a trozos ni se sigue por donde iba (si se corta, lo vuelve a pedir Reproductor).
    private let directo: Bool
    /// Es una lista de trozos (HLS), aunque la dirección no lo diga: tiene que pedirla VLC directamente.
    var esLista: (() -> Void)?
    private let real: URL, cola = DispatchQueue(label: "intermediario", qos: .userInitiated)
    private var oyente: NWListener?, sesion: URLSession!, cerrado = false
    private var actual: Tubo?, siguiente: Tubo?, alSoltar: [() -> Void] = []
    /// Lo que contestó el servidor si no quiso darlo (para FalloPeli) y hasta cuándo se repite a VLC sin volver a preguntar.
    private var negado: (codigo: Int, tipo: String, hasta: Date)?
    private var fallo: [String: Any]?, vistoAlgo = false
    private var bytes = 0, desde = Date()

    /// Una petición de VLC y la que se hace por ella al servidor.
    private final class Tubo {
        let vlc: NWConnection
        var tarea: URLSessionDataTask?, punto: Int, hasta: Int?, conRango: Bool, contestado = false, pendiente = 0, parada = false, intentos = 0, queda: Int?, muerto = false, soloCabecera = false
        init(_ c: NWConnection, _ p: Int, _ h: Int?, _ r: Bool) { vlc = c; punto = p; hasta = h; conRango = r }
    }

    init(_ u: URL, directo d: Bool = false) {
        real = u; directo = d
        super.init()
        let c = URLSessionConfiguration.ephemeral
        c.httpMaximumConnectionsPerHost = 1; c.requestCachePolicy = .reloadIgnoringLocalCacheData; c.httpShouldSetCookies = false; c.timeoutIntervalForRequest = 15; c.timeoutIntervalForResource = d ? 7 * 86400 : 6 * 3600
        let q = OperationQueue(); q.underlyingQueue = cola; q.maxConcurrentOperationCount = 1
        sesion = URLSession(configuration: c, delegate: self, delegateQueue: q)
    }

    /// Se pone a escuchar y da la dirección para VLC (nil si iOS no deja: entonces, la de verdad).
    func empezar(_ ok: @escaping (URL?) -> Void) {
        let p = NWParameters.tcp
        p.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)         // solo desde el propio iPhone
        guard let o = try? NWListener(using: p) else { return ok(nil) }
        oyente = o
        var dicho = false
        let decir = { (u: URL?) in DispatchQueue.main.async { if !dicho { dicho = true; ok(u) } } }
        let ext = directo ? "ts" : real.pathExtension.isEmpty ? "mkv" : real.pathExtension
        o.stateUpdateHandler = { s in
            switch s {
            case .ready: decir(o.port.flatMap { URL(string: "http://127.0.0.1:\($0.rawValue)/video.\(ext)") })
            case .failed, .cancelled: decir(nil)
            default: break
            }
        }
        o.newConnectionHandler = { [weak self] c in self?.nueva(c) }
        o.start(queue: cola)
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { decir(nil) }
    }

    /// Cierra todo. «luego»: cuando la conexión con el servidor esté cerrada de verdad.
    func cerrar(_ luego: (() -> Void)? = nil) {
        cola.async {
            self.cerrado = true
            self.oyente?.cancel()
            if let s = self.siguiente { s.muerto = true; s.vlc.cancel(); self.siguiente = nil }
            if let luego { self.alSoltar.append(luego) }
            if let a = self.actual { self.matar(a) } else { self.soltado() }
        }
    }
    /// Por qué no ha querido darlo el servidor, con la forma de MiraInicio (nil: no se sabe).
    func porque(_ ok: @escaping ([String: Any]?) -> Void) { cola.async { let f = self.fallo; DispatchQueue.main.async { ok(f) } } }
    /// Lo que está llegando, en bits por segundo.
    func velocidad(_ ok: @escaping (Double) -> Void) { cola.async { let v = Double(self.bytes) * 8 / max(1, Date().timeIntervalSince(self.desde)); DispatchQueue.main.async { ok(v) } } }

    // MARK: VLC pide

    private func nueva(_ c: NWConnection) {
        c.start(queue: cola)
        leerPeticion(c, Data())
    }
    private func leerPeticion(_ c: NWConnection, _ antes: Data) {
        c.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] d, _, fin, e in
            guard let self, !self.cerrado, e == nil, let d else { return c.cancel() }
            let todo = antes + d
            guard let r = todo.range(of: Data("\r\n\r\n".utf8)) else { return fin || todo.count > 65536 ? c.cancel() : self.leerPeticion(c, todo) }
            self.atender(c, String(decoding: todo[..<r.lowerBound], as: UTF8.self))
        }
    }
    private func atender(_ c: NWConnection, _ cabecera: String) {
        let l = cabecera.components(separatedBy: "\r\n"), rango = l.first { $0.lowercased().hasPrefix("range:") }
        var a = 0, b: Int?
        if let r = rango?.split(separator: "=").last?.split(separator: "-", omittingEmptySubsequences: false) { a = Int(r[0].trimmingCharacters(in: .whitespaces)) ?? 0; b = r.count > 1 ? Int(r[1].trimmingCharacters(in: .whitespaces)) : nil }
        let t = Tubo(c, a, b, rango != nil)
        t.soloCabecera = l[0].hasPrefix("HEAD")
        if let n = negado, n.hasta > Date() { return negar(t, n.codigo) }           // acaba de decir que no: VLC insiste varias veces seguidas
        vigilar(t)
        siguiente.map { $0.muerto = true; $0.vlc.cancel() }
        siguiente = t
        if let x = actual { matar(x) } else { pasar() }
    }
    /// VLC cierra su lado: se suelta el servidor al momento.
    private func vigilar(_ t: Tubo) {
        t.vlc.receive(minimumIncompleteLength: 1, maximumLength: 4096) { [weak self] _, _, fin, e in
            guard let self, !t.muerto else { return }
            if fin || e != nil { if self.actual === t { self.matar(t) } else if self.siguiente === t { t.muerto = true; self.siguiente = nil; t.vlc.cancel() } } else { self.vigilar(t) }
        }
    }
    private func matar(_ t: Tubo) {
        t.muerto = true
        t.vlc.cancel()
        // Al anularla, URLSession cierra la conexión y lo dice (didComplete): hasta entonces no se pide otra
        if let x = t.tarea { if t.parada { x.resume() }; x.cancel() } else { acabada(t) }
    }
    private func acabada(_ t: Tubo) {
        if actual === t { actual = nil }
        if cerrado { return soltado() }
        cola.asyncAfter(deadline: .now() + 0.08) { self.pasar() }                  // un respiro para que el servidor lo note
    }
    private func soltado() { let l = alSoltar; alSoltar = []; sesion.invalidateAndCancel(); l.forEach { DispatchQueue.main.async(execute: $0) } }
    private func pasar() {
        guard !cerrado, actual == nil, let t = siguiente else { return }
        siguiente = nil; actual = t
        pedir(t)
    }

    // MARK: Se pide al servidor

    private func pedir(_ t: Tubo) {
        guard !t.muerto, !cerrado else { return acabada(t) }
        var q = URLRequest(url: real)
        q.setValue(Red.AGENTE, forHTTPHeaderField: "User-Agent")
        q.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        if !directo { q.setValue("bytes=\(t.punto)-\(t.hasta.map(String.init) ?? "")", forHTTPHeaderField: "Range") }
        let x = sesion.dataTask(with: q)
        t.tarea = x; t.parada = false
        x.resume()
    }
    /// Otra vez, dentro de un rato. false: ya no más.
    private func repetir(_ t: Tubo, _ esperas: [TimeInterval]) -> Bool {
        guard !t.muerto, !cerrado, t.intentos < esperas.count else { return false }
        t.intentos += 1; t.tarea = nil
        cola.asyncAfter(deadline: .now() + esperas[t.intentos - 1]) { if self.actual === t { self.pedir(t) } }
        return true
    }
    private func negar(_ t: Tubo, _ codigo: Int) {
        t.muerto = true
        let c = (400..<600).contains(codigo) ? codigo : 502
        t.vlc.send(content: Data("HTTP/1.1 \(c) No\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".utf8), isComplete: true, completion: .contentProcessed { _ in t.vlc.cancel() })
    }

    func urlSession(_ s: URLSession, dataTask x: URLSessionDataTask, didReceive r: URLResponse, completionHandler ok: @escaping (URLSession.ResponseDisposition) -> Void) {
        guard let t = actual, t.tarea === x, !t.muerto, let h = r as? HTTPURLResponse else { return ok(.cancel) }
        let codigo = h.statusCode, tipo = h.value(forHTTPHeaderField: "Content-Type") ?? "", total = h.value(forHTTPHeaderField: "Content-Range")?.split(separator: "/").last.flatMap { Int($0) }
        if directo, (200..<300).contains(codigo), ["mpegurl", "dash+xml"].contains(where: { tipo.lowercased().contains($0) }) || ["m3u8", "mpd"].contains(h.url?.pathExtension.lowercased() ?? "") {
            t.muerto = true; t.vlc.cancel(); ok(.cancel)
            return DispatchQueue.main.async { self.esLista?() }
        }
        if !(200..<300).contains(codigo) || !directo && tipo.lowercased().hasPrefix("text/html") {
            fallo = ["http": codigo, "tipo": tipo, "b64": Data("<html".utf8).base64EncodedString()]
            return ok(.cancel)                                                      // (se decide en didComplete)
        }
        fallo = nil; vistoAlgo = true; t.intentos = 0
        let largo = directo ? nil : Int(h.value(forHTTPHeaderField: "Content-Length") ?? "")
        if t.contestado {                                                          // sigue uno que se cortó: tiene que ser por el mismo sitio
            return ok(codigo == 206 || t.punto == 0 ? .allow : .cancel)
        }
        t.contestado = true; t.queda = largo
        var c = "HTTP/1.1 \(codigo == 206 && t.conRango ? "206 Partial Content" : "200 OK")\r\nContent-Type: \(tipo.isEmpty ? "application/octet-stream" : tipo)\r\nConnection: close\r\n"
        if codigo == 206 { c += "Accept-Ranges: bytes\r\n"; if t.conRango, let v = h.value(forHTTPHeaderField: "Content-Range") { c += "Content-Range: \(v)\r\n" } }
        if let n = largo { c += "Content-Length: \(n)\r\n" } else if !directo, let total, total > t.punto { t.queda = total - t.punto; c += "Content-Length: \(total - t.punto)\r\n" }
        t.vlc.send(content: Data((c + "\r\n").utf8), completion: .contentProcessed { _ in })
        if t.soloCabecera { return ok(.cancel) }
        ok(.allow)
    }
    func urlSession(_ s: URLSession, dataTask x: URLSessionDataTask, didReceive d: Data) {
        guard let t = actual, t.tarea === x, !t.muerto else { return }
        t.punto += d.count; t.pendiente += d.count; bytes += d.count
        if let q = t.queda { t.queda = q - d.count }
        if bytes > 40_000_000 { bytes = 0; desde = Date() }
        // VLC lee a su ritmo: con 6 MB esperando se deja de pedir hasta que vacíe
        if t.pendiente > 6_000_000 && !t.parada { t.parada = true; x.suspend() }
        t.vlc.send(content: d, completion: .contentProcessed { [weak self] e in
            t.pendiente -= d.count
            guard let self, !t.muerto else { return }
            if e != nil { if self.actual === t { self.matar(t) } } else if t.parada && t.pendiente < 2_000_000 { t.parada = false; t.tarea?.resume() }
        })
    }
    func urlSession(_ s: URLSession, task x: URLSessionTask, didCompleteWithError e: Error?) {
        guard let t = actual, t.tarea === x else { return }
        t.tarea = nil
        if t.muerto || cerrado || t.soloCabecera { if t.soloCabecera && !t.muerto { t.muerto = true; t.vlc.send(content: nil, isComplete: true, completion: .contentProcessed { _ in t.vlc.cancel() }) }; return acabada(t) }
        if t.contestado {
            // ¿Entero? VLC cierra cuando quiere. ¿Cortado? Se sigue por donde iba
            if (t.queda ?? 0) > 0 && repetir(t, [0.3, 1, 2, 4, 6, 8]) { return }
            t.vlc.send(content: nil, isComplete: true, completion: .contentProcessed { _ in })
            if (t.queda ?? 0) > 0 { t.muerto = true; t.vlc.cancel() }
            return acabada(t)
        }
        if let f = fallo {
            let c = f["http"] as? Int ?? 0
            // Dice que no: puede que aún no haya soltado la conexión de antes. Si no está (404), no hay nada que esperar
            if ![404, 410].contains(c), !(200..<300).contains(c), repetir(t, directo ? [] : vistoAlgo ? [0.5, 1, 2, 3] : [1.2]) { return }
            negado = (c, f["tipo"] as? String ?? "", Date().addingTimeInterval(4))
            negar(t, c)
        } else {
            if repetir(t, directo ? [] : vistoAlgo ? [0.5, 1.5, 3] : [1]) { return }
            fallo = ["error": e.map(MiraInicio.error) ?? "corta"]
            negado = (502, "", Date().addingTimeInterval(4))
            negar(t, 502)
        }
        acabada(t)
    }
}
