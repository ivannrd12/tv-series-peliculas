/* =============================================================================
   Cuenta.swift — Usuario y contraseña del proveedor, en el llavero de iOS.
   La web nunca los ve: en sus datos van como "{U}" y "{P}" (y "{U:id}", "{P:id}" los de
   las demás listas) y aquí se ponen justo antes de usarlos. Igual que Cuenta.java.
   ============================================================================= */
import Foundation
import Security

enum Cuenta {
    private static var principal: [String: String]? = leer("cuenta") as? [String: String]
    private static var otras: [String: [String: String]] = leer("cuentas") as? [String: [String: String]] ?? [:]
    private static let candado = NSRecursiveLock()

    static var hay: Bool { candado.withLock { principal != nil } }
    static func guardar(_ u: String, _ p: String) -> Bool {
        candado.withLock { principal = ["u": u, "p": p]; return escribir("cuenta", principal!) }
    }
    static func guardarDe(_ id: String, _ u: String, _ p: String) -> Bool {
        candado.withLock { otras[id] = u.isEmpty && p.isEmpty ? nil : ["u": u, "p": p]; return escribir("cuentas", otras) }
    }

    /// Cambia {U} y {P} por los de verdad (también dentro de un JSON: van escapados para no romperlo).
    static func completar(_ t: String) -> String {
        guard t.contains("{") else { return t }
        return candado.withLock {
            var r = t
            if r.contains("{U:") || r.contains("{P:") {
                for (id, c) in otras { r = r.replacingOccurrences(of: "{U:\(id)}", with: esc(c["u"])).replacingOccurrences(of: "{P:\(id)}", with: esc(c["p"])) }
            }
            if let c = principal { r = r.replacingOccurrences(of: "{U}", with: esc(c["u"])).replacingOccurrences(of: "{P}", with: esc(c["p"])) }
            return r
        }
    }
    private static func esc(_ v: String?) -> String { String((v ?? "").js.dropFirst().dropLast()).replacingOccurrences(of: "\\/", with: "/") }

    /// Al revés que completar: los de verdad, por {U} y {P} (para guardar una dirección en el iPhone).
    static func proteger(_ t: String) -> String {
        candado.withLock {
            for (c, id) in [(principal, "")] + otras.map({ (Optional($1), ":" + $0) }) {
                if let u = c?["u"], let p = c?["p"], !u.isEmpty, !p.isEmpty, t.contains("/\(u)/\(p)/") { return t.replacingOccurrences(of: "/\(u)/\(p)/", with: "/{U\(id)}/{P\(id)}/") }
            }
            return t
        }
    }

    /// Quita el usuario y la contraseña de un texto que se va a enseñar o apuntar.
    static func ocultar(_ t: String) -> String {
        candado.withLock {
            var r = t
            for c in [principal].compactMap({ $0 }) + Array(otras.values) {
                for v in [c["p"], c["u"]].compactMap({ $0 }) where v.count > 2 {
                    for x in [v, v.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? v] { r = r.replacingOccurrences(of: x, with: "•••") }
                }
            }
            return r
        }
    }

    // MARK: El llavero

    private static func consulta(_ n: String) -> [CFString: Any] { [kSecClass: kSecClassGenericPassword, kSecAttrService: "es.ivan.tvsp", kSecAttrAccount: n] }
    /// Si el llavero no se deja (pasa en alguna instalación sin firma normal), en un archivo cifrado por iOS mientras el móvil está apagado.
    private static func respaldo(_ n: String) -> URL { Carpetas.datos.appendingPathComponent(n + ".bin") }

    /// Otras cosas que tampoco puede ver nadie más (las claves de los aparatos de casa: Hogar.swift).
    static func guardado(_ n: String) -> Any? { leer(n) }
    static func guardar(_ n: String, _ v: [String: Any]) -> Bool { escribir(n, v) }

    private static func leer(_ n: String) -> Any? {
        var q = consulta(n), r: CFTypeRef?
        q[kSecReturnData] = true
        let d = SecItemCopyMatching(q as CFDictionary, &r) == errSecSuccess ? r as? Data : try? Data(contentsOf: respaldo(n))
        return d.flatMap { try? JSONSerialization.jsonObject(with: $0) }
    }
    private static func escribir(_ n: String, _ v: Any) -> Bool {
        guard let d = try? JSONSerialization.data(withJSONObject: v) else { return false }
        var q = consulta(n)
        var r = SecItemUpdate(q as CFDictionary, [kSecValueData: d] as CFDictionary)
        if r == errSecItemNotFound {
            q[kSecValueData] = d
            q[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlock         // (una descarga puede seguir con la pantalla bloqueada)
            r = SecItemAdd(q as CFDictionary, nil)
        }
        if r == errSecSuccess { try? FileManager.default.removeItem(at: respaldo(n)); return true }
        Registro.apuntar("El llavero no deja guardar (\(r)): en un archivo protegido")
        return (try? d.write(to: respaldo(n), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])) != nil
    }
}
