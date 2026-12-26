/* =============================================================================
   Diagnostico.swift — «¿Por qué se corta?» (como DiagnosticoCortes.java).
   Mide de verdad cada tramo: internet (bajando 3 MB de Cloudflare), el servidor del proveedor
   y lo que llega del canal frente a lo que necesita. (La señal del Wi‑Fi iOS no la dice.)
   ============================================================================= */
import Foundation
import Network

enum Diagnostico {
    private static func mb(_ v: Double) -> String { String(format: v >= 10 ? "%.0f" : "%.1f", v).replacingOccurrences(of: ".", with: ",") }

    static func analizar(url: String, recibe: Double, necesita: Double, reconexiones: Int, seVe: Bool, _ ok: @escaping (String, [String]) -> Void) {
        let u = Red.url(url), host = u?.host ?? "", grupo = DispatchGroup()
        var mbps = -1.0, ms = -1, codigo = 0, tipo = "Conectado a la red"

        // Por dónde sale el iPhone
        let m = NWPathMonitor()
        grupo.enter()
        var visto = false
        m.pathUpdateHandler = { p in
            if visto { return }; visto = true
            tipo = p.status != .satisfied ? "" : p.usesInterfaceType(.wifi) ? "Conectado por Wi‑Fi" : p.usesInterfaceType(.cellular) ? "Conectado con los datos del móvil" : "Conectado a la red"
            m.cancel(); grupo.leave()
        }
        m.start(queue: .global())

        grupo.enter()
        let t0 = Date()
        var q = URLRequest(url: URL(string: "https://speed.cloudflare.com/__down?bytes=3000000")!, timeoutInterval: 8)
        q.cachePolicy = .reloadIgnoringLocalCacheData
        Red.sesion.dataTask(with: q) { d, _, _ in if let d, d.count > 1000 { mbps = Double(d.count) * 8 / 1e6 / max(0.2, Date().timeIntervalSince(t0)) }; grupo.leave() }.resume()

        // El servidor del proveedor: cuánto tarda en contestar, sin pedir el vídeo (gastaría la conexión)
        if let u, !host.isEmpty {
            grupo.enter()
            let t1 = Date(), c = NWConnection(host: .init(host), port: .init(rawValue: UInt16(u.port ?? (u.scheme == "https" ? 443 : 80)))!, using: .tcp)
            var hecho = false
            let fin = { (v: Int) in if hecho { return }; hecho = true; ms = v; c.cancel(); grupo.leave() }
            c.stateUpdateHandler = { if case .ready = $0 { fin(Int(Date().timeIntervalSince(t1) * 1000)) } else if case .failed = $0 { fin(-1) } }
            c.start(queue: .main)
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) { fin(-1) }
        }
        // ¿Acepta la cuenta? (http://servidor/live/usuario/clave/123.ts)
        let partes = (u?.path ?? "").split(separator: "/").map(String.init), sin = partes.first == "live" ? Array(partes.dropFirst()) : partes
        if let u, sin.count >= 3, Int(sin[2].split(separator: ".")[0]) != nil, var c = URLComponents(url: u, resolvingAgainstBaseURL: false) {
            c.path = "/player_api.php"; c.queryItems = [URLQueryItem(name: "username", value: sin[0]), URLQueryItem(name: "password", value: sin[1])]
            if let d = c.string, let p = Red.peticion(d, espera: 6) { grupo.enter(); Red.sesion.dataTask(with: p) { _, x, _ in codigo = (x as? HTTPURLResponse)?.statusCode ?? 0; grupo.leave() }.resume() }
        }

        grupo.notify(queue: .main) {
            let hayRed = !tipo.isEmpty, corto = seVe && recibe > 0 && necesita > 0 && recibe < necesita * 0.9, servidor = "el servidor del proveedor" + (host.isEmpty ? "" : " (\(host))")
            var l = [hayRed ? "✓ \(tipo)" : "✗ Sin conexión a ninguna red"]
            l.append(mbps < 0 ? (ms < 0 ? "✗ Internet no responde" : "· No se ha podido medir la velocidad de internet") : "\(mbps < 8 ? "✗" : "✓") Internet: \(mb(mbps)) Mb/s")
            l.append(ms < 0 ? "✗ El servidor del proveedor no responde" : "\(ms > 800 || codigo >= 400 ? "✗" : "✓") Servidor del proveedor: responde en \(ms) ms" + (codigo >= 400 ? " pero rechaza la cuenta (error \(codigo))" : ""))
            if seVe && recibe > 0 { l.append("\(corto ? "✗" : "✓") Este canal llega a \(mb(recibe / 1e6)) Mb/s" + (necesita > 0 ? " · necesita \(mb(necesita / 1e6))" : "")) }
            if reconexiones > 0 { l.append("· Se ha tenido que reconectar \(reconexiones) \(reconexiones == 1 ? "vez" : "veces")") }
            // De lo más cercano a casa a lo más lejano
            let c = !hayRed ? "El iPhone no tiene conexión. Revisa el Wi‑Fi o los datos."
                : mbps < 0 && ms < 0 ? "No hay salida a internet. Revisa el router."
                : mbps >= 0 && mbps < 8 ? "Tu conexión a internet va lenta ahora mismo (\(mb(mbps)) Mb/s). Acércate al router, o puede que otro aparato de casa esté descargando."
                : ms < 0 ? "Tu internet va bien, pero \(servidor) no responde. Es cosa del proveedor: espera unos minutos."
                : [401, 403, 404].contains(codigo) ? "Tu internet va bien, pero \(servidor) rechaza la cuenta. Puede que otro aparato la esté usando o que haya caducado."
                : corto ? "Tu internet va bien\(mbps > 0 ? " (\(mb(mbps)) Mb/s)" : ""), pero el proveedor solo está enviando este canal a \(mb(recibe / 1e6)) Mb/s y necesita \(mb(necesita / 1e6)). Suele pasar en partidos importantes."
                : ms > 800 ? "Tu internet va bien, pero \(servidor) tarda mucho en responder (\(ms) ms): está saturado."
                : reconexiones >= 3 ? "Tu red y el proveedor van bien, pero este canal se ha cortado \(reconexiones) veces. Parece cosa de este canal: prueba otro."
                : "Ahora mismo todo va bien (red, internet y proveedor). El corte fue momentáneo o es cosa de este canal."
            Registro.apuntar("Diagnóstico de corte: \(c)")
            ok(c, l)
        }
    }
}
