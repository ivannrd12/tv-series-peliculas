/* =============================================================================
   Descargas.swift — Pelis y capítulos para verlos sin conexión (como Descargas.java).
   Las baja iOS por su cuenta: siguen aunque la app se cierre o se bloquee el móvil. De una en
   una; si se corta, sigue por donde iba. Mientras se ve algo con la cuenta esperan (suele
   permitir una sola conexión). Se guardan en Archivos → En mi iPhone → Telón.
   ============================================================================= */
import Foundation
import UserNotifications

final class Descargas: NSObject, URLSessionDownloadDelegate {
    static let shared = Descargas()
    /// clave → {clave, titulo, sub, url, otras, ext, imagen, archivo (nombre), estado (cola | bajando | parada | lista | error), motivo, hecho, total, t, foto, intentos, esperar}
    private var lista: [String: [String: Any]] = [:]
    private var bajando: String?, tarea: URLSessionDownloadTask?, viendo = false, llega = -1, ultimoGuardado = Date.distantPast
    var alAcabarEnSegundoPlano: (() -> Void)?
    private let archivoLista = Carpetas.datos.appendingPathComponent("descargas.json")
    private lazy var sesion: URLSession = {
        let c = URLSessionConfiguration.background(withIdentifier: "es.ivan.tvsp.descargas")
        c.isDiscretionary = false
        c.sessionSendsLaunchEvents = true
        c.httpMaximumConnectionsPerHost = 1
        c.timeoutIntervalForRequest = 60
        return URLSession(configuration: c, delegate: self, delegateQueue: .main)
    }()

