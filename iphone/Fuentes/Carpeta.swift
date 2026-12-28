/* =============================================================================
   Carpeta.swift — «Tus vídeos»: una carpeta del iPhone, de iCloud o de un disco, como películas y series.
   Se elige con la app Archivos y iOS da permiso para siempre (un «marcador»). La web guarda cada vídeo como
   "carpeta:<id>/<ruta>": dónde está de verdad se mira al ponerlo, porque iOS lo cambia de sitio al actualizar la app.
   ============================================================================= */
import UIKit
import UniformTypeIdentifiers

final class Carpeta: NSObject, UIDocumentPickerDelegate {
    private static var abierta: Carpeta?, sitios: [String: URL] = [:]
    private static let VIDEOS: Set<String> = ["mkv", "mp4", "m4v", "avi", "mov", "ts", "m2ts", "mpg", "mpeg", "wmv", "webm", "flv", "3gp", "ogv", "divx"]
    private static var marcadores: [String: Data] {
        get { UserDefaults.standard.dictionary(forKey: "carpetas") as? [String: Data] ?? [:] }
        set { UserDefaults.standard.set(newValue, forKey: "carpetas") }
    }

    /// Nativo.elegirCarpeta() → window.alElegirCarpeta({id, nombre} | null)
    static func elegir() {
        let c = Carpeta(), v = UIDocumentPickerViewController(forOpeningContentTypes: [.folder])
        abierta = c; v.delegate = c; v.directoryURL = Carpetas.videos
        PantallaWeb.shared.encima.present(v, animated: true)
    }
    func documentPicker(_ c: UIDocumentPickerViewController, didPickDocumentsAt l: [URL]) {
        Self.abierta = nil
        guard let u = l.first else { return Web.llamar("alElegirCarpeta", NSNull()) }
        let mio = u.startAccessingSecurityScopedResource()
        guard let m = try? u.bookmarkData() else { if mio { u.stopAccessingSecurityScopedResource() }; return Web.llamar("alElegirCarpeta", NSNull()) }
        let id = Self.marcadores.keys.first { Self.sitio($0)?.standardizedFileURL == u.standardizedFileURL } ?? "c\(Int(Date().timeIntervalSince1970))"
        Self.marcadores[id] = m; Self.sitios[id] = u
        Web.llamar("alElegirCarpeta", ["id": id, "nombre": u.standardizedFileURL == Carpetas.videos.standardizedFileURL ? "Telón (este iPhone)" : u.lastPathComponent])
    }
    func documentPickerWasCancelled(_ c: UIDocumentPickerViewController) { Self.abierta = nil; Web.llamar("alElegirCarpeta", NSNull()) }

    private static func sitio(_ id: String) -> URL? {
        if let u = sitios[id] { return u }
        var vieja = false
        guard let m = marcadores[id], let u = try? URL(resolvingBookmarkData: m, bookmarkDataIsStale: &vieja) else { return nil }
        _ = u.startAccessingSecurityScopedResource()                                // (hasta que se cierre la app)
        if vieja, let n = try? u.bookmarkData() { marcadores[id] = n }
        sitios[id] = u
        return u
    }
    /// Nativo.videosDeCarpeta(id) → window.alVideosDeCarpeta(id, [{n: nombre, r: subcarpeta, u: dirección}] | null)
    static func videos(_ id: String) {
        guard let base = sitio(id) else { return Web.llamar("alVideosDeCarpeta", id, NSNull()) }
        DispatchQueue.global(qos: .userInitiated).async {
            var l: [[String: Any]] = []
            let raiz = base.resolvingSymlinksInPath().path + "/"
            let e = FileManager.default.enumerator(at: base, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles, .skipsPackageDescendants])
            while let f = e?.nextObject() as? URL, l.count < 5000 {
                guard VIDEOS.contains(f.pathExtension.lowercased()) else { continue }
                let r = f.resolvingSymlinksInPath().path.replacingOccurrences(of: raiz, with: "")
                if r.hasPrefix("Grabaciones/") { continue }                         // (ya salen en «Descargas y grabaciones»)
                l.append(["n": f.lastPathComponent, "r": r.split(separator: "/").dropLast().joined(separator: "/"), "u": "carpeta:\(id)/\(r)"])
            }
            Web.llamar("alVideosDeCarpeta", id, l)
        }
    }
    /// "carpeta:<id>/<ruta>" → el archivo.
    static func archivo(_ t: String) -> URL? {
        guard t.hasPrefix("carpeta:"), let b = t.firstIndex(of: "/") else { return nil }
        return sitio(String(t[t.index(t.startIndex, offsetBy: 8)..<b]))?.appendingPathComponent(String(t[t.index(after: b)...]))
    }
}
