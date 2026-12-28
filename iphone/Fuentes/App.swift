/* =============================================================================
   App.swift — App para iPhone. La interfaz es la misma web que en Android y en el
   ordenador (carpeta web/ del repositorio); aquí solo se hace lo que allí hacen Java
   (android/) y Node (escritorio/nativo/):

     PantallaWeb   la ventana con la web (tvsp://app/web/…) y sus gestos
     Puente        window.Nativo: cada función de la web, a su sitio
     Reproductor   vídeo con el motor de VLC, y Controles (lo que se ve encima)
     Cuenta        usuario y contraseña del proveedor, en el llavero
     Red           lista M3U, peticiones sin los límites del navegador
     Directo       un canal, en un archivo que va rodando (pausar, retroceder, grabar)
     MotorAV       el reproductor de iOS, para las emisiones gratuitas de las cadenas
     Grabadora, Descargas, Carpeta, Avisos, Vigia (goles y cuenta), Teles…

   Lo que iOS no deja hacer (con la app cerrada del todo no se puede grabar ni avisar de un gol)
   se explica en cada archivo. Lo que no hay, la web lo nota porque la función no existe y no lo ofrece.
   ============================================================================= */
import UIKit
import AVFoundation
import UserNotifications

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ app: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        Registro.apuntar("Telón \(Puente.version) en iOS \(UIDevice.current.systemVersion)")
        UNUserNotificationCenter.current().delegate = Avisos.shared
        Descargas.shared.empezar()
        Directo.limpiar()
        Vigia.registrar()
        Grabadora.shared.empezar()
        Vigia.shared.empezar()
        return true
    }
    func application(_ app: UIApplication, configurationForConnecting s: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        UISceneConfiguration(name: "Principal", sessionRole: s.role)
    }
    /// Una descarga ha terminado con la app cerrada.
    func application(_ app: UIApplication, handleEventsForBackgroundURLSession id: String, completionHandler: @escaping () -> Void) {
        Descargas.shared.alAcabarEnSegundoPlano = completionHandler
    }
}

final class Escena: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let s = scene as? UIWindowScene else { return }
        let w = UIWindow(windowScene: s)
        w.backgroundColor = .black
        w.rootViewController = PantallaWeb.shared
        w.makeKeyAndVisible()
        window = w
        if let r = options.notificationResponse { Avisos.shared.pulsado(r) }
        #if DEBUG
        Prueba.empezar()
        #endif
    }
    func sceneDidEnterBackground(_ scene: UIScene) { Reproductor.actual?.aSegundoPlano(); Vigia.shared.alSalir() }
    func sceneWillEnterForeground(_ scene: UIScene) { Vigia.shared.alVolver(); Reproductor.actual?.aPrimerPlano(); Grabadora.shared.mirarSiToca() }
    func sceneDidBecomeActive(_ scene: UIScene) { if Reproductor.actual == nil { Web.llamar("alVolverALaApp") } }
}

/// Lo último que ha pasado, para «Diagnóstico de reproducción» (sin usuario ni contraseña).
enum Registro {
    private static var lineas: [String] = []
    private static let cola = DispatchQueue(label: "registro")
    private static let hora: DateFormatter = { let f = DateFormatter(); f.dateFormat = "HH:mm:ss"; return f }()
    static func apuntar(_ t: String) {
        let l = Cuenta.ocultar(t)
        cola.async { lineas.append("\(hora.string(from: Date())) \(l)"); if lineas.count > 400 { lineas.removeFirst(100) } }
        #if DEBUG
        print("· " + l); fflush(stdout)
        #endif
    }
    static var texto: String { cola.sync { lineas.joined(separator: "\n") } }
}

extension String {
    /// Con comillas y escapado, para meterlo en JavaScript.
    var js: String { (try? JSONSerialization.data(withJSONObject: self, options: .fragmentsAllowed)).flatMap { String(data: $0, encoding: .utf8) } ?? "\"\"" }
}

enum Json {
    static func leer(_ t: String) -> Any? { try? JSONSerialization.jsonObject(with: Data(t.utf8), options: .fragmentsAllowed) }
    static func objeto(_ t: String) -> [String: Any] { leer(t) as? [String: Any] ?? [:] }
    static func lista(_ t: String) -> [[String: Any]] { leer(t) as? [[String: Any]] ?? [] }
    static func texto(_ x: Any?) -> String {
        guard let x, let d = try? JSONSerialization.data(withJSONObject: x, options: .fragmentsAllowed) else { return "null" }
        // (U+2028 y U+2029 valen en JSON pero cortan una línea de JavaScript antiguo: mejor escapados)
        return String(decoding: d, as: UTF8.self).replacingOccurrences(of: "\u{2028}", with: "\\u2028").replacingOccurrences(of: "\u{2029}", with: "\\u2029")
    }
}

/// Carpetas de la app.
enum Carpetas {
    static let datos: URL = {
        let d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("telon", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()
    static let caratulas: URL = {
        let d = datos.appendingPathComponent("caratulas", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()
    /// Las pelis descargadas: en «Archivos» → En mi iPhone → Telón. (Fuera de la copia de iCloud: ocupan mucho y se pueden volver a bajar.)
    static var videos: URL { FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0] }
    static let lista = datos.appendingPathComponent("lista.m3u")
}