    func empezar() {
        lista = (try? Data(contentsOf: archivoLista)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: [String: Any]] } ?? [:]
        // Lo que iOS estuviera bajando mientras la app no estaba
        sesion.getAllTasks { ts in
            DispatchQueue.main.async {
                for t in ts {
                    if self.bajando == nil, t.state == .running, let k = t.taskDescription, self.lista[k] != nil, let d = t as? URLSessionDownloadTask { self.bajando = k; self.tarea = d; self.poner(k, ["estado": "bajando"]) } else if t !== self.tarea { t.cancel() }
                }
                self.siguiente()
            }
        }
    }
    private func guardar() { ultimoGuardado = Date(); if let d = try? JSONSerialization.data(withJSONObject: lista) { try? d.write(to: archivoLista, options: .atomic) } }
    private func poner(_ k: String, _ c: [String: Any]) { guard lista[k] != nil else { return }; lista[k]!.merge(c) { $1 }; guardar() }
    private func t(_ d: [String: Any], _ k: String) -> String { d[k] as? String ?? "" }
    private func ruta(_ d: [String: Any]) -> URL { Carpetas.videos.appendingPathComponent(t(d, "archivo")) }
    private func aMedias(_ k: String) -> URL { Carpetas.datos.appendingPathComponent("medias-\(Self.huella(k))") }
    private static func huella(_ k: String) -> String { String(format: "%016llx", k.utf8.reduce(UInt64(0xcbf29ce484222325)) { ($0 ^ UInt64($1)) &* 0x100000001b3 }) }

    // MARK: Lo que pide la web

    /// Nativo.descargar(json): {clave, titulo, sub, url, otras, ext, imagen}. La cuenta ({U}, {P}) se pone al bajarla, no se guarda.
    func descargar(_ d: [String: Any]) {
        guard let k = d["clave"] as? String else { return }
        let antes = lista[k]
        if let a = antes, t(a, "estado") != "error", t(a, "estado") != "lista" || !descargada(k).isEmpty { return }
        var n = d
        let ext = t(d, "ext").isEmpty ? "mp4" : t(d, "ext").lowercased()
        let base = String((t(d, "titulo") + (t(d, "sub").isEmpty ? "" : " - " + t(d, "sub"))).replacingOccurrences(of: "[\\\\/:*?\"<>|\\n]+", with: " ", options: .regularExpression).trimmingCharacters(in: CharacterSet(charactersIn: " .")).prefix(100))
        // Dos títulos que se llaman igual, cada uno en su archivo
        var archivo = antes.map { t($0, "archivo") } ?? "", i = 1
        while archivo.isEmpty {
            let a = "\(base.isEmpty ? "Vídeo" : base)\(i > 1 ? " (\(i))" : "").\(ext)"
            if !FileManager.default.fileExists(atPath: Carpetas.videos.appendingPathComponent(a).path), !lista.values.contains(where: { t($0, "archivo") == a }) { archivo = a } else { i += 1 }
        }
        n.merge(["archivo": archivo, "estado": "cola", "motivo": "", "hecho": antes?["hecho"] ?? 0, "total": antes?["total"] ?? 0, "intentos": 0, "esperar": 0.0,
                 "t": antes?["t"] ?? Date().timeIntervalSince1970 * 1000, "foto": antes?["foto"] ?? ""]) { $1 }
        lista[k] = n
        if ["m3u8", "mpd"].contains(ext) { poner(k, ["estado": "error", "motivo": "Este vídeo no se puede descargar"]) }
        guardar(); guardarFoto(k)
        Avisos.shared.pedirPermiso()
        siguiente()
    }
    /// [{clave, titulo, sub, imagen, foto, estado (lista | bajando | pausada | error), motivo, progreso, mb, t}]
    func paraLaWeb() -> String {
        Json.texto(lista.values.map { d -> [String: Any] in
            let k = t(d, "clave"), hecho = (d["hecho"] as? NSNumber)?.doubleValue ?? 0, total = (d["total"] as? NSNumber)?.doubleValue ?? 0
            var estado = t(d, "estado"), motivo = t(d, "motivo")
            switch estado {
            case "lista": if descargada(k).isEmpty { estado = "error"; motivo = "El archivo ya no está en el iPhone" }
            case "parada": estado = "pausada"; motivo = "mano"
            case "cola", "bajando":
                motivo = bajando == k ? "" : viendo ? "ver" : (d["esperar"] as? Double ?? 0) > Date().timeIntervalSince1970 ? "corte" : "cola"
                estado = motivo.isEmpty ? "bajando" : "pausada"
            default: break
            }
            return ["clave": k, "titulo": t(d, "titulo"), "sub": t(d, "sub"), "imagen": t(d, "imagen"), "foto": t(d, "foto").isEmpty ? "" : "/datos/caratulas/" + t(d, "foto"),
                    "estado": estado, "motivo": motivo, "progreso": total > 0 ? hecho / total : 0, "mb": Int(max(total, hecho) / 1_048_576), "t": d["t"] ?? 0]
        })
    }
    func descargada(_ k: String) -> String {
        guard let d = lista[k], t(d, "estado") == "lista", FileManager.default.fileExists(atPath: ruta(d).path) else { return "" }
        return ruta(d).path
    }
    func pausar(_ k: String, _ si: Bool) {
        guard lista[k] != nil, descargada(k).isEmpty else { return }
        poner(k, ["estado": si ? "parada" : "cola", "motivo": "", "intentos": 0, "esperar": 0.0])
        if si { if bajando == k { parar() } } else { siguiente() }
    }
    func borrar(_ k: String) {
        guard let d = lista[k] else { return }
        lista[k] = nil
        if bajando == k { bajando = nil; tarea?.cancel(); tarea = nil }
        try? FileManager.default.removeItem(at: ruta(d))
        try? FileManager.default.removeItem(at: aMedias(k))
        if !t(d, "foto").isEmpty { try? FileManager.default.removeItem(at: Carpetas.caratulas.appendingPathComponent(t(d, "foto"))) }
        guardar(); siguiente()
    }
    /// Mientras se ve algo de la cuenta, esperan.
    func esperar(_ si: Bool) {
        guard si != viendo else { return }
        viendo = si
        if si { if bajando != nil { parar() } } else { DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { self.siguiente() } }
    }

    // MARK: Bajar

    /// Para la que esté bajando, guardando lo que ya hay para seguir luego por ahí.
    private func parar() {
        guard let k = bajando, let x = tarea else { return }
        bajando = nil; tarea = nil
        if t(lista[k] ?? [:], "estado") == "bajando" { poner(k, ["estado": "cola"]) }
        let f = aMedias(k)
        Turno.mia.cerrando(llega == x.taskIdentifier)
        x.cancel { d in if let d { try? d.write(to: f, options: .atomic) }; DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { Turno.mia.cerrada() } }
    }
    private func siguiente() {
        guard bajando == nil, !viendo else { return }
        let ahora = Date().timeIntervalSince1970, cola = lista.values.filter { ["cola", "bajando"].contains(t($0, "estado")) }
        guard let d = cola.filter({ ($0["esperar"] as? Double ?? 0) <= ahora }).min(by: { ($0["t"] as? Double ?? 0) < ($1["t"] as? Double ?? 0) }) else {
            // Todas están esperando su turno tras un corte
            if let p = cola.compactMap({ $0["esperar"] as? Double }).min() { DispatchQueue.main.asyncAfter(deadline: .now() + max(0.5, p - ahora)) { self.siguiente() } }
            return
        }
        let k = t(d, "clave")
        let x: URLSessionDownloadTask
        if let r = try? Data(contentsOf: aMedias(k)), !r.isEmpty { x = sesion.downloadTask(withResumeData: r); try? FileManager.default.removeItem(at: aMedias(k)) }
        else {
            guard let p = Red.peticion(Cuenta.completar(t(d, "url")), espera: 60) else { return poner(k, ["estado": "error", "motivo": "La dirección no es válida"]) }
            x = sesion.downloadTask(with: p)
        }
        x.taskDescription = k
        bajando = k; tarea = x
        poner(k, ["estado": "bajando", "motivo": ""])
        Turno.mia.paso(en: .main, { self.tarea === x }) { x.resume() }
    }

    func urlSession(_ s: URLSession, downloadTask x: URLSessionDownloadTask, didWriteData b: Int64, totalBytesWritten hecho: Int64, totalBytesExpectedToWrite total: Int64) {
        guard let k = x.taskDescription, lista[k] != nil, bajando == k else { return }
        if llega != x.taskIdentifier { llega = x.taskIdentifier; Turno.mia.dicho("", k) }
        lista[k]!["hecho"] = hecho; if total > 0 { lista[k]!["total"] = total }; lista[k]!["intentos"] = 0
        if total > 0, hecho < 20_000_000, let libre = try? Carpetas.videos.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage, libre > 0, libre < total - hecho + 200_000_000 {
            bajando = nil; tarea = nil; x.cancel()
            fallar(k, "No queda sitio en el iPhone"); return siguiente()
        }
        if Date().timeIntervalSince(ultimoGuardado) > 3 { guardar() }
    }
    func urlSession(_ s: URLSession, downloadTask x: URLSessionDownloadTask, didResumeAtOffset o: Int64, expectedTotalBytes total: Int64) {
        guard let k = x.taskDescription, lista[k] != nil else { return }
        lista[k]!["hecho"] = o; if total > 0 { lista[k]!["total"] = total }
    }
    func urlSession(_ s: URLSession, downloadTask x: URLSessionDownloadTask, didFinishDownloadingTo f: URL) {
        guard let k = x.taskDescription, let d = lista[k] else { return }
        let codigo = (x.response as? HTTPURLResponse)?.statusCode ?? 0, tipo = (x.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Type")?.lowercased() ?? ""
        let largo = ((try? FileManager.default.attributesOfItem(atPath: f.path)[.size]) as? NSNumber)?.int64Value ?? 0
        // Un panel que no quiere darlo contesta con una página o con unas letras
        guard (200..<300).contains(codigo), largo > 50_000, !tipo.hasPrefix("text/html") else { lista[k]!["mal"] = codigo; return }
        var a = ruta(d)
        do {
            try? FileManager.default.removeItem(at: a)
            try FileManager.default.moveItem(at: f, to: a)
            var v = URLResourceValues(); v.isExcludedFromBackup = true; try? a.setResourceValues(v)
            poner(k, ["estado": "lista", "motivo": "", "hecho": largo, "total": largo])
            Registro.apuntar("Descarga terminada: \(t(d, "titulo"))")
            Avisos.shared.decir("Descarga terminada", [t(d, "titulo"), t(d, "sub")].filter { !$0.isEmpty }.joined(separator: ", "))
        } catch { fallar(k, "No queda sitio en el iPhone") }
    }
    func urlSession(_ s: URLSession, task x: URLSessionTask, didCompleteWithError e: Error?) {
        guard let k = x.taskDescription else { return }
        let mia = bajando == k && tarea?.taskIdentifier == x.taskIdentifier
        if mia { bajando = nil; tarea = nil; Turno.mia.cerrando(llega == x.taskIdentifier); Turno.mia.cerrada() }
        guard let d = lista[k] else { return siguiente() }
        if ["lista", "error", "parada"].contains(t(d, "estado")) { return siguiente() }
        if let e, (e as NSError).code == NSURLErrorCancelled { return siguiente() }           // la hemos parado nosotros
        // Cortada: a la cola, esperando un poco más cada vez. Si aún no había bajado nada, en otro servidor de la cuenta
        if let r = (e as NSError?)?.userInfo[NSURLSessionDownloadTaskResumeData] as? Data { try? r.write(to: aMedias(k), options: .atomic) }
        if let c = d["mal"] as? Int, c >= 400 { Turno.mia.dicho(Turno.causa(c), k); lista[k]!["mal"] = nil }
        let n = (d["intentos"] as? Int ?? 0) + 1
        var c: [String: Any] = ["estado": "cola", "intentos": n, "esperar": Date().timeIntervalSince1970 + min(60, 3 * Double(n))]
        if e == nil || ((d["hecho"] as? NSNumber)?.int64Value ?? 0) == 0, var otras = d["otras"] as? [String], !otras.isEmpty { otras.append(t(d, "url")); c["url"] = otras.removeFirst(); c["otras"] = otras }
        Registro.apuntar("Descarga cortada (\(t(d, "titulo"))): \(e.map(Red.frase) ?? "el servidor contestó \(d["mal"] ?? 0)")")
        poner(k, c)
        if n > 12 { fallar(k, "No se ha podido descargar") }
        siguiente()
    }
    private func fallar(_ k: String, _ m: String) {
        poner(k, ["estado": "error", "motivo": m])
        Avisos.shared.decir("No se ha podido descargar", t(lista[k] ?? [:], "titulo") + ": " + m)
    }
    func urlSessionDidFinishEvents(forBackgroundURLSession s: URLSession) { alAcabarEnSegundoPlano?(); alAcabarEnSegundoPlano = nil }

    /// Las carátulas de lo descargado, para verlas sin internet.
    private func guardarFoto(_ k: String) {
        guard let d = lista[k], t(d, "foto").isEmpty, let p = Red.peticion(t(d, "imagen"), espera: 12) else { return }
        Red.sesion.dataTask(with: p) { b, x, _ in
            guard let b, (500..<4_000_000).contains(b.count), (x as? HTTPURLResponse)?.statusCode == 200 else { return }
            let n = Self.huella(k) + ".jpg"
            try? b.write(to: Carpetas.caratulas.appendingPathComponent(n), options: .atomic)
            DispatchQueue.main.async { self.poner(k, ["foto": n]) }
        }.resume()
    }
}
