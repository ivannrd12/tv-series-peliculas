/* =============================================================================
   Grabadora.swift — Grabar un programa del directo en el iPhone.

   Mismo trato con la web que Grabaciones.java: [{id, titulo, canal, clave, ini, fin (ms), estado, archivo, bytes, motivo}].
   Lo que cambia, porque iOS no deja que una app cerrada se despierte sola a una hora:
     · si el programa ya ha empezado, se graba desde ahora (o desde el principio, si se estaba viendo ese canal);
     · si es para más tarde, llega una notificación cuando va a empezar: al tocarla se abre Telón y se pone a grabar.
       Con Telón abierto empieza sola.
     · mientras graba se puede bloquear el iPhone o usar otra app: Telón se queda despierto (Despierto) hasta acabar.
       Si se cierra del todo (deslizándola hacia arriba), se para y lo grabado se guarda.
   Lo que se graba y lo que se ve del mismo canal usan una sola conexión: la descarga es de Directo.swift.
   ============================================================================= */
import AVFoundation
import UIKit
import UserNotifications

final class Grabadora {
    static let shared = Grabadora()
    private static let ANTES: Double = 60_000, DESPUES: Double = 180_000, MAXIMO: Double = 4 * 3600_000
    private var actual: Directo?, enCurso = "", hechos = 0, urls: [String] = [], cual = 0, repetidas = 0, reintentos = 0, reloj: Timer?, alEmpezar: DispatchWorkItem?
    private var ahora: Double { Date().timeIntervalSince1970 * 1000 }
    private static let carpeta: URL = {                                            // (en Documentos: se ven en la app Archivos)
        let d = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("Grabaciones")
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()

    // MARK: La lista

    private var todas: [[String: Any]] {
        get { Json.lista(UserDefaults.standard.string(forKey: "grabaciones") ?? "[]") }
        set { UserDefaults.standard.set(Json.texto(newValue), forKey: "grabaciones") }
    }
    private func cambiar(_ id: String, _ x: [String: Any]) { todas = todas.map { $0["id"] as? String == id ? $0.merging(x) { $1 } : $0 } }
    private func archivo(_ g: [String: Any]) -> URL { Self.carpeta.appendingPathComponent(g["archivo"] as? String ?? "?") }

    /// Al abrir la app: lo que se quedó a medias, y lo que toca.
    func empezar() {
        for g in todas {
            guard let id = g["id"] as? String, let estado = g["estado"] as? String, let fin = g["fin"] as? Double else { continue }
            if estado == "grabando" && id != enCurso { cambiar(id, ["estado": "cortada", "motivo": "Se cerró Telón mientras grababa"]) }
            else if estado == "programada" && fin <= ahora { cambiar(id, ["estado": "fallo", "motivo": "Telón no estaba abierto a esa hora"]) }
        }
        mirarSiToca()
    }
    /// ¿Hay algo programado que ya haya empezado? (al abrir la app, al volver a ella y a la hora justa si está abierta)
    func mirarSiToca() {
        alEmpezar?.cancel()
        guard enCurso.isEmpty else { return }
        let l = todas.filter { $0["estado"] as? String == "programada" && ($0["fin"] as? Double ?? 0) > ahora }.sorted { ($0["ini"] as? Double ?? 0) < ($1["ini"] as? Double ?? 0) }
        guard let g = l.first, let ini = g["ini"] as? Double else { return }
        if ini - Self.ANTES <= ahora { return grabar(g) }
        let w = DispatchWorkItem { [weak self] in self?.mirarSiToca() }
        alEmpezar = w
        DispatchQueue.main.asyncAfter(deadline: .now() + min(3600, (ini - Self.ANTES - ahora) / 1000 + 0.5), execute: w)
    }

    /// Nativo.programarGrabacion(json) → "" o el motivo por el que no.
    func programar(_ d: [String: Any]) -> String {
        guard let id = d["id"] as? String, let i = d["ini"] as? Double, let f = d["fin"] as? Double else { return "No se pudo programar la grabación" }
        let ini = i * 1000, fin = f * 1000
        if fin <= ahora { return "Ese programa ya ha terminado" }
        if fin - ini > Self.MAXIMO { return "Solo se pueden grabar programas de hasta 4 horas" }
        for g in todas where ["programada", "grabando"].contains(g["estado"] as? String ?? "") {
            if g["id"] as? String == id { return "Ese programa ya se va a grabar" }
            if ini - Self.ANTES < (g["fin"] as? Double ?? 0) + Self.DESPUES && fin + Self.DESPUES > (g["ini"] as? Double ?? 0) - Self.ANTES { return "A esa hora ya se graba «\(g["titulo"] as? String ?? "")» (la cuenta solo admite una conexión)" }
        }
        let canal = d["canal"] as? String ?? "", titulo = d["titulo"] as? String ?? ""
        let dia = DateFormatter(); dia.dateFormat = "yyyy-MM-dd HH.mm"
        let nombre = "\(titulo), \(canal), \(dia.string(from: Date(timeIntervalSince1970: i)))".components(separatedBy: CharacterSet(charactersIn: "/\\:*?\"<>|\n")).joined(separator: " ")
        var g = d.filter { ["id", "titulo", "canal", "clave", "urls", "cajas", "aparato", "firma", "desdeAntes"].contains($0.key) }
        g["ini"] = ini; g["fin"] = fin; g["estado"] = "programada"; g["bytes"] = 0; g["archivo"] = String(nombre.prefix(110)) + ".ts"
        todas = todas + [g]
        if ini - Self.ANTES > ahora { avisar(id, titulo, canal, ini) }
        mirarSiToca()
        return ""
    }
    /// iOS no abre la app a esa hora: se avisa para que la abras tú.
    private func avisar(_ id: String, _ titulo: String, _ canal: String, _ ini: Double) {
        Avisos.shared.pedirPermiso { bien in
            guard bien else { return }
            let c = UNMutableNotificationContent(); c.title = "Va a empezar «\(titulo)»"; c.body = "\(canal). Toca aquí para que Telón lo grabe."; c.sound = .default; c.userInfo = ["grabar": id]
            let s = max(1, (ini - Self.ANTES - self.ahora) / 1000)
            UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "grabar-\(id)", content: c, trigger: UNTimeIntervalNotificationTrigger(timeInterval: s, repeats: false)))
        }
    }
    func borrar(_ id: String) {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ["grabar-\(id)"])
        guard let g = todas.first(where: { $0["id"] as? String == id }) else { return }
        if id == enCurso { acabar("borrada", "") }
        try? FileManager.default.removeItem(at: archivo(g))
        todas = todas.filter { $0["id"] as? String != id }
    }
    func parar() { if !enCurso.isEmpty { acabar("cortada", "La paraste tú") } }
    /// Para la web, con lo que ocupa cada una y dónde está.
    var paraLaWeb: String {
        Json.texto(todas.map { g in
            var g = g; let f = archivo(g)
            g["bytes"] = (try? FileManager.default.attributesOfItem(atPath: f.path)[.size] as? Int) ?? 0; g["archivo"] = f.path; g["urls"] = nil
            return g
        })
    }

    // MARK: Grabar

    private func grabar(_ g: [String: Any]) {
        guard let id = g["id"] as? String else { return }
        enCurso = id; urls = (g["urls"] as? [String] ?? []).map(Cuenta.completar); cual = 0; repetidas = 0; reintentos = 0; hechos = 0
        UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: ["grabar-\(id)"]); UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ["grabar-\(id)"])
        cambiar(id, ["estado": "grabando", "motivo": ""])
        Despierto.shared.poner("grabar", true)
        Registro.apuntar("Grabando: \(g["titulo"] ?? "")")
        conectar(g)
        reloj?.invalidate()
        reloj = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in self?.vigilar() }
    }
    private var esta: [String: Any]? { todas.first { $0["id"] as? String == enCurso } }

    private func conectar(_ g: [String: Any]) {
        // ¿Se está viendo ese mismo canal? Entonces, con la misma conexión, y desde el principio del programa si aún se tiene
        let desde = ((g["ini"] as? Double ?? 0) - Self.ANTES) / 1000
        if let r = Reproductor.actual, r.e.clave == g["clave"] as? String, let d = r.directo { return copiar(d, g, desde) }
        guard cual < urls.count, let u = Red.url(urls[cual]) else { return acabar("fallo", "El canal no se pudo abrir") }
        if u.pathExtension.lowercased() == "m3u8" { cual += 1; return conectar(g) }           // (a trozos no se puede copiar tal cual)
        if let r = Reproductor.actual, r.e.usaLaCuenta { Registro.apuntar("Se cierra lo que se veía: toca grabar"); r.salir(); return Reproductor.alSoltarse { if self.enCurso == g["id"] as? String { self.conectar(g) } } }          // la cuenta solo da una conexión
        let d = Directo(u, .mia, ajustes: ["retroceso": false])
        actual = d; escuchar(d)
        d.empezar(tope: 12) { [weak self] bien in
            guard let self, self.actual === d else { return }
            if bien { self.copiar(d, g, 0) } else { self.acabar("fallo", "iOS no dejó empezar a grabar") }
        }
    }
    /// Lo que cuenta la descarga cuando no se está viendo (los cortes los arregla ella sola: Conducto.swift).
    private func escuchar(_ d: Directo) {
        let si = { [weak self, weak d] (f: @escaping (Grabadora) -> Void) in if let self, let d, self.actual === d { f(self) } }
        let otra = { [weak d] (g: Grabadora, t: TimeInterval) in                       // con otra dirección, o la misma dentro de un rato
            g.actual = nil; d?.callar(); d?.cerrar()
            let id = g.enCurso
            DispatchQueue.main.asyncAfter(deadline: .now() + t) { if g.enCurso == id, g.actual == nil, let x = g.esta { g.conectar(x) } }
        }
        d.esLista = { si { g in g.cual += 1; otra(g, 0) } }
        d.noAbre = { p in si { g in
            switch Turno.mia.siguiente(p.causa, repetidas: g.repetidas, vuelta: 1, otra: g.cual + 1 < g.urls.count, soltado: .distantPast) {
            case .repetir(let t): g.repetidas += 1; otra(g, t)
            case .otra: g.cual += 1; g.repetidas = 0; otra(g, 0)
            default:                                                                // a ver si dentro de un rato: unos tres minutos
                guard let t = Turno.trasCorte(g.reintentos + 2) else { return g.acabar("fallo", "El canal no se pudo abrir" + (p.http > 0 ? " (error \(p.http))" : "")) }
                g.reintentos += 1; g.cual = 0; g.repetidas = 0; otra(g, t)
            }
        } }
        d.seRinde = { _ in si { $0.acabar("cortada", "El servidor dejó de mandar el canal") } }
    }
    private func copiar(_ d: Directo, _ g: [String: Any], _ desde: TimeInterval) {
        actual = d
        d.copiar(a: archivo(g), desde: desde > 0 ? desde : Date().timeIntervalSince1970) { [weak self] bien in if !bien { self?.acabar("fallo", "No se pudo crear el archivo") } }
    }
    private func vigilar() {
        guard let g = esta, let d = actual else { return }
        if (g["fin"] as? Double ?? 0) + Self.DESPUES <= ahora { return acabar("lista", "") }
        let libre = (try? Carpetas.videos.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage) ?? .max
        d.estadoCopia { [weak self] n, bien in
            guard let self, self.actual === d else { return }
            self.hechos = n
            if !bien || libre < 300_000_000 { self.acabar("sin espacio", "Se acabó el sitio en el iPhone") }
        }
    }
    private func acabar(_ estado: String, _ motivo: String) {
        guard !enCurso.isEmpty else { return }
        let id = enCurso, d = actual, viendo = d != nil && Reproductor.actual?.directo === d, g = esta
        enCurso = ""; actual = nil; reloj?.invalidate(); reloj = nil
        cambiar(id, ["estado": estado == "borrada" ? "cortada" : estado, "motivo": motivo])
        d?.dejarDeCopiar { if !viendo { d?.cerrar() } }
        Despierto.shared.poner("grabar", false)
        let t = g?["titulo"] as? String ?? ""
        Registro.apuntar("Grabación de «\(t)»: \(estado)\(motivo.isEmpty ? "" : " (\(motivo))")")
        if estado != "borrada" && motivo != "La paraste tú" { Avisos.shared.decir(estado == "lista" ? "Grabado" : "La grabación se ha parado", estado == "lista" ? t : "\(t). \(motivo)") }
        Reproductor.actual?.cambiaLaGrabacion()
        mirarSiToca()
    }

    // MARK: Con el reproductor

    /// La descarga de este canal, si es la que se está grabando.
    func directo(_ u: URL) -> Directo? { actual?.real == u ? actual : nil }
    /// Al cerrar el reproductor: ¿esta descarga sigue, porque se está grabando?
    func seQueda(_ d: Directo) -> Bool {
        guard actual === d else { return false }
        if d.rendido { acabar("cortada", "El servidor dejó de mandar el canal"); return false }
        escuchar(d)
        return true
    }
    func grabando(_ clave: String) -> Bool { !enCurso.isEmpty && esta?["clave"] as? String == clave }
    var estaGrabando: Bool { !enCurso.isEmpty }
    /// Lo que se está grabando, para decirlo en casa (Casa.swift): la cuenta está en uso aunque no se vea nada.
    var enCasa: (Casa.Donde, String)? { esta.flatMap { g in Casa.Donde(g["cajas"], g["aparato"], g["firma"]).map { ($0, g["canal"] as? String ?? "") } } }
}

