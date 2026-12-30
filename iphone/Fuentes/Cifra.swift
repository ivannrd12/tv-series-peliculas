/* =============================================================================
   Cifra.swift — Las cuentas de «los aparatos de casa»: conectar dos con un número de 6 cifras y cifrar todo lo que se dicen.
   Lo mismo, y explicado, en escritorio/nativo/cifra.js. Las dos dan los resultados de pruebas/datos/cifra.json (Prueba.swift).
   ============================================================================= */
import CryptoKit
import Foundation

enum Cifra {
    struct No: Error { let porque: String; init(_ p: String) { porque = p } }

    static func hex<D: Sequence>(_ d: D) -> String where D.Element == UInt8 { d.map { String(format: "%02x", $0) }.joined() }
    static func bytes(_ h: String) -> Data {
        var r = Data(capacity: h.count / 2), i = h.startIndex
        while i < h.endIndex, let j = h.index(i, offsetBy: 2, limitedBy: h.endIndex), let b = UInt8(h[i..<j], radix: 16) { r.append(b); i = j }
        return r
    }
    static func esHex(_ t: Any?, _ n: Int) -> Bool { (t as? String)?.range(of: "^[0-9a-f]{\(n)}$", options: .regularExpression) != nil }
    static func azar(_ n: Int) -> String { hex((0..<n).map { _ in UInt8.random(in: 0...255) }) }       // (el azar de Swift es el del sistema, que sirve para claves)

    static func hmac(_ clave: Data, _ texto: Data) -> Data { Data(HMAC<SHA256>.authenticationCode(for: texto, using: SymmetricKey(data: clave))) }
    static func hkdf(_ secreto: Data, _ sal: Data, _ info: String) -> Data { hmac(hmac(sal.isEmpty ? Data(count: 32) : sal, secreto), Data(info.utf8) + [1]) }
    static func iguales(_ a: String?, _ b: String) -> Bool {
        guard let x = a.map({ Array($0.utf8) }), case let y = Array(b.utf8), x.count == y.count else { return false }
        return zip(x, y).reduce(UInt8(0)) { $0 | ($1.0 ^ $1.1) } == 0
    }

    // MARK: Conectar
    static func publica(_ k: P256.KeyAgreement.PrivateKey) -> String { hex(k.publicKey.derRepresentation) }
    static func secreto(_ mia: P256.KeyAgreement.PrivateKey, _ publica: String) throws -> Data {
        try mia.sharedSecretFromKeyAgreement(with: P256.KeyAgreement.PublicKey(derRepresentation: bytes(publica))).withUnsafeBytes { Data($0) }
    }
    static func sobre(_ n: String, _ quien: String, _ i: Int, _ cifra: Character, _ pubC: String, _ pubS: String) -> String { hex(hmac(bytes(n), Data("telon1|\(quien)|\(i)|\(cifra)|\(pubC)|\(pubS)".utf8))) }
    static func deEnlace(_ compartido: Data, _ azares: [String], _ idC: String, _ idS: String, _ pubC: String, _ pubS: String) -> String {
        hex(hkdf(compartido, Data(SHA256.hash(data: Data(azares.joined().utf8))), "telon1 enlace|\(idC)|\(idS)|\(pubC)|\(pubS)"))
    }
    static func confirmo(_ clave: String, _ quien: String) -> String { hex(hmac(bytes(clave), Data("telon1 confirmo|\(quien)".utf8))) }

    // MARK: Hablar
    static func llamo(_ clave: String, _ idC: String, _ idS: String, _ a: String) -> String { hex(hmac(bytes(clave), Data("telon1 llamo|\(idC)|\(idS)|\(a)".utf8))) }
    static func sesion(_ clave: String, _ a: String, _ b: String, _ idC: String, _ idS: String, _ sid: String, _ sentido: String) -> Data { hkdf(bytes(clave), Data((a + b).utf8), "telon1 sesion|\(idC)|\(idS)|\(sid)|\(sentido)") }
    private static func ocho(_ n: UInt64) -> Data { withUnsafeBytes(of: n.bigEndian) { Data($0) } }
    static func cerrar(_ clave: Data, _ n: UInt64, _ sid: String, _ claro: Data) throws -> Data {
        let c = try AES.GCM.seal(claro, using: SymmetricKey(data: clave), nonce: AES.GCM.Nonce(data: Data(count: 4) + ocho(n)), authenticating: Data(sid.utf8))
        return ocho(n) + c.ciphertext + c.tag
    }
    /// Si alguien lo ha tocado, o no es para nosotros, falla.
    static func abrir(_ clave: Data, _ sid: String, _ b: Data) throws -> (n: UInt64, claro: Data) {
        let b = Data(b)
        guard b.count >= 24 else { throw No("corto") }
        let n = b.prefix(8).reduce(UInt64(0)) { $0 << 8 | UInt64($1) }
        let caja = try AES.GCM.SealedBox(nonce: AES.GCM.Nonce(data: Data(count: 4) + b.prefix(8)), ciphertext: b.subdata(in: 8..<(b.count - 16)), tag: b.suffix(16))
        return (n, try AES.GCM.open(caja, using: SymmetricKey(data: clave), authenticating: Data(sid.utf8)))
    }
    /// Lo que va dentro: una línea con los datos y, detrás, el contenido tal cual.
    static func juntar(_ cabecera: [String: Any], _ cuerpo: Data?) -> Data { Data((Json.texto(cabecera) + "\n").utf8) + (cuerpo ?? Data()) }
    static func separar(_ b: Data) throws -> (cabecera: [String: Any], cuerpo: Data) {
        let b = Data(b)
        guard let i = b.firstIndex(of: 10), let c = try JSONSerialization.jsonObject(with: b.subdata(in: 0..<i)) as? [String: Any] else { throw No("sin cabecera") }
        return (c, b.subdata(in: (i + 1)..<b.count))
    }
}
