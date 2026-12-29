/* =============================================================================
   Conducto.swift — De aquí lee VLC todo lo que se ve: UNA sola conexión con el servidor, siempre controlada por la app.

   Un servidor pequeño dentro de la app y solo para ella. Con el proveedor hay una conexión, y no se abre otra hasta que esa está
   cerrada de verdad (Turno.swift); si el servidor corta, se vuelve a pedir desde el mismo sitio sin que VLC se entere; se sabe siempre
   qué ha contestado, y se le puede explicar a quien está viendo; y al cerrar se suelta al momento, tarde VLC lo que tarde.
     Directo.swift         un canal, en un archivo que va rodando
     Intermediario.swift   una película o un capítulo, con varios minutos guardados por delante
   Lo mismo que conducto.js en el ordenador, y Grabador.java y Colchon.java en Android.
   ============================================================================= */
import Foundation
import Network

/// Una petición al servidor. Todo, en su cola. Cuando se acaba o se cierra, no queda nada abierto: cada una tiene su propia sesión.
final class Enlace: NSObject, URLSessionDataDelegate {
    /// entero: el servidor lo ha mandado todo y ha acabado bien.
    struct Fin { var causa = "red", http = 0, entero = false }
    private let turno: Turno, cola: DispatchQueue
    private var sesion: URLSession?, tarea: URLSessionDataTask?, vigia: DispatchSourceTimer?
    private var tope = 12.0, ultimo = Date(), aceptada = false, conDatos = false, acabado = false
    private(set) var parada = false
    /// Contesta que sí: (cabeceras, dirección final) → ¿sirve? (si no, se cierra y acaba como «servidor»)
    var alResponder: ((HTTPURLResponse, URL) -> Bool)?
    var alLlegar: ((Data) -> Void)?, alAcabar: ((Fin) -> Void)?

    private let de: String
    /// de: qué se pide (la dirección de siempre, aunque ahora se vaya directamente a donde redirige).
    init(_ t: Turno, _ c: DispatchQueue, de d: String) { turno = t; cola = c; de = d }

    /// Espera turno y pide, desde el byte que se diga (nil: sin decir trozo). tope: cuánto se espera a que mande algo.
    func abrir(_ u: URL, desde: Int?, tope t: TimeInterval) {
        turno.paso(en: cola, { !self.acabado }) {
            let c = URLSessionConfiguration.ephemeral
            c.httpMaximumConnectionsPerHost = 1; c.requestCachePolicy = .reloadIgnoringLocalCacheData; c.httpShouldSetCookies = false; c.timeoutIntervalForRequest = 120; c.timeoutIntervalForResource = 7 * 86400
            let q = OperationQueue(); q.underlyingQueue = self.cola; q.maxConcurrentOperationCount = 1
            var p = URLRequest(url: u)
            p.setValue(Red.AGENTE, forHTTPHeaderField: "User-Agent")
            p.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
            if let desde { p.setValue("bytes=\(desde)-", forHTTPHeaderField: "Range") }
            let s = URLSession(configuration: c, delegate: self, delegateQueue: q), x = s.dataTask(with: p)
            self.sesion = s; self.tarea = x; self.tope = t; self.ultimo = Date(); self.parada = false
            let v = DispatchSource.makeTimerSource(queue: self.cola)
            v.schedule(deadline: .now() + 0.25, repeating: 0.25)
            v.setEventHandler { [weak self] in          // sin noticias en ese tiempo, se da por perdida
                guard let self, !self.parada, Date().timeIntervalSince(self.ultimo) > (self.conDatos ? max(20, self.tope) : self.tope) else { return }
                self.acabar(Fin())
            }
            v.resume(); self.vigia = v
            x.resume()
        }
    }
    func parar() { if !parada, !acabado { parada = true; tarea?.suspend() } }
    func seguir() { if parada { parada = false; ultimo = Date(); tarea?.resume() } }
    /// Se suelta ya (sin avisar a nadie: lo ha pedido quien la abrió).
    func cerrar() {
        guard !acabado else { return }
        acabado = true
        vigia?.cancel(); vigia = nil; alResponder = nil; alLlegar = nil; alAcabar = nil
        guard let s = sesion else { return }                                        // (ni ha llegado a pedirse)
        turno.cerrando(aceptada)
        if parada { tarea?.resume() }                                               // (iOS no cierra una que está parada)
        s.invalidateAndCancel()                                                     // → didBecomeInvalid
    }
    private func acabar(_ f: Fin) {
        guard !acabado else { return }
        let decir = alAcabar
        cerrar()
        if !conDatos { turno.dicho(f.causa, de) }
        decir?(f)
    }
    func urlSession(_ s: URLSession, didBecomeInvalidWithError e: Error?) { let t = turno; cola.asyncAfter(deadline: .now() + 0.03) { t.cerrada() } }          // (un respiro para que el servidor lo note)