/// Que iOS no duerma la app al bloquear el iPhone o al pasar a otra, solo mientras haga falta (grabar, un partido de tus equipos): suena un silencio, mezclado con lo que haya.
final class Despierto {
    static let shared = Despierto()
    private var motivos = Set<String>(), sonido: AVAudioPlayer?
    func poner(_ m: String, _ si: Bool) {
        if si { motivos.insert(m) } else { motivos.remove(m) }
        if motivos.isEmpty { sonido?.stop(); sonido = nil } else if sonido == nil || sonido?.isPlaying == false { sonar() }
    }
    var si: Bool { !motivos.isEmpty }
    /// Al salir de la app o al cerrar un vídeo (VLC cambia el modo del sonido y lo apaga al acabar).
    func alSalir() { if si { sonar() } }
    private init() {
        NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] n in          // (acaba una llamada)
            if n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.ended.rawValue { self?.alSalir() }
        }
    }
    private func sonar() {
        if Reproductor.actual == nil || UIApplication.shared.applicationState == .background { try? AVAudioSession.sharedInstance().setCategory(.playback, options: .mixWithOthers); try? AVAudioSession.sharedInstance().setActive(true) }
        if sonido == nil {
            let n = 8000, cab = { (t: String, l: Int) in Data(t.utf8) + withUnsafeBytes(of: UInt32(l).littleEndian) { Data($0) } }
            var w = cab("RIFF", 36 + n * 2) + Data("WAVE".utf8) + cab("fmt ", 16)
            for v in [UInt16(1), 1, 8000, 0, 16000, 0, 2, 16] { w += withUnsafeBytes(of: v.littleEndian) { Data($0) } }
            w += cab("data", n * 2) + Data(count: n * 2)
            sonido = try? AVAudioPlayer(data: w); sonido?.numberOfLoops = -1; sonido?.volume = 0.01
        }
        sonido?.play()
    }
}
