/* =============================================================================
   Teles.swift — Las teles y ordenadores con Telón en la misma Wi‑Fi (como Descubridor.java).

   Dos caminos a la vez, porque el primero falla en muchas casas:
     · sus anuncios: se anuncian como "_tvsp._tcp" (Bonjour). Hay routers y repetidores que no los
       dejan pasar entre la Wi‑Fi y el cable, o entre la banda de 2,4 y la de 5 GHz;
     · llamando a la puerta: se prueba el puerto de Telón en las 254 direcciones de la red de casa
       (dura unos 3 s) y a la que contesta se le pregunta quién es (/hola).
   Las teles sin la app (DLNA) no se buscan: iOS solo lo deja a apps con un permiso especial de Apple.
   Lo que ha pasado queda apuntado en el registro (Ajustes → Diagnóstico de reproducción).
   ============================================================================= */
import Darwin
import Foundation
import Network

enum Teles {
    static let PUERTO = 8738
    private static var buscador: NWBrowser?, dicho = ""

    /// Nativo.buscarTeles() → window.alEncontrarTeles([{nombre, ip, puerto, id, pc?}]). Si iOS no deja mirar la red de casa (se dijo que no
    /// cuando preguntó, o está apagado en sus Ajustes), además window.alFaltarRedLocal(true).
    static func buscar() {
        buscador?.cancel()
        var sinPermiso = false, teles: [[String: Any]] = [], abiertas: [String] = [], alguien = true, yo: String?
        let b = NWBrowser(for: .bonjourWithTXTRecord(type: "_tvsp._tcp", domain: nil), using: .tcp)
        buscador = b
        b.stateUpdateHandler = { s in if case .waiting(let e) = s, case .dns(let n) = e, Int(n) == -65570 { sinPermiso = true } }          // (kDNSServiceErr_PolicyDenied)
        b.start(queue: .main)
        let todo = DispatchGroup()
        todo.enter()
        barrer { abiertas = $0; alguien = $1; yo = $2; todo.leave() }
        todo.enter()
        DispatchQueue.main.asyncAfter(deadline: .now() + 3.5) {
            for v in b.browseResults {
                guard case .service(let nombre, _, _, _) = v.endpoint else { continue }
                var pc = false, id: String?
                if case .bonjour(let txt) = v.metadata { pc = txt["rol"] == "pc"; id = txt["id"] }
                todo.enter()
                direccion(v.endpoint) { ip, puerto in
                    if let ip { teles.append(["nombre": nombre, "ip": ip, "puerto": puerto].merging(pc ? ["pc": true] : [:]) { $1 }.merging(id.map { ["id": $0] } ?? [:]) { $1 }) }
                    todo.leave()
                }
            }
            b.cancel()
            todo.leave()
        }
        todo.notify(queue: .main) {
            let anunciadas = teles.count, faltan = abiertas.filter { ip in !teles.contains { $0["ip"] as? String == ip } }, otras = DispatchGroup()
            for ip in faltan { otras.enter(); quienEs(ip) { if let t = $0 { teles.append(t) }; otras.leave() } }
            otras.notify(queue: .main) {
                // Ni el router contesta: iOS no deja salir a la red de casa (a veces, al reinstalar una app, lo pierde aunque ponga que sí)
                if teles.isEmpty && !alguien { sinPermiso = true }
                let t = "Aparatos de casa: " + (yo == nil ? "el iPhone no está en una Wi‑Fi" : sinPermiso ? "iOS no deja mirar la red (Ajustes del iPhone, Telón, Red local)"
                    : teles.isEmpty ? "ninguno contesta en \(red(yo!))x" : teles.map { "\($0["nombre"] ?? "") (\($0["ip"] ?? ""))" }.joined(separator: ", ") + (anunciadas < teles.count ? "; \(teles.count - anunciadas) sin anunciarse" : ""))
                if t != dicho { dicho = t; Registro.apuntar(t) }
                Web.llamar("alFaltarRedLocal", sinPermiso); Web.llamar("alEncontrarTeles", teles)
            }
        }
    }
    /// La IP de una tele: se abre una conexión un momento y se mira con quién.
    private static func direccion(_ e: NWEndpoint, _ ok: @escaping (String?, Int) -> Void) {
        let p = NWParameters.tcp
        (p.defaultProtocolStack.internetProtocol as? NWProtocolIP.Options)?.version = .v4
        let c = NWConnection(to: e, using: p)
        var hecho = false
        let fin = { (ip: String?, puerto: Int) in if hecho { return }; hecho = true; c.cancel(); ok(ip, puerto) }
        c.stateUpdateHandler = { s in
            switch s {
            case .ready:
                if case .hostPort(let h, let q)? = c.currentPath?.remoteEndpoint { fin("\(h)".components(separatedBy: "%")[0], Int(q.rawValue)) } else { fin(nil, 0) }
            case .failed, .cancelled: fin(nil, 0)
            default: break
            }
        }
        c.start(queue: .main)
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { fin(nil, 0) }
    }

