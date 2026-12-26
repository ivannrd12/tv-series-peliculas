/* =============================================================================
   FalloPeli.swift — Por qué no se abre una película o un capítulo, y qué hacer.
   Lo mismo que FalloPeli.java y escritorio/nativo/fallopeli.js. VLC no dice por qué falla: cuando
   no puede con una dirección, se pregunta al servidor (MiraInicio) y se entiende lo que conteste.
   ============================================================================= */
import Foundation

struct FalloPeli {
    static let ESPERAS: [TimeInterval] = [3, 6, 10]
    private(set) var vueltas = 0, causa = "", http = 0

    /// Lo que ha contestado el servidor (MiraInicio.mirar) → causa y código.
    static func causa(_ r: [String: Any]) -> (String, Int) {
        let http = r["http"] as? Int ?? 0
        if r["error"] is String { return ("red", 0) }
        if http == 404 || http == 410 { return ("no_esta", http) }
        // Los paneles IPTV contestan con números propios (509, 551…) cuando no quieren dar el vídeo: no es que estén averiados
        if http == 509 || (512..<520).contains(http) || http > 530 { return ("rechazada", http) }
        if http >= 500 { return ("servidor", http) }
        if http >= 400 { return ("rechazada", http) }
        let tipo = (r["tipo"] as? String ?? "").lowercased(), cuerpo = (r["b64"] as? String).flatMap { Data(base64Encoded: $0) } ?? Data()
        if cuerpo.isEmpty { return ("servidor", 0) }                          // contesta, pero no manda nada
        let texto = String(decoding: cuerpo.prefix(200), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if tipo.hasPrefix("text/html") || texto.hasPrefix("<!doctype") || texto.hasPrefix("<html") || texto.hasPrefix("{\"") { return ("no_es_video", 0) }
        return ("otra", 0)
    }

    /// Se queda con el fallo que mejor lo explica: el de la primera dirección, salvo que solo diga «aquí no está».
    mutating func apuntar(_ c: (String, Int)) { if causa.isEmpty || causa == "no_esta" { (causa, http) = c } }
    /// Han fallado todas: cuánto esperar para otra vuelta; 0: ya no hay más que hacer.
    mutating func otraVuelta() -> TimeInterval {
        let hasta = ["rechazada": 3, "servidor": 3, "red": 1, "otra": 1][causa] ?? 0
        guard vueltas < hasta else { return 0 }
        vueltas += 1
        return Self.ESPERAS[vueltas - 1]
    }
    mutating func olvidar(seVe: Bool = false) { causa = ""; http = 0; if seVe { vueltas = 0 } }
    /// ¿Es cosa del título, y no del servidor o de la red? (solo entonces se marca como caído)
    var delTitulo: Bool { causa == "no_esta" }

    /// tuya: de la lista del usuario (no de Jellyfin); archivo: está guardado en el iPhone.
    func texto(tuya: Bool, archivo: Bool) -> String {
        if archivo { return "No se puede abrir el archivo de este iPhone. Puede que lo hayas movido o borrado." }
        let error = http > 0 ? " (error \(http))" : ""
        switch causa {
        case "no_esta": return "\(tuya ? "Tu proveedor ya no tiene este título" : "Este vídeo ya no está en su sitio")\(error). Actualiza la lista en Ajustes o prueba con otro."
        case "rechazada": return "El servidor no deja verlo\(error)." + (tuya ? " Suele ser porque tu cuenta ya se está usando en otro aparato, o porque ha caducado." : "")
        case "servidor": return "El servidor de las películas está fallando\(error). Es cosa \(tuya ? "de tu proveedor" : "suya"): prueba dentro de un rato."
        case "red": return "El servidor de las películas no contesta." + (tuya ? " Los canales suelen ir por otro distinto. Prueba dentro de un rato o con otra conexión a internet." : " Comprueba que está encendido y que hay conexión.")
        case "no_es_video": return "Lo que ha mandado el servidor no es un vídeo." + (tuya ? " Puede ser un aviso de tu proveedor o un bloqueo de tu compañía de internet." : "")
        default: return "No se puede reproducir. Prueba dentro de un rato o con otro título."
        }
    }
}
