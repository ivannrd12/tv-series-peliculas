/* =============================================================================
   Hogar.swift — Las teles y los ordenadores de casa conectados con este iPhone, y hablar con ellos cifrado. Lo mismo, y explicado, en escritorio/nativo/hogar.js.
   Lo guardado (en el llavero): { id, nombre, aparatos: { id: { nombre, papel, clave, por?, no?, t } }, fuera: { id: t }, quitados: { id: [ids] } }
   ============================================================================= */
import CryptoKit
import Foundation

actor Hogar {
    static let shared = Hogar()
    static let VIEJA = 426, SIN_CONECTAR = 401, OTRA_SESION = 440
    typealias Respuesta = (codigo: Int, cuerpo: Data)
    struct Codigo: Error { let n: Int }

    // Lo guardado se lee desde cualquier sitio (la web lo pregunta sin esperar), así que va aparte y con su cerrojo
    private static let cerrojo = NSLock()
    private static var _yo: [String: Any]?
    @discardableResult private static func yo<T>(_ hacer: (inout [String: Any]) -> T) -> T {
        cerrojo.lock(); defer { cerrojo.unlock() }
        var y = _yo ?? (Cuenta.guardado("hogar") as? [String: Any]) ?? [:]
        let antes = _yo == nil ? nil : Json.texto(ordenado(y))
        if !Cifra.esHex(y["id"], 16) { y = ["id": Cifra.azar(8)] }
        let r = hacer(&y)
        if antes != Json.texto(ordenado(y)) { _ = Cuenta.guardar("hogar", y) }
        _yo = y
        return r
    }
    private static func ordenado(_ d: [String: Any]) -> [[Any]] { d.keys.sorted().map { k in [k, (d[k] as? [String: Any]).map { ordenado($0) as Any } ?? d[k]!] } }
    private static func tabla(_ y: [String: Any], _ k: String) -> [String: Any] { y[k] as? [String: Any] ?? [:] }

    static var id: String { yo { $0["id"] as? String ?? "" } }
    static func limpio(_ n: String) -> String { String(n.components(separatedBy: CharacterSet.controlCharacters.union(CharacterSet(charactersIn: "<>"))).joined().split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(40)) }
    static var nombre: String { yo { ($0["nombre"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "iPhone" } }
    static func ponerNombre(_ n: String) { yo { $0["nombre"] = limpio(n) } }
    static func de(_ x: String) -> [String: Any]? { yo { tabla($0, "aparatos")[x] as? [String: Any] } }
    static var lista: [[String: Any]] {
        yo { y in
            let l = tabla(y, "aparatos")
            return l.compactMap { k, v in
                guard let x = v as? [String: Any] else { return nil }
                var r: [String: Any] = ["id": k, "nombre": x["nombre"] ?? "", "papel": x["papel"] ?? "", "t": x["t"] ?? 0, "por": (l[x["por"] as? String ?? ""] as? [String: Any])?["nombre"] ?? ""]
                if x["no"] != nil { r["no"] = true }
                return r
            }
        }
    }
    private static func poner(_ x: String, _ d: [String: Any]?) { yo { y in var l = tabla(y, "aparatos"); l[x] = d; y["aparatos"] = l } }
    private static func cambiar(_ x: String, _ campo: String, _ v: Any?) { if var d = de(x) { d[campo] = v; poner(x, d) } }
    private static func conocer(_ x: String, nombre: String, papel: String, clave: String, por: String?) {
        var d: [String: Any] = ["nombre": limpio(nombre).isEmpty ? "Un aparato" : limpio(nombre), "papel": papel == "tele" ? "tele" : "pc", "clave": clave, "t": Int(Date().timeIntervalSince1970 * 1000)]
        if let por { d["por"] = por }
        poner(x, d); yo { y in var f = tabla(y, "fuera"); f[x] = nil; y["fuera"] = f }
    }
    /// Fuera, y que no vuelva a entrar porque otro lo presente.
    static func olvidar(_ x: String) {
        poner(x, nil)
        yo { y in var f = tabla(y, "fuera"); f[x] = Int(Date().timeIntervalSince1970); if f.count > 100, let v = f.min(by: { ($0.value as? Int ?? 0) < ($1.value as? Int ?? 0) }) { f[v.key] = nil }; y["fuera"] = f }
        Task { await shared.soltar(x) }
    }
    private static func estaFuera(_ x: String, _ por: String) -> Bool { yo { tabla($0, "fuera")[x] != nil || (tabla($0, "quitados")[por] as? [String] ?? []).contains(x) } }

    // MARK: Pedir algo a otro
    private struct Sesion { let id, sid: String; let c, s: Data; var n: UInt64 = 0 }
    private var sesiones: [String: Sesion] = [:], abriendo: [String: Task<Sesion, Error>] = [:]
    private func soltar(_ x: String) { sesiones = sesiones.filter { $0.value.id != x } }

    /// Una petición por la red de casa.
    private static func traer(_ u: String, _ cuerpo: Data? = nil, _ espera: TimeInterval) async throws -> Respuesta {
        guard let url = URL(string: u) else { throw Cifra.No("dirección rara") }
        var q = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: espera)
        if let cuerpo { q.httpMethod = "POST"; q.httpBody = cuerpo; q.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type") }
        let (d, r) = try await Red.sesion.data(for: q)
        return ((r as? HTTPURLResponse)?.statusCode ?? 0, d)
    }
    private static func json(_ d: Data) -> [String: Any] { (try? JSONSerialization.jsonObject(with: d) as? [String: Any]) ?? [:] }
    private static func datos(_ o: [String: Any]) -> Data { Data(Json.texto(o).utf8) }

    private func sesion(_ base: String, _ espera: TimeInterval) async throws -> Sesion {
        if let s = sesiones[base] { return s }
        if let t = abriendo[base] { return try await t.value }
        let t = Task { try await Self.abrir(base, espera) }
        abriendo[base] = t; defer { abriendo[base] = nil }
        let s = try await t.value
        if sesiones[base] == nil { sesiones[base] = s }
        return s
    }
    private static func abrir(_ base: String, _ espera: TimeInterval) async throws -> Sesion {
        guard let suyo = json(try await traer(base + "/hola", nil, espera).cuerpo)["id"] as? String, Cifra.esHex(suyo, 16) else { throw Codigo(n: VIEJA) }
        guard let x = de(suyo), let clave = x["clave"] as? String else { throw Codigo(n: SIN_CONECTAR) }
        let a = Cifra.azar(16), yo = id
        var o: [String: Any] = ["de": yo, "a": a, "llamo": Cifra.llamo(clave, yo, suyo, a)]; if let por = x["por"] { o["por"] = por }
        let r = try await traer(base + "/sesion", datos(o), espera), d = json(r.cuerpo)
        if r.codigo == SIN_CONECTAR { if x["por"] != nil { poner(suyo, nil) } else if x["no"] == nil { cambiar(suyo, "no", true) } }
        guard r.codigo == 200 else { throw Codigo(n: r.codigo) }
        guard Cifra.esHex(d["b"], 32), Cifra.esHex(d["s"], 32), let b = d["b"] as? String, let sid = d["s"] as? String else { throw Codigo(n: 502) }
        return Sesion(id: suyo, sid: sid, c: Cifra.sesion(clave, a, b, yo, suyo, sid, "c"), s: Cifra.sesion(clave, a, b, yo, suyo, sid, "s"))
    }

    /// Lo que se le pide a «base» (http://192.168.1.20:8738). Con cuerpo es POST. Si no contesta, lanza un error; si no están conectados, 401.
    func pedir(_ base: String, _ ruta: String, _ cuerpo: Data? = nil, espera: TimeInterval = 5) async throws -> Respuesta {
        for vez in 0... {
            let s: Sesion; do { s = try await sesion(base, espera) } catch let e as Codigo { return (e.n, Data()) }
            guard sesiones[base]?.sid == s.sid else { continue }                       // (se ha soltado mientras tanto)
            sesiones[base]!.n += 1; let n = sesiones[base]!.n
            let va = try Cifra.cerrar(s.c, n, s.sid, Cifra.juntar(["m": cuerpo == nil ? "GET" : "POST", "r": ruta, "n": Self.nombre, "p": "movil"], cuerpo))
            let r = try await Self.traer("\(base)/c?s=\(s.sid)", va, espera)
            if r.codigo != 200 {                                                       // 440: allí se ha cerrado la app y ha olvidado la sesión; se abre otra
                if sesiones[base]?.sid == s.sid { sesiones[base] = nil }
                if r.codigo == Self.OTRA_SESION && vez == 0 { continue }
                return (r.codigo, Data())
            }
            let x = try Cifra.abrir(s.s, s.sid, r.cuerpo)
            guard x.n == n else { throw Cifra.No("respuesta cambiada") }
            let p = try Cifra.separar(x.claro), suNombre = Self.limpio(p.cabecera["nombre"] as? String ?? "")
            if let y = Self.de(s.id) {
                if y["no"] != nil { Self.cambiar(s.id, "no", nil) }
                if !suNombre.isEmpty && suNombre != y["nombre"] as? String { Self.cambiar(s.id, "nombre", suNombre) }
            }
            return (p.cabecera["c"] as? Int ?? 500, p.cuerpo)
        }
        throw Cifra.No("no responde")
    }

    /// A quién conoce esa tele o ese ordenador: así se habla con los demás de casa sin otro número.
    func presentarse(_ base: String) async throws {
        let r = try await pedir(base, "/casa")
        guard r.codigo == 200, let por = sesiones[base]?.id else { return }
        let d = Self.json(r.cuerpo), fuera = (d["fuera"] as? [String] ?? []).filter { Cifra.esHex($0, 16) }.prefix(100)
        Self.yo { y in var q = Self.tabla(y, "quitados"); q[por] = Array(fuera); y["quitados"] = q }
        for x in fuera where Self.de(x)?["por"] as? String == por { Self.poner(x, nil); soltar(x) }
        for x in d["aparatos"] as? [[String: Any]] ?? [] {
            guard let k = x["id"] as? String, Cifra.esHex(k, 16), Cifra.esHex(x["k"], 64), k != Self.id, Self.de(k) == nil, !Self.estaFuera(k, por) else { continue }
            Self.conocer(k, nombre: x["nombre"] as? String ?? "", papel: x["papel"] as? String ?? "", clave: x["k"] as! String, por: por)
        }
    }

    // MARK: Conectar (el que escribe el número). avisar: { base, paso, nombre? }, como en hogar.js
    private final class Enlace { let base: String; var p = "", id = "", nombre = "", papel = "", pub = "", pubS = "", compartido = Data(); init(_ b: String) { base = b } }
    private var enlace: Enlace?
    typealias Avisar = ([String: Any]) -> Void

    func enlazar(_ base: String, _ avisar: @escaping Avisar) async {
        dejar()
        let e = Enlace(base); enlace = e
        do {
            let mia = P256.KeyAgreement.PrivateKey(); e.pub = Cifra.publica(mia)
            let r = try await Self.traer(base + "/enlazar", Self.datos(["paso": 1, "de": Self.id, "nombre": Self.nombre, "papel": "movil", "pub": e.pub]), 6), d = Self.json(r.cuerpo)
            guard enlace === e else { return }
            guard r.codigo == 200 else { return decir(e, r.codigo == 404 || r.codigo == 403 ? "vieja" : r.codigo == 429 ? "espera" : "no", avisar) }
            guard Cifra.esHex(d["id"], 16), let suyo = d["id"] as? String, let pubS = d["pub"] as? String, let p = d["p"] as? String else { throw Cifra.No("raro") }
            e.id = suyo; e.nombre = Self.limpio(d["nombre"] as? String ?? ""); e.papel = d["papel"] as? String ?? ""; e.pubS = pubS
            e.compartido = try Cifra.secreto(mia, pubS); e.p = p
            decir(e, "numero", avisar)
        } catch { decir(e, "no", avisar) }
    }
    func numero(_ texto: String, _ avisar: @escaping Avisar) async {
        let cifras = Array(texto.filter { ("0"..."9").contains($0) })
        guard let e = enlace, !e.p.isEmpty, cifras.count == 6 else { return }
        do {
            var azares: [String] = []
            for i in 1...6 {
                let n = Cifra.azar(16), c = cifras[i - 1]
                let suyo = try await Self.mandar(e, ["paso": 2, "i": i, "sobre": Cifra.sobre(n, "c", i, c, e.pub, e.pubS)])["sobre"] as? String
                let abre = try await Self.mandar(e, ["paso": 3, "i": i, "abre": n])["abre"] as? String ?? ""
                guard Cifra.esHex(abre, 32), Cifra.iguales(suyo, Cifra.sobre(abre, "s", i, c, e.pub, e.pubS)) else { throw Codigo(n: Self.SIN_CONECTAR) }
                azares += [n, abre]
            }
            let clave = Cifra.deEnlace(e.compartido, azares, Self.id, e.id, e.pub, e.pubS)
            guard Cifra.iguales(try await Self.mandar(e, ["paso": 4, "confirmo": Cifra.confirmo(clave, "c")])["confirmo"] as? String, Cifra.confirmo(clave, "s")) else { throw Codigo(n: Self.SIN_CONECTAR) }
            sesiones[e.base] = nil; soltar(e.id)
            Self.conocer(e.id, nombre: e.nombre, papel: e.papel, clave: clave, por: nil)
            try? await presentarse(e.base)
            decir(e, "hecho", avisar)
        } catch { decir(e, (error as? Codigo)?.n == Self.SIN_CONECTAR ? "mal" : "no", avisar) }
    }
    private static func mandar(_ e: Enlace, _ o: [String: Any]) async throws -> [String: Any] {
        let r = try await traer(e.base + "/enlazar", datos(o.merging(["p": e.p]) { $1 }), 6)
        guard r.codigo == 200 else { throw Codigo(n: r.codigo) }
        return json(r.cuerpo)
    }
    private func decir(_ e: Enlace, _ paso: String, _ avisar: Avisar) {
        guard enlace === e else { return }
        if paso != "numero" { enlace = nil }
        avisar(["base": e.base, "paso": paso, "nombre": e.nombre, "id": e.id])
    }
    func dejar() {
        guard let e = enlace else { return }
        enlace = nil
        if !e.p.isEmpty { Task { _ = try? await Self.mandar(e, ["paso": 0]) } }
    }
}
