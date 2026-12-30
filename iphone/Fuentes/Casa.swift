/* =============================================================================
   Casa.swift — Decir a las teles y ordenadores de casa que la cuenta está en uso, mientras lo esté.

   Lo repite cada 50 segundos: si dejan de oírlo tres minutos, dan la conexión por libre (se apagó, se quedó sin batería…). La web no puede
   hacerlo, porque con el vídeo a pantalla completa iOS le para los relojes. A quién decírselo lo manda ella con cada vídeo y cada grabación.
   Igual que Casa.java. Va cifrado, y solo a los conectados con este iPhone (Hogar.swift).
   ============================================================================= */
import Foundation

enum Casa {
    private static var reloj: Timer?

    static func empezar() { reloj = Timer.scheduledTimer(withTimeInterval: 50, repeats: true) { _ in latido() } }
    static func latido() {
        if let r = Reproductor.actual, r.gastaLaCuenta { return decir(r.e.casa, r.e.titulo) }
        if let (d, canal) = Grabadora.shared.enCasa { decir(d, "Grabando: \(canal)") }
    }
    private static func decir(_ puntos: [String], _ que: String) {
        let d = Data(Json.texto(["que": que, "latido": true]).utf8)
        for p in puntos { Task { _ = try? await Hogar.shared.pedir(p, "/viendo", d, espera: 2.5) } }
    }
}