    #if DEBUG
    private static let yoTambien = true                     // (en el simulador, la tele de mentira está en este mismo Mac)
    #else
    private static let yoTambien = false
    #endif

    // MARK: Llamando a la puerta

    /// "192.168.1.34" → "192.168.1."
    private static func red(_ ip: String) -> String { String(ip[...(ip.lastIndex(of: ".") ?? ip.startIndex)]) }

    /// La dirección del iPhone en la Wi‑Fi (o por cable), o nil si no está en ninguna.
    static func miIP() -> String? {
        var l: UnsafeMutablePointer<ifaddrs>?, r: String?
        guard getifaddrs(&l) == 0 else { return nil }
        defer { freeifaddrs(l) }
        for x in sequence(first: l, next: { $0?.pointee.ifa_next }) {
            guard let i = x?.pointee, let a = i.ifa_addr, a.pointee.sa_family == UInt8(AF_INET), i.ifa_flags & UInt32(IFF_UP) != 0 else { continue }
            let nombre = String(cString: i.ifa_name)
            guard nombre.hasPrefix("en") else { continue }
            var h = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            getnameinfo(a, socklen_t(a.pointee.sa_len), &h, socklen_t(h.count), nil, 0, NI_NUMERICHOST)
            let ip = String(cString: h)
            if ip.isEmpty || ip.hasPrefix("169.254.") { continue }              // (la del cable USB al ordenador)
            if nombre == "en0" { return ip }                                    // la Wi‑Fi
            r = r ?? ip
        }
        return r
    }

    /// ok(las que tienen abierto el puerto de Telón, si ha contestado alguien —aunque sea para decir que no—, mi dirección)
    private static func barrer(_ ok: @escaping ([String], Bool, String?) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async {
            guard let yo = miIP() else { return DispatchQueue.main.async { ok([], true, nil) } }
            let base = red(yo)
            var abiertas: [String] = [], alguien = false
            for tanda in stride(from: 1, to: 255, by: 64) {
                var quedan: [(fd: Int32, ip: String)] = []
                for n in tanda..<min(255, tanda + 64) where yoTambien || "\(base)\(n)" != yo {
                    let ip = "\(base)\(n)", fd = socket(AF_INET, SOCK_STREAM, 0)
                    if fd < 0 { continue }
                    _ = fcntl(fd, F_SETFL, fcntl(fd, F_GETFL, 0) | O_NONBLOCK)
                    var d = sockaddr_in()
                    d.sin_len = UInt8(MemoryLayout<sockaddr_in>.size); d.sin_family = sa_family_t(AF_INET); d.sin_port = in_port_t(PUERTO).bigEndian
                    inet_pton(AF_INET, ip, &d.sin_addr)
                    let r = withUnsafePointer(to: &d) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
                    let error = errno
                    if r != 0 && error == EINPROGRESS { quedan.append((fd, ip)); continue }
                    if r == 0 { abiertas.append(ip) }
                    if r == 0 || error == ECONNREFUSED { alguien = true }
                    close(fd)
                }
                let hasta = Date().addingTimeInterval(0.7)
                while !quedan.isEmpty, hasta > Date() {
                    var f = quedan.map { pollfd(fd: $0.fd, events: Int16(POLLOUT), revents: 0) }
                    if poll(&f, nfds_t(f.count), Int32(max(1, hasta.timeIntervalSinceNow * 1000))) <= 0 { break }
                    var siguen: [(fd: Int32, ip: String)] = []
                    for (k, x) in quedan.enumerated() {
                        if f[k].revents == 0 { siguen.append(x); continue }
                        var error: Int32 = 0, largo = socklen_t(MemoryLayout<Int32>.size)
                        getsockopt(x.fd, SOL_SOCKET, SO_ERROR, &error, &largo)
                        if error == 0 { abiertas.append(x.ip) }
                        if error == 0 || error == ECONNREFUSED { alguien = true }
                        close(x.fd)
                    }
                    quedan = siguen
                }
                for x in quedan { close(x.fd) }
            }
            DispatchQueue.main.async { ok(abiertas, alguien, yo) }
        }
    }
    /// ¿Es Telón? Su nombre, y si es un ordenador.
    private static func quienEs(_ ip: String, _ ok: @escaping ([String: Any]?) -> Void) {
        var q = URLRequest(url: URL(string: "http://\(ip):\(PUERTO)/hola")!, timeoutInterval: 3)
        q.cachePolicy = .reloadIgnoringLocalCacheData
        Red.sesion.dataTask(with: q) { d, _, _ in
            let r = d.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            DispatchQueue.main.async {
                guard let nombre = r?["nombre"] as? String else { return ok(nil) }
                ok(["nombre": nombre, "ip": ip, "puerto": PUERTO].merging(r?["rol"] as? String == "pc" ? ["pc": true] : [:]) { $1 }.merging((r?["id"] as? String).map { ["id": $0] } ?? [:]) { $1 })
            }
        }.resume()
    }
}
