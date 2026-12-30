/* =============================================================================
   Red.swift — Pedir cosas a internet por la web (sin los límites del navegador),
   descargar la lista M3U y mirar qué contesta un servidor. Igual que MainActivity.java
   (pedirWeb, bajarLista) y MiraInicio.java.
   ============================================================================= */
import Foundation

enum Red {
    /// Más grande que esto no es una lista: que no llene el iPhone.
    static let MAXIMO_LISTA: Int64 = 200_000_000
    static let AGENTE = "VLC/3.0.20 LibVLC/3.0.20"          // muchos proveedores IPTV solo contestan a reproductores
    /// Las cadenas (gratis), al revés: algunas no quieren reproductores.
    static let NAVEGADOR = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
    static let sesion: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.httpShouldSetCookies = false
        c.waitsForConnectivity = false
        return URLSession(configuration: c)
    }()

    static func url(_ t: String) -> URL? {
        let t = t.trimmingCharacters(in: .whitespacesAndNewlines)
        return URL(string: t) ?? t.addingPercentEncoding(withAllowedCharacters: .urlFragmentAllowed).flatMap { URL(string: $0) }
    }
    static func peticion(_ t: String, espera: TimeInterval = 20, cabeceras: [String: String] = [:]) -> URLRequest? {
        guard let u = url(t), ["http", "https"].contains(u.scheme?.lowercased() ?? "") else { return nil }
        var r = URLRequest(url: u, timeoutInterval: espera)
        if cabeceras.isEmpty { r.setValue(AGENTE, forHTTPHeaderField: "User-Agent") }
        for (k, v) in cabeceras { r.setValue(v, forHTTPHeaderField: k) }
        return r
    }

    /// Nativo.pedirWebCon(id, url, cabeceras) → window.alRespuestaWeb(id, ok, texto)
    static func pedirWeb(_ id: Any, _ url: String, _ cabeceras: [String: String]) {
        guard let r = peticion(Cuenta.completar(url), cabeceras: cabeceras) else { return Web.llamar("alRespuestaWeb", id, false, "Dirección no válida") }
        sesion.dataTask(with: r) { d, x, e in
            let codigo = (x as? HTTPURLResponse)?.statusCode ?? 0
            // (algunos paneles mandan texto que no es UTF-8 del todo: se lee lo que se pueda)
            let texto = d.map { String(decoding: $0.prefix(10_000_000), as: UTF8.self) } ?? ""
            if let e { Web.llamar("alRespuestaWeb", id, false, frase(e)) } else { Web.llamar("alRespuestaWeb", id, (200..<300).contains(codigo), texto) }
        }.resume()
    }

    /// Nativo.mandarWeb(id, url, texto): dejar un texto en una dirección https (web/js/datos/informes.js) → window.alRespuestaWeb(id, ok, texto)
    static func mandarWeb(_ id: Any, _ url: String, _ texto: String) {
        guard url.hasPrefix("https://"), var r = peticion(url, espera: 15, cabeceras: ["User-Agent": "Telon/\(Puente.version)", "Content-Type": "text/plain; charset=utf-8"]) else { return Web.llamar("alRespuestaWeb", id, false, "Dirección no válida") }
        r.httpMethod = "POST"; r.httpBody = Data(texto.utf8)
        sesion.dataTask(with: r) { _, x, e in
            let codigo = (x as? HTTPURLResponse)?.statusCode ?? 0
            Web.llamar("alRespuestaWeb", id, e == nil && (200..<300).contains(codigo), e.map(frase) ?? "HTTP \(codigo)")
        }.resume()
    }

    static func frase(_ e: Error) -> String {
        switch (e as? URLError)?.code {
        case .timedOut: return "El servidor ha tardado demasiado"
        case .cannotFindHost, .dnsLookupFailed: return "No se encuentra ese servidor"
        case .notConnectedToInternet, .dataNotAllowed: return "No hay conexión a internet"
        case .cannotConnectToHost: return "El servidor no contesta"
        case .networkConnectionLost: return "Se ha cortado la conexión"
        default: return e.localizedDescription
        }
    }

    /// Nativo.bajarLista(url) → se guarda en la carpeta de la app y avisa con window.alListaBajada(ok, error)
    static func bajarLista(_ url: String) {
        let fin = { (bien: Bool, error: String) in
            Registro.apuntar(bien ? "Lista descargada" : "No se pudo descargar la lista: \(error)")
            Web.llamar("alListaBajada", bien, error)
        }
        guard let r = peticion(Cuenta.completar(url), espera: 60) else { return fin(false, "La dirección no es válida") }
        var mirando: NSKeyValueObservation?, larga = false
        let bajada = sesion.downloadTask(with: r) { f, x, e in
            mirando?.invalidate()
            if larga { return fin(false, "Eso es demasiado grande para ser una lista") }
            if let e { return fin(false, (e as? URLError)?.code == .timedOut ? "La descarga ha tardado demasiado" : frase(e)) }
            let codigo = (x as? HTTPURLResponse)?.statusCode ?? 0
            if codigo == 401 || codigo == 403 { return fin(false, "El servidor no deja descargar la lista (usuario o contraseña incorrectos, o cuenta caducada)") }
            guard (200..<300).contains(codigo), let f else { return fin(false, "El servidor de la lista respondió con un error (\(codigo))") }
            let largo = (try? FileManager.default.attributesOfItem(atPath: f.path)[.size] as? Int) ?? 0
            if largo < 10 { return fin(false, "La lista está vacía") }
            do {
                try? FileManager.default.removeItem(at: Carpetas.lista)
                try FileManager.default.moveItem(at: f, to: Carpetas.lista)
                fin(true, "")
            } catch { fin(false, "No hay sitio en el iPhone para la lista") }
        }
        mirando = bajada.observe(\.countOfBytesReceived) { t, _ in if t.countOfBytesReceived > MAXIMO_LISTA && !larga { larga = true; t.cancel() } }
        bajada.resume()
    }
    /// Ya leída la lista: borrarla (lleva el usuario y la contraseña dentro).
    static func borrarListaLeida() { try? FileManager.default.removeItem(at: Carpetas.lista) }
}

