/* =============================================================================
   Avisos.swift — Avisos de partidos y programas como notificaciones de iOS (como Avisos.java).
   La web pasa la lista de los próximos días y se dejan todos programados: salen aunque la app
   esté cerrada. Al pulsar uno se abre la app en ese partido o en ese canal.
   ============================================================================= */
import UIKit
import UserNotifications

final class Avisos: NSObject, UNUserNotificationCenterDelegate {
    static let shared = Avisos()
    private let centro = UNUserNotificationCenter.current()
    private var preguntado = false

    func pedirPermiso(_ ok: ((Bool) -> Void)? = nil) {
        #if DEBUG
        if Prueba.activa { ok?(false); return }                             // (en las pruebas, la pregunta de iOS taparía la app)
        #endif
        centro.requestAuthorization(options: [.alert, .sound]) { bien, _ in DispatchQueue.main.async { ok?(bien) } }
    }

    /// Nativo.programarAvisos(json): [{id, t (ms), ini, titulo, texto, clave, partido?, logos?}] (sustituye a los anteriores)
    func programar(_ l: [[String: Any]]) {
        centro.getPendingNotificationRequests { antes in
            self.centro.removePendingNotificationRequests(withIdentifiers: antes.map(\.identifier).filter { $0.hasPrefix("aviso-") })
            guard !l.isEmpty else { return }
            self.pedirPermiso { bien in
                guard bien else { if !self.preguntado { self.preguntado = true; Registro.apuntar("Sin permiso para avisos (Ajustes de iOS → Telón → Notificaciones)") }; return }
                for a in l.prefix(60) {                                      // (iOS guarda 64 como mucho)
                    guard let ms = a["t"] as? Double, ms / 1000 > Date().timeIntervalSince1970 + 1 else { continue }
                    let c = UNMutableNotificationContent()
                    c.title = a["titulo"] as? String ?? "Telón"; c.body = a["texto"] as? String ?? ""; c.sound = .default
                    var u: [String: Any] = ["clave": a["clave"] as? String ?? ""]
                    c.threadIdentifier = "programas"
                    if let p = a["partido"], !(p is NSNull) { u["partido"] = p; c.threadIdentifier = "equipos" }
                    c.userInfo = u
                    let cuando = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: Date(timeIntervalSince1970: ms / 1000))
                    self.centro.add(UNNotificationRequest(identifier: "aviso-\(a["id"] ?? UUID().uuidString)", content: c, trigger: UNCalendarNotificationTrigger(dateMatching: cuando, repeats: false)))
                }
            }
        }
    }
    /// Un gol, un resultado… (los pone Vigia.swift), con el escudo. Sale también con la app abierta: la web no lo dice.
    func deEquipo(_ titulo: String, _ texto: String, _ logos: [String]) {
        let c = UNMutableNotificationContent(); c.title = titulo; c.body = texto; c.sound = .default; c.userInfo = ["equipo": true]; c.threadIdentifier = "equipos"
        let poner = { self.centro.add(UNNotificationRequest(identifier: UUID().uuidString, content: c, trigger: nil)) }
        guard let l = logos.first, let q = Red.peticion(l.replacingOccurrences(of: "http://", with: "https://"), espera: 5) else { return poner() }
        Red.sesion.downloadTask(with: q) { f, _, _ in
            let copia = FileManager.default.temporaryDirectory.appendingPathComponent("escudo-\(UUID().uuidString).png")
            if let f, (try? FileManager.default.moveItem(at: f, to: copia)) != nil, let a = try? UNNotificationAttachment(identifier: "escudo", url: copia) { c.attachments = [a] }
            DispatchQueue.main.async(execute: poner)
        }.resume()
    }
    /// Un aviso suelto, ahora (una descarga que termina). Con la app a la vista no hace falta.
    func decir(_ titulo: String, _ texto: String) {
        DispatchQueue.main.async {
            if UIApplication.shared.applicationState == .active { return Web.ejecutar("window.nota && nota(\("\(titulo): \(texto)".js)); 0") }
            let c = UNMutableNotificationContent(); c.title = titulo; c.body = texto; c.sound = .default
            self.centro.add(UNNotificationRequest(identifier: UUID().uuidString, content: c, trigger: nil))
        }
    }

    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification, withCompletionHandler ok: @escaping (UNNotificationPresentationOptions) -> Void) {
        // Con la app abierta lo dice la web (pantallas/avisos.js); si se está viendo un vídeo, la notificación
        if n.request.content.userInfo["grabar"] != nil { Grabadora.shared.mirarSiToca(); return ok([]) }          // (con la app abierta empieza sola)
        ok(n.request.content.userInfo["equipo"] != nil ? [.banner, .list, .sound] : Reproductor.actual == nil ? [] : [.banner])
    }
    func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse, withCompletionHandler ok: @escaping () -> Void) { pulsado(r); ok() }

    func pulsado(_ r: UNNotificationResponse) {
        if r.notification.request.content.userInfo["grabar"] != nil { return Grabadora.shared.mirarSiToca() }
        let u = r.notification.request.content.userInfo, clave = u["clave"] as? String ?? ""
        var p: [String: Any] = ["clave": clave, "inicio": 0]
        if let x = u["partido"] { p["partido"] = x }
        guard !clave.isEmpty || p["partido"] != nil else { return }
        Puente.shared.pendiente = Json.texto(p)
        let abrir = { Web.ejecutar("window.revisarPendiente && revisarPendiente(); 0") }        // (si la web aún está cargando, lo mira ella al acabar)
        if let v = Reproductor.actual { v.salir(abrir) } else { abrir() }
    }
}
