/* =============================================================================
   Turno.swift — Cuándo se puede pedir algo al servidor de la cuenta, y qué hacer cuando dice que no.

   Casi todas las cuentas IPTV admiten UNA conexión, y el proveedor bloquea a quien insiste demasiado. Todo lo que abre una
   conexión de vídeo (ver, grabar, descargar, comprobar) pasa por aquí. Las mismas reglas en escritorio/nativo/turno.js y Turno.java:

     1. No se abre nada hasta que lo anterior está cerrado de verdad, y hasta que el proveedor lo ha soltado: cuánto tarda el tuyo
        se aprende solo (tarda). Así no hace falta preguntarle una y otra vez.
     2. Freno: como mucho 20 aperturas en 30 segundos, y si dice que no varias veces seguidas, cada vez se espera más.
     3. Qué hacer si no abre (siguiente), siempre con pocos intentos:
          no está (404)        otra dirección; si no hay, se dice
          dice que no (403…)   si se acaba de cerrar algo, puede que aún lo cuente: se espera y se repite mientras pueda ser eso (lo que
                               suele tardar en soltar, y algo más; si aún no se sabe, hasta 10 s). Si no, otra dirección que no sea
                               lo mismo con la misma cuenta; si no hay, se dice
          falla o no contesta  otra dirección; si no hay, una vuelta más al cabo de 3 s; si tampoco, se dice
     4. Si se corta lo que ya se veía: se vuelve a pedir esperando cada vez más (trasCorte), y mientras se ve lo guardado.
   ============================================================================= */
import Foundation

/// Lo que ha pasado con una conexión: "no_esta", "rechazada", "servidor", "red", "certificado", "no_es_video", "otra"; y lo que contestó (0: nada).
typealias Porque = (causa: String, http: Int)

final class Turno {
    private static let RECIENTE = 15.0                                              // lo que tarda un proveedor normal en soltar lo que se cierra
    private static let MUCHAS = 20
    private static let NO: [TimeInterval] = [0.4, 0.6, 1, 1.5, 2.5, 4]
    private static let CORTES: [TimeInterval] = [0.3, 0.7, 1.5, 3, 5, 5, 8, 8, 10, 15, 15, 20, 30, 30, 30]          // unos tres minutos

    private static var cuentas: [String: Turno] = [:], llaves = NSLock()
    /// El turno de una cuenta. (La de tu lista es "mia"; una lista o un servidor aparte tienen el suyo.)
    static func de(_ cuenta: String) -> Turno { llaves.lock(); defer { llaves.unlock() }; if let t = cuentas[cuenta] { return t }; let t = Turno(); cuentas[cuenta] = t; return t }
    static let mia = de("mia")

    private let llave = NSLock()
    private var cerrandose = 0, noes = 0, noesTrasCierre = 0, aperturas: [Date] = [], ultimoNo = Date.distantPast, primerNo = Date.distantPast, ultimoCierre = Date.distantPast, _tarda = 0.0, sabido = false, noDe = "", confirmado = 0, faltan = 0
    private func con<T>(_ f: () -> T) -> T { llave.lock(); defer { llave.unlock() }; return f() }
    var tarda: TimeInterval { con { _tarda } }

    /// Lo que contesta un servidor → causa. Los paneles IPTV usan números propios (509, 551…) cuando no quieren dar el vídeo: no es que estén averiados.
    static func causa(_ http: Int) -> String {
        if http == 404 || http == 410 { return "no_esta" }
        if http == 509 || (512..<520).contains(http) || http > 530 { return "rechazada" }
        return http >= 500 ? "servidor" : http >= 400 ? "rechazada" : "otra"
    }

    /// Se empieza a cerrar una conexión (conDatos: el servidor había llegado a aceptarla). Cuando esté cerrada, cerrada().
    func cerrando(_ conDatos: Bool) { con { cerrandose += 1; if conDatos { ultimoCierre = Date(); noesTrasCierre = 0 } } }
    func cerrada() { con { cerrandose = max(0, cerrandose - 1) } }