/// Qué contesta un servidor cuando se le pide un vídeo, sin abrir el reproductor: solo el principio, siguiendo a mano las redirecciones
/// para saber qué servidor lo manda de verdad. Lo entiende (y tapa los nombres) web/js/datos/comprobar.js.
final class MiraInicio: NSObject, URLSessionDataDelegate {
    private struct Respuesta { var http = 0, va: String?, tipo = "", largo = 0, rango = false, cuerpo = Data() }
    private let bytes: Int, fin: (Respuesta?, Error?) -> Void
    private var r = Respuesta(), acabado = false, sesion: URLSession!

    private init(_ u: URL, _ bytes: Int, _ fin: @escaping (Respuesta?, Error?) -> Void) {
        self.bytes = bytes; self.fin = fin
        super.init()
        let c = URLSessionConfiguration.ephemeral; c.timeoutIntervalForRequest = 12; c.timeoutIntervalForResource = 25
        sesion = URLSession(configuration: c, delegate: self, delegateQueue: nil)
        var p = URLRequest(url: u)
        p.setValue(Red.AGENTE, forHTTPHeaderField: "User-Agent")
        p.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        p.setValue("bytes=0-\(bytes - 1)", forHTTPHeaderField: "Range")
        sesion.dataTask(with: p).resume()
    }
    private func acabar(_ e: Error?) { if acabado { return }; acabado = true; sesion.invalidateAndCancel(); fin(e == nil || !r.cuerpo.isEmpty ? r : nil, e) }
    func urlSession(_ s: URLSession, task: URLSessionTask, willPerformHTTPRedirection h: HTTPURLResponse, newRequest q: URLRequest, completionHandler ok: @escaping (URLRequest?) -> Void) {
        r.http = h.statusCode; r.va = q.url?.absoluteString
        ok(nil); acabar(nil)
    }
    func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive x: URLResponse, completionHandler ok: @escaping (URLSession.ResponseDisposition) -> Void) {
        if let h = x as? HTTPURLResponse {
            r.http = h.statusCode; r.tipo = h.value(forHTTPHeaderField: "Content-Type") ?? ""; r.rango = h.statusCode == 206
            let total = h.value(forHTTPHeaderField: "Content-Range")?.split(separator: "/").last.flatMap { Int($0) }
            r.largo = total ?? Int(h.value(forHTTPHeaderField: "Content-Length") ?? "") ?? 0
        }
        ok(.allow)
    }
    func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive d: Data) { r.cuerpo.append(d); if r.cuerpo.count >= bytes { r.cuerpo = r.cuerpo.prefix(bytes); acabar(nil) } }
    func urlSession(_ s: URLSession, task: URLSessionTask, didCompleteWithError e: Error?) { acabar(e) }

    static func error(_ e: Error) -> String {
        switch (e as? URLError)?.code {
        case .cannotFindHost, .dnsLookupFailed: return "dns"
        case .timedOut: return "tiempo"
        case .secureConnectionFailed, .serverCertificateUntrusted, .serverCertificateHasBadDate, .serverCertificateNotYetValid, .serverCertificateHasUnknownRoot, .clientCertificateRejected: return "certificado"
        case .cannotConnectToHost: return "rechaza"
        case .networkConnectionLost, .badServerResponse, .cannotParseResponse: return "corta"
        default: return "red"
        }
    }

    /// { saltos: [{ http, a }], http, tipo, largo, rango, ms, b64, error }
    static func mirar(_ url: String, _ bytes: Int, _ ok: @escaping ([String: Any]) -> Void) {
        let t0 = Date()
        var saltos: [[String: Any]] = []
        func acabar(_ x: [String: Any]) { Turno.mia.cerrando(x["b64"] != nil); Turno.mia.cerrada(); var x = x; x["saltos"] = saltos; x["ms"] = Int(Date().timeIntervalSince(t0) * 1000); ok(x) }
        func paso(_ u: URL, _ n: Int) {
            let puerto = u.port ?? (u.scheme == "https" ? 443 : 80)
            _ = MiraInicio(u, bytes) { r, e in
                saltos.append(["http": r?.http ?? 0, "a": "\(u.scheme ?? "http")://\(u.host ?? ""):\(puerto)"])
                guard let r else { return acabar(["error": error(e!)]) }
                if let va = r.va, let v = URL(string: va, relativeTo: u)?.absoluteURL { return n < 10 ? paso(v, n + 1) : acabar(["error": "corta"]) }
                acabar(["http": r.http, "tipo": r.tipo, "largo": r.largo, "rango": r.rango, "b64": r.cuerpo.base64EncodedString()])
            }
        }
        guard let u = Red.url(url), u.scheme?.hasPrefix("http") == true else { return ok(["saltos": [], "error": "red", "ms": 0]) }
        Turno.mia.paso(en: .global(qos: .userInitiated), { true }) { paso(u, 1) }
    }
}