    func urlSession(_ s: URLSession, dataTask x: URLSessionDataTask, didReceive r: URLResponse, completionHandler ok: @escaping (URLSession.ResponseDisposition) -> Void) {
        guard !acabado, let h = r as? HTTPURLResponse else { return ok(.cancel) }
        ultimo = Date()
        let c = h.statusCode
        if !(200..<300).contains(c) { ok(.cancel); return acabar(Fin(causa: Turno.causa(c), http: c)) }
        aceptada = true
        if (h.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased().hasPrefix("text/html") { ok(.cancel); return acabar(Fin(causa: "no_es_video")) }
        guard alResponder?(h, h.url ?? x.currentRequest?.url ?? x.originalRequest!.url!) == true else { ok(.cancel); return acabar(Fin(causa: "servidor", http: c)) }          // (si quien la abrió ya la ha cerrado, esto no hace nada)
        ok(.allow)
    }
    func urlSession(_ s: URLSession, dataTask x: URLSessionDataTask, didReceive d: Data) {
        guard !acabado else { return }
        ultimo = Date()
        if !conDatos { conDatos = true; turno.dicho("", de) }
        alLlegar?(d)
    }
    func urlSession(_ s: URLSession, task x: URLSessionTask, didCompleteWithError e: Error?) {
        acabar(e == nil ? Fin(entero: true) : Fin(causa: MiraInicio.error(e!) == "certificado" ? "certificado" : "red"))
    }
}

/// Lo que tienen en común un canal y una película: abrir, volver a pedir, rendirse y cerrar.
class Conducto {
    let real: URL, turno: Turno, cola: DispatchQueue
    private(set) var enlace: Enlace?, conexiones = 0
    private(set) var visto = false, cerrado = false, rendido = false, cortado = false
    private(set) var desdeCuando: Date?
    private var llegado = false, seguidos = 0, noes = 0, final: URL?, reintento: DispatchWorkItem?, tope = 12.0
    private var oyente: NWListener?
    private(set) var puerto: UInt16 = 0

    // Lo que se le cuenta al que lo usa, en el hilo principal:
    /// El servidor ya manda vídeo.
    var alLlegar: (() -> Void)?
    /// Es una lista de trozos (HLS), aunque la dirección no lo diga: tiene que pedirla el reproductor directamente.
    var esLista: (() -> Void)?
    /// No ha llegado a abrirse. Qué hacer entonces lo decide quien lo usa.
    var noAbre: ((Porque) -> Void)?
    /// Se ha cortado y se está volviendo a pedir; nil: ya ha vuelto.
    var alCorte: ((Porque?) -> Void)?
    /// Se veía, se ha cortado y no hay manera.
    var seRinde: ((Porque) -> Void)?
    func callar() { alLlegar = nil; esLista = nil; noAbre = nil; alCorte = nil; seRinde = nil }
    private func decir(_ f: @escaping (Conducto) -> Void) { DispatchQueue.main.async { f(self) } }

    init(_ u: URL, _ t: Turno, nombre: String) { real = u; turno = t; cola = DispatchQueue(label: nombre, qos: .userInitiated) }

    /// Empieza a pedirlo y a escuchar a VLC. ok(false): iOS no deja (en el hilo principal). tope: cuánto se espera al servidor.
    func empezar(tope t: TimeInterval, _ ok: @escaping (Bool) -> Void) {
        let p = NWParameters.tcp
        p.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)         // solo desde el propio iPhone
        var dicho = false
        let decir = { (b: Bool) in DispatchQueue.main.async { if !dicho { dicho = true; ok(b) } } }
        guard preparar(), let o = try? NWListener(using: p) else { return decir(false) }
        oyente = o; tope = t
        o.stateUpdateHandler = { [weak self] s in
            switch s {
            case .ready: self?.puerto = o.port?.rawValue ?? 0; decir(true)
            case .failed, .cancelled: decir(false)
            default: break
            }
        }
        o.newConnectionHandler = { [weak self] c in guard let self, !self.cerrado else { return c.cancel() }; c.start(queue: self.cola); self.leerPeticion(c, Data()) }
        o.start(queue: cola)
        cola.async { self.pedir(self.principio) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { decir(false) }
    }

    #if DEBUG
    static var sinDisco = false                                                     // (las pruebas: como si el iPhone se acabara de llenar)
    #endif

    // Lo que cambia de uno a otro (todo, en «cola»)
    func preparar() -> Bool { true }
    /// El primer byte que se pide (nil: sin decir trozo).
    var principio: Int? { nil }
    /// Contesta que sí. false: así no sirve.
    func responde(_ h: HTTPURLResponse, _ desde: Int?) -> Bool { true }
    func llega(_ d: Data) {}
    /// El servidor ha acabado de mandar. true: ya está todo, no es un corte.
    func acabado() -> Bool { false }
    /// La última conexión ha servido de algo: lo que se corte ahora se cuenta desde cero.
    func haCundido(_ desde: Date?) -> Bool { false }
    /// Se ha cortado. false: no hace falta pedirlo ahora.
    func hacePedir() -> Bool { true }
    /// Desde dónde se vuelve a pedir.
    func desdeDonde() -> Int? { nil }
    func alPedir(_ desde: Int?) {}
    func atender(_ c: NWConnection, _ cabecera: String) {}
    func soltar() {}

