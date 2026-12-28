/* =============================================================================
   FalloPeli.swift — Por qué no se abre una película o un capítulo, y qué hacer.
   Lo mismo que FalloPeli.java y escritorio/nativo/fallopeli.js. Las causas, en Turno.causa.
   ============================================================================= */
import Foundation

struct FalloPeli {
    let causa: String, http: Int
    init(_ p: Porque) { (causa, http) = p }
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
        case "certificado": return "El servidor de las películas tiene mal su certificado de seguridad, y iOS no deja conectarse a él. Es cosa \(tuya ? "de tu proveedor" : "suya")."
        case "no_es_video": return "Lo que ha mandado el servidor no es un vídeo." + (tuya ? " Puede ser un aviso de tu proveedor o un bloqueo de tu compañía de internet." : "")
        default: return "No se puede reproducir. Prueba dentro de un rato o con otro título."
        }
    }
}
