/* =============================================================================
   Teles.swift — Las teles y ordenadores con Telón en la misma Wi‑Fi (como Descubridor.java).
   Se anuncian como "_tvsp._tcp". Las teles sin la app (DLNA) no se buscan: iOS solo lo deja a
   apps con un permiso especial de Apple.
   ============================================================================= */
import Foundation
import Network

enum Teles {
    private static var buscador: NWBrowser?

    /// Nativo.buscarTeles() → window.alEncontrarTeles([{nombre, ip, puerto, pc?}]). Si iOS no deja mirar la red de casa (se dijo que no
    /// cuando preguntó, o está apagado en sus Ajustes), además window.alFaltarRedLocal(true).
    static func buscar() {
        buscador?.cancel()
        var sinPermiso = false
        let b = NWBrowser(for: .bonjourWithTXTRecord(type: "_tvsp._tcp", domain: nil), using: .tcp)
        buscador = b
        b.stateUpdateHandler = { s in if case .waiting(let e) = s, case .dns(let n) = e, Int(n) == -65570 { sinPermiso = true } }          // (kDNSServiceErr_PolicyDenied)
        b.start(queue: .main)
        DispatchQueue.main.asyncAfter(deadline: .now() + 3.5) {
            let vistas = Array(b.browseResults)
            b.cancel()
            let grupo = DispatchGroup()
            var teles: [[String: Any]] = []
            for v in vistas {
                guard case .service(let nombre, _, _, _) = v.endpoint else { continue }
                var pc = false
                if case .bonjour(let txt) = v.metadata { pc = txt["rol"] == "pc" }
                grupo.enter()
                direccion(v.endpoint) { ip, puerto in
                    if let ip { teles.append(["nombre": nombre, "ip": ip, "puerto": puerto].merging(pc ? ["pc": true] : [:]) { $1 }) }
                    grupo.leave()
                }
            }
            grupo.notify(queue: .main) { Web.llamar("alFaltarRedLocal", sinPermiso); Web.llamar("alEncontrarTeles", teles) }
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
}