    // MARK: El servidor

    final func pedir(_ desde: Int?) {
        guard !cerrado, enlace == nil else { return }
        reintento?.cancel(); reintento = nil
        let e = Enlace(turno, cola, de: real.absoluteString), otra = final != nil                            // (si redirige, la próxima vez se va directo: una conexión menos)
        enlace = e; conexiones += 1; llegado = false; alPedir(desde)
        e.alResponder = { [weak self, weak e] h, u in
            guard let self, let e else { return false }
            let tipo = (h.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased()
            if !self.visto, ["mpegurl", "dash+xml"].contains(where: { tipo.contains($0) }) || ["m3u8", "mpd"].contains(u.pathExtension.lowercased()) { self.eraLista(e); return false }
            if u != self.real { self.final = u }
            return self.responde(h, desde)
        }
        e.alLlegar = { [weak self] d in self?.llega(d) }
        e.alAcabar = { [weak self] f in
            guard let self, !self.cerrado else { return }
            self.enlace = nil
            if f.entero && self.acabado() { return }
            if otra && !self.llegado { self.final = nil; return self.pedir(desde) }          // la dirección a la que redirigió ya no vale: desde la de siempre
            self.seCorta((f.causa, f.http))
        }
        e.abrir(final ?? real, desde: desde, tope: visto ? 20 : tope)
    }
    final func eraLista(_ e: Enlace) { enlace = nil; e.cerrar(); decir { $0.esLista?() } }
    /// Lo que manda no es un vídeo (una página, un aviso).
    final func noEsVideo() { enlace?.cerrar(); enlace = nil; seCorta(("no_es_video", 0)) }
    /// Ha llegado vídeo: la conexión es buena.
    final func buena() {
        if !visto { visto = true; decir { $0.alLlegar?() } }
        if llegado { return }
        llegado = true; desdeCuando = Date(); noes = 0
        if cortado { cortado = false; decir { $0.alCorte?(nil) } }
    }
    /// Deja la conexión de ahora y pide otra cosa.
    final func cambiar(a desde: Int?) { enlace?.cerrar(); enlace = nil; pedir(desde) }
    final func dejar() { enlace?.cerrar(); enlace = nil }
    /// Se ha cortado, y en un momento se vuelve a pedir.
    final var esperando: Bool { reintento != nil }

    private func seCorta(_ p: Porque) {
        if !visto { return decir { $0.noAbre?(p) } }
        if !hacePedir() { return }
        if haCundido(desdeCuando) { seguidos = 0 }
        desdeCuando = nil
        // Un «no» justo detrás de otra conexión nuestra no es un corte: aún la está contando
        var t: TimeInterval?
        if p.causa == "rechazada", turno.reciente(margen: 10) { t = Turno.trasNo(noes); noes += 1 }
        if t == nil { t = Turno.trasCorte(seguidos); seguidos += 1 }
        guard let t else { rendido = true; return decir { $0.seRinde?(p) } }
        if !cortado { Registro.apuntar("\(p.http > 0 ? "El servidor contesta \(p.http)" : "El servidor ha cortado o no contesta"): se vuelve a pedir") }
        cortado = true; decir { $0.alCorte?(p) }
        let w = DispatchWorkItem { [weak self] in if let self { self.reintento = nil; self.pedir(self.desdeDonde()) } }
        reintento = w
        cola.asyncAfter(deadline: .now() + t, execute: w)
    }

    /// Se suelta todo ya. (Lo siguiente que se abra espera su turno: Turno.paso.)
    final func cerrar() {
        cola.async {
            guard !self.cerrado else { return }
            self.cerrado = true
            self.oyente?.cancel(); self.oyente = nil; self.reintento?.cancel()
            self.enlace?.cerrar(); self.enlace = nil
            if self.conexiones > 3 { Registro.apuntar("\(self.conexiones) conexiones con el servidor, una detrás de otra") }
            self.soltar()
        }
    }

    // MARK: VLC pide

    private func leerPeticion(_ c: NWConnection, _ antes: Data) {
        c.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] d, _, fin, e in
            guard let self, !self.cerrado, e == nil, let d else { return c.cancel() }
            let todo = antes + d
            guard let r = todo.range(of: Data("\r\n\r\n".utf8)) else { return fin || todo.count > 65536 ? c.cancel() : self.leerPeticion(c, todo) }
            self.atender(c, String(decoding: todo[..<r.lowerBound], as: UTF8.self))
        }
    }
}
