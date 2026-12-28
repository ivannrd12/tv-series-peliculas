/* =============================================================================
   Interfaz.swift — Poner al día la interfaz sin volver a instalar la app.

   iOS no deja que una app se instale a sí misma, pero casi todo Telón (pantallas, datos, deportes…) es
   la web que lleva dentro. Cada versión publica también esa carpeta en un archivo (iphone/interfaz.py):
   se descarga de este repositorio, se comprueba su huella SHA-256 (la da GitHub) y se usa desde entonces.
   Lo que cambia en Swift (reproductor, grabaciones…) sí necesita instalar el .ipa.

   Si la interfaz nueva no llega a arrancar, se vuelve sola a la que trae la app.
   ============================================================================= */
import CryptoKit
import Foundation

enum Interfaz {
    /// La versión de la app instalada (la del .ipa).
    static let propia = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "?"
    /// La que se usa: la de la interfaz descargada, o la de la app.
    private(set) static var version = propia
    /// La carpeta de la descargada (nil: la que trae la app).
    private(set) static var puesta: URL?
    private static let REPO = "https://github.com/ivannrd12/tv-series-peliculas/releases/download/"
    private static let carpeta = Carpetas.datos.appendingPathComponent("interfaz", isDirectory: true)
    private static var memoria: UserDefaults { .standard }
    private static var descarga: URLSessionDownloadTask?, ojo: NSKeyValueObservation?

    /// ¿a es más nueva que b? "3.28" > "3.9"
    static func mayor(_ a: String, _ b: String) -> Bool {
        let n = { (v: String) in v.split(separator: ".").map { Int($0) ?? 0 } }, x = n(a), y = n(b)
        for i in 0..<3 { let p = i < x.count ? x[i] : 0, q = i < y.count ? y[i] : 0; if p != q { return p > q } }
        return false
    }

    /// Antes de cargar la web: cuál toca.
    static func elegir() {
        version = propia; puesta = nil
        guard let v = memoria.string(forKey: "interfaz") else { return }
        let d = carpeta.appendingPathComponent(v, isDirectory: true)
        // Se ha instalado una app igual o más nueva, o falta algo: la suya
        guard mayor(v, propia), FileManager.default.fileExists(atPath: d.appendingPathComponent("index.html").path) else { return quitar() }
        // Dos veces seguidas sin llegar a arrancar: fuera (una puede ser que se cerrara la app enseguida)
        let intentos = memoria.integer(forKey: "interfaz-intentos")
        if intentos >= 2 { Registro.apuntar("La interfaz \(v) no arranca: se usa la de la app"); return quitar() }
        memoria.set(intentos + 1, forKey: "interfaz-intentos")
        version = v; puesta = d
        DispatchQueue.main.asyncAfter(deadline: .now() + 25) {
            guard puesta == d, memoria.integer(forKey: "interfaz-intentos") > 0 else { return }
            Registro.apuntar("La interfaz \(v) no ha llegado a arrancar: se vuelve a la de la app")
            quitar(); PantallaWeb.shared.recargar()
        }
    }
    /// La web dice que ha arrancado bien.
    static func bien() { memoria.removeObject(forKey: "interfaz-intentos") }
    private static func quitar() {
        for k in ["interfaz", "interfaz-intentos"] { memoria.removeObject(forKey: k) }
        try? FileManager.default.removeItem(at: carpeta)
        version = propia; puesta = nil
    }

    // MARK: Descargar y poner

    /// Nativo.actualizar(json {url, sha256, version}) → window.alActualizar(estado, valor): bajando 0–100, instalando, error
    static func actualizar(_ d: [String: Any]) {
        let u = d["url"] as? String ?? "", huella = (d["sha256"] as? String ?? "").lowercased(), v = d["version"] as? String ?? ""
        guard oficial(u), let url = URL(string: u), huella.count == 64, v.range(of: #"^\d+(\.\d+){1,2}$"#, options: .regularExpression) != nil else { return fallo("La descarga no es de la página oficial de la app") }
        guard descarga == nil else { return }
        decir("bajando", "0")
        let t = Red.sesion.downloadTask(with: URLRequest(url: url, timeoutInterval: 60)) { f, r, e in
            let datos = f.flatMap { try? Data(contentsOf: $0) }, codigo = (r as? HTTPURLResponse)?.statusCode ?? 0
            let error = datos == nil || !(200..<300).contains(codigo) ? "No se ha podido descargar\(codigo >= 400 ? " (error \(codigo))" : ""). Comprueba tu conexión" : guardar(datos!, huella, v)
            DispatchQueue.main.async {
                descarga = nil; ojo = nil
                if let error { return fallo(error) }
                memoria.set(v, forKey: "interfaz"); memoria.removeObject(forKey: "interfaz-intentos")
                Registro.apuntar("Interfaz \(v) descargada y comprobada")
                decir("instalando", "")
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { PantallaWeb.shared.recargar() }
            }
        }
        ojo = t.progress.observe(\.fractionCompleted) { p, _ in DispatchQueue.main.async { if descarga != nil { decir("bajando", String(Int(p.fractionCompleted * 100))) } } }
        descarga = t; t.resume()
    }
    static func cancelar() { descarga?.cancel(); descarga = nil; ojo = nil }

    private static func oficial(_ u: String) -> Bool {
        #if DEBUG
        if u.hasPrefix("http://127.0.0.1:") { return true }
        #endif
        return u.hasPrefix(REPO) && !u.contains("..")
    }
    /// Comprueba la huella y la deja en su carpeta. nil si ha ido bien; si no, por qué.
    private static func guardar(_ datos: Data, _ huella: String, _ v: String) -> String? {
        guard SHA256.hash(data: datos).map({ String(format: "%02x", $0) }).joined() == huella else { return "El archivo ha llegado dañado. Vuelve a intentarlo" }
        let mal = "El archivo de esta versión no se entiende. Instala la app entera desde el ordenador"
        guard let claro = try? (datos as NSData).decompressed(using: .zlib) as Data, let j = (try? JSONSerialization.jsonObject(with: claro)) as? [String: Any],
              j["version"] as? String == v, let archivos = j["archivos"] as? [String: String], archivos["index.html"] != nil else { return mal }
        let fm = FileManager.default, destino = carpeta.appendingPathComponent(v, isDirectory: true), paso = carpeta.appendingPathComponent("a-medias", isDirectory: true)
        do {
            if fm.fileExists(atPath: paso.path) { try fm.removeItem(at: paso) }
            for (ruta, b64) in archivos {
                guard !ruta.hasPrefix("/"), !ruta.contains(".."), let d = Data(base64Encoded: b64) else { return mal }
                let f = paso.appendingPathComponent(ruta)
                try fm.createDirectory(at: f.deletingLastPathComponent(), withIntermediateDirectories: true)
                try d.write(to: f)
            }
            if fm.fileExists(atPath: destino.path) { try fm.removeItem(at: destino) }
            try fm.moveItem(at: paso, to: destino)
            for x in try fm.contentsOfDirectory(at: carpeta, includingPropertiesForKeys: nil) where x.lastPathComponent != v && x.lastPathComponent != puesta?.lastPathComponent { try? fm.removeItem(at: x) }
        } catch { return "No se ha podido guardar en el iPhone: \(error.localizedDescription)" }
        return nil
    }
    private static func decir(_ estado: String, _ valor: String) { Web.llamar("alActualizar", estado, valor) }
    private static func fallo(_ t: String) { Registro.apuntar("No se ha puesto al día la interfaz: \(t)"); decir("error", t) }
}