    /// Cuánto hay que esperar para la siguiente apertura.
    func freno() -> TimeInterval {
        con {
            let ya = Date()
            aperturas.removeAll { ya.timeIntervalSince($0) >= 30 }
            let muchas = aperturas.count >= Self.MUCHAS ? aperturas[aperturas.count - Self.MUCHAS].addingTimeInterval(30).timeIntervalSince(ya) : 0
            let no = noes >= 4 ? ultimoNo.addingTimeInterval(min(20, pow(2, Double(noes - 3)))).timeIntervalSince(ya) : 0
            return max(0, muchas, no, noesTrasCierre > 0 ? 0 : ultimoCierre.addingTimeInterval(pausa).timeIntervalSince(ya))
        }
    }
    /// Si lo que hace esperar es el freno (y no que se cierre lo anterior), qué decir a quien está mirando la pantalla. "" si no toca.
    func aviso() -> String {
        let s = Int(freno().rounded(.up)), (muchas, no) = con { (aperturas.count >= Self.MUCHAS, noes >= 4) }          // (freno() ha quitado las aperturas viejas)
        if s < 2 || !muchas && !no { return "" }
        return muchas ? "Muchas aperturas seguidas. Espero \(s) s para que tu proveedor no te bloquee…" : "Tu proveedor ha dicho que no varias veces. Espero \(s) s antes de volver a pedirlo…"
    }
    /// Cuánto se espera tras un cierre: lo que tarda en soltar. De vez en cuando se prueba con la mitad, por si ya no tarda tanto: al principio
    /// enseguida y, según se confirma, cada vez más de tarde en tarde.
    private var pausa: TimeInterval { faltan > 0 ? _tarda : _tarda / 2 }
    /// Esperar turno para abrir. sigue: false = ya no hace falta (entonces no se llama a «ok»). Todo, en esa cola.
    func paso(en cola: DispatchQueue, _ sigue: @escaping () -> Bool, _ ok: @escaping () -> Void) {
        let tope = Date().addingTimeInterval(3)                                     // un cierre que no acaba no puede parar lo demás
        func mirar() {
            guard sigue() else { return }
            let otra = con { () -> Bool in if cerrandose > 0 && Date() < tope { return true }; cerrandose = 0; return false }
            let ms = otra ? 0.02 : freno()
            if ms > 0 { return cola.asyncAfter(deadline: .now() + min(ms, 0.1)) { mirar() } }
            con { aperturas.append(Date()) }
            ok()
        }
        cola.async { mirar() }
    }
    #if DEBUG
    /// Aperturas en los últimos 30 segundos. (Las pruebas ven más películas seguidas que una persona, y no deben tropezar con el freno.)
    var recientes: Int { con { aperturas.filter { Date().timeIntervalSince($0) < 30 }.count } }
    #endif
    /// Cuando no quede nada cerrándose.
    func alCerrarse(_ ok: @escaping () -> Void, tope: Date = Date().addingTimeInterval(3)) {
        if con({ cerrandose == 0 }) || Date() > tope { return DispatchQueue.main.async(execute: ok) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { self.alCerrarse(ok, tope: tope) }
    }
    /// Lo que ha contestado al pedirle «de» ("" = ha dado el vídeo): con esto se sabe si hay que frenar, y cuánto tarda en soltar.
    func dicho(_ causa: String, _ de: String) {
        con {
            if causa == "rechazada" { if noesTrasCierre == 0 { primerNo = Date() }; noes += 1; noesTrasCierre += 1; ultimoNo = Date(); noDe = de; return }
            guard causa.isEmpty else { return }
            // Dijo que no a esto mismo, nada más cerrar nosotros lo anterior, y un momento después que sí: aún lo contaba. (Si no fue nada más cerrar, pudo ser por otro aparato.)
            let eraEso = noDe == de && Date().timeIntervalSince(ultimoNo) < 6 && primerNo.timeIntervalSince(ultimoCierre) < 5
            let hace = (aperturas.last ?? .distantPast).timeIntervalSince(ultimoCierre)          // lo que ha pasado entre el cierre y la apertura buena
            if noesTrasCierre > 0 {
                if eraEso && hace > 0 && hace < 20 {
                    if _tarda > 0 && faltan == 0 { confirmado = min(4, confirmado + 1) }          // se ha probado con la mitad, y no
                    _tarda = min(10, hace); faltan = (2 << confirmado) - 1; sabido = true
                }
            } else {
                if hace < 5 { sabido = true }
                if _tarda > 0 && hace < pausa + 0.3 { if faltan > 0 { faltan -= 1 } else { _tarda = _tarda < 0.2 ? 0 : _tarda / 2; confirmado = 0 } }
            }
            noes = 0; noesTrasCierre = 0
        }
    }
    /// ¿Se acaba de cerrar algo, aquí o en otro aparato de casa (soltado)? Entonces un «no» puede ser solo que aún lo cuenta.
    func reciente(_ soltado: Date = .distantPast, margen: TimeInterval = 0) -> Bool { con { Date().timeIntervalSince(max(ultimoCierre, soltado)) < Self.RECIENTE + margen } }

    enum Que: Equatable { case repetir(TimeInterval), otra, vuelta(TimeInterval), dejar }
    /// Cuánto después de un cierre puede ser aún eso un «no». Si se sabe lo que tarda este proveedor en soltar, poco más; menos, si hay otra dirección donde probar.
    private func paciencia(_ repetidas: Int, _ otra: Bool) -> TimeInterval { con { !sabido ? Self.RECIENTE + (repetidas > 0 ? 10 : 0) : otra ? _tarda * 1.5 + 1 : _tarda * 2 + 4 } }
    /// No ha abierto por esta dirección. repetidas: cuántas veces se ha repetido ya esta; vuelta: por cuál se va;
    /// otra: ¿queda otra dirección donde probar?; soltado: cuándo se cerró lo último en otro aparato de casa.
    func siguiente(_ causa: String, repetidas: Int, vuelta: Int, otra: Bool, soltado: Date) -> Que {
        let hace = con { () -> TimeInterval in
            if soltado > ultimoCierre { noDe = "" }                                  // el «no» es por lo de otro aparato: no dice lo que tarda en soltar lo nuestro
            return Date().timeIntervalSince(max(ultimoCierre, soltado))
        }
        if causa == "rechazada", repetidas < Self.NO.count, hace < paciencia(repetidas, otra) { return .repetir(Self.NO[repetidas]) }
        if otra { return .otra }
        if (causa == "servidor" || causa == "red") && vuelta < 1 { return .vuelta(3) }
        return .dejar
    }
    /// El servidor dice que no a una conexión que viene detrás de otra nuestra: cuánto esperar para repetir (nil: ya no más).
    static func trasNo(_ n: Int) -> TimeInterval? { NO.indices.contains(n) ? NO[n] : nil }
    /// Se ha cortado lo que se veía: cuánto esperar para pedirlo otra vez (nil: ya no más).
    static func trasCorte(_ n: Int) -> TimeInterval? { CORTES.indices.contains(n) ? CORTES[n] : nil }
}
