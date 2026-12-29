/* =============================================================================
   Casa.swift — Decir a las teles y ordenadores de casa que la cuenta está en uso, mientras lo esté.

   Lo repite cada 50 segundos: si dejan de oírlo tres minutos, dan la conexión por libre (se apagó, se quedó sin batería…). La web no puede
   hacerlo, porque con el vídeo a pantalla completa iOS le para los relojes. A quién decírselo y con qué firma (quién es este iPhone para
   los demás) lo manda ella con cada vídeo y cada grabación. Igual que Casa.java.
   ============================================================================= */
import Foundation

enum Casa {
    struct Donde {
        let puntos: [String], aparato, firma: String
        init?(_ puntos: Any?, _ aparato: Any?, _ firma: Any?) {
            guard let p = puntos as? [String], !p.isEmpty, let a = aparato as? String, !a.isEmpty else { return nil }
            self.puntos = p; self.aparato = a; self.firma = firma as? String ?? ""
        }
    }
    private static var reloj: Timer?

    static func empezar() { reloj = Timer.scheduledTimer(withTimeInterval: 50, repeats: true) { _ in latido() } }
    static func latido() {
        if let r = Reproductor.actual, r.gastaLaCuenta { return decir(r.e.casa, r.e.titulo) }
        if let (d, canal) = Grabadora.shared.enCasa { decir(d, "Grabando: \(canal)") }
    }
    private static func decir(_ d: Donde?, _ que: String) {
        guard let d else { return }
        for p in d.puntos {
            guard let u = URL(string: p + "/viendo" + (d.firma.isEmpty ? "" : "?" + d.firma)) else { continue }
            var q = URLRequest(url: u, timeoutInterval: 2)
            q.httpMethod = "POST"
            q.setValue("application/json", forHTTPHeaderField: "Content-Type")
            q.httpBody = try? JSONSerialization.data(withJSONObject: ["aparato": d.aparato, "que": que, "latido": true] as [String: Any])
            Red.sesion.dataTask(with: q).resume()
        }
    }
}
