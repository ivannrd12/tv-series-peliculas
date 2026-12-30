/* =============================================================================
   Vigia.swift — Avisos de gol de tus equipos y vigilancia de la cuenta, en el iPhone.

   Lo que decide qué avisar es EL MISMO código que en el ordenador (escritorio/nativo/goles.js y
   vigilancia.js), que iOS sabe ejecutar; aquí solo se le da lo que en el ordenador le da Node:
   pedir a internet, guardar, un reloj y poner la notificación.

   Cuándo funciona:
     · con Telón abierto, siempre;
     · con el iPhone bloqueado o en otra app, mientras juegue un equipo tuyo (o le falte poco): Telón se queda
       despierto (Despierto) hasta que acabe, para avisar del gol en el momento;
     · el resto del tiempo, cuando iOS le deja mirar un instante (BGAppRefreshTask): puede llegar tarde;
     · si se cierra Telón del todo (deslizándolo hacia arriba), nada: iOS no lo deja sin un servidor propio.
   ============================================================================= */
import BackgroundTasks
import JavaScriptCore
import UIKit
import UserNotifications

final class Vigia {
    static let shared = Vigia()
    static let TAREA = "es.ivan.tvsp.mirar"
    private let js = JSContext()!
    private var goles: JSValue?, cuenta: JSValue?

    private init() {
        js.exceptionHandler = { _, e in Registro.apuntar("Avisos: \(e?.toString() ?? "?")") }
        let leer: @convention(block) (String) -> String = { UserDefaults.standard.string(forKey: "vigia-" + $0) ?? "" }
        let guardar: @convention(block) (String, String) -> Void = { UserDefaults.standard.set($1, forKey: "vigia-" + $0) }
        let apuntar: @convention(block) (String) -> Void = { Registro.apuntar($0) }
        let completar: @convention(block) (String) -> String = { Cuenta.completar($0) }
        let hay: @convention(block) () -> Bool = { Cuenta.hay }
        let pedir: @convention(block) (String, Double, JSValue, JSValue) -> Void = { u, espera, ok, no in
            guard let q = Red.peticion(u, espera: espera > 0 ? espera / 1000 : 12) else { no.call(withArguments: ["dirección rara"]); return }
            Red.sesion.dataTask(with: q) { d, r, e in
                let bien = e == nil && (200..<300).contains((r as? HTTPURLResponse)?.statusCode ?? 0), t = d.map { String(decoding: $0, as: UTF8.self) } ?? ""
                DispatchQueue.main.async { _ = bien ? ok.call(withArguments: [t]) : no.call(withArguments: [e.map(Red.frase) ?? "no quiere"]) }
            }.resume()
        }
        let casa: @convention(block) (String, JSValue) -> Void = { base, ok in
            Task { let r = try? await Hogar.shared.pedir(base, "/viendo", espera: 2); DispatchQueue.main.async { ok.call(withArguments: [r?.codigo == 200 ? String(decoding: r!.cuerpo, as: UTF8.self) : "null"]) } }
        }
        let yo: @convention(block) () -> String = { Hogar.id }
        let dentro: @convention(block) (JSValue, Double) -> Void = { f, ms in DispatchQueue.main.asyncAfter(deadline: .now() + max(0, ms) / 1000) { f.call(withArguments: []) } }
        let avisar: @convention(block) (String, String, [String]) -> Void = { t, x, l in Avisos.shared.deEquipo(t, x, l) }
        let partido: @convention(block) () -> Double = { Reproductor.partido }
        let usando: @convention(block) () -> Bool = { Reproductor.actual?.e.usaLaCuenta == true && Reproductor.actual?.e.visto != nil || Grabadora.shared.estaGrabando }
        pon("leer", leer); pon("guardar", guardar); pon("apuntar", apuntar); pon("completar", completar); pon("hay", hay); pon("pedir", pedir); pon("dentro", dentro); pon("avisar", avisar); pon("partido", partido); pon("usando", usando); pon("casa", casa); pon("yo", yo)
        js.evaluateScript("""
        let _n = 0; const _vivos = new Set();
        const setTimeout = (f, ms) => { const n = ++_n; _vivos.add(n); _dentro(() => { if (_vivos.delete(n)) f(); }, ms || 0); return n; }, clearTimeout = n => { _vivos.delete(n); };
        const _piezas = {
          "./almacen": { leer: (k, d) => { try { return JSON.parse(_leer(k)); } catch (e) { return d; } }, guardar: (k, v) => _guardar(k, JSON.stringify(v)) },
          "./registro": { apuntar: t => _apuntar(t) },
          "./cuenta": { hay: () => _hay(), completar: t => _completar(t) },
          "./hogar": { id: () => _yo() }, "./receptor": { viendoEnCasa: b => new Promise(ok => _casa(b, t => ok(JSON.parse(t)))) },
          "./red": { obtener: (u, o = {}) => new Promise((ok, no) => _pedir(u, o.espera || 0, t => ok({ texto: t }), e => no(new Error(e)))) },
        };
        var _modulo = texto => { const m = { exports: {} }; new Function("module", "require", texto)(m, n => _piezas[n]); return m.exports; };
        """)
        goles = cargar("goles"); cuenta = cargar("vigilancia")
        goles?.invokeMethod("configurar", withArguments: [js.evaluateScript("({ notificar: (t, x, _, l) => _avisar(t, x || '', l || []), partidoQueSeVe: () => _partido() })")!])
        cuenta?.invokeMethod("configurar", withArguments: [js.evaluateScript("({ notificar: (t, x) => _avisar(t, x || '', []), usandoCuenta: () => _usando(), aqui: 'Este iPhone' })")!])
    }
    private func cargar(_ n: String) -> JSValue? {
        guard let f = Bundle.main.url(forResource: n, withExtension: "js"), let t = try? String(contentsOf: f, encoding: .utf8) else { Registro.apuntar("Falta \(n).js"); return nil }
        return js.objectForKeyedSubscript("_modulo")?.call(withArguments: [t])
    }
    private func pon<T>(_ n: String, _ bloque: T) { js.setObject(unsafeBitCast(bloque, to: AnyObject.self), forKeyedSubscript: "_\(n)" as NSString) }

    func empezar() { goles?.invokeMethod("empezar", withArguments: []); cuenta?.invokeMethod("empezar", withArguments: []) }
    func avisosGol(_ json: String) {
        goles?.invokeMethod("avisosGol", withArguments: [json])
        if activo { Avisos.shared.pedirPermiso() }
    }
    func vigilarCuenta(_ json: String) { cuenta?.invokeMethod("vigilarCuenta", withArguments: [json]); if vigila { Avisos.shared.pedirPermiso() } }
    var historial: String { cuenta?.invokeMethod("historial", withArguments: [])?.toString() ?? "[]" }
    func borrarHistorial() { cuenta?.invokeMethod("borrarHistorial", withArguments: []) }
    func heCerrado() { cuenta?.invokeMethod("heCerrado", withArguments: []) }
    private var activo: Bool { goles?.invokeMethod("activo", withArguments: [])?.toBool() ?? false }
    private var vigila: Bool { cuenta?.invokeMethod("activo", withArguments: [])?.toBool() ?? false }
    /// Segundos hasta que juegue un equipo tuyo (0: ya juega; negativo: hoy no).
    private var falta: Double { goles?.invokeMethod("falta", withArguments: [])?.toDouble() ?? -1 }

    // MARK: Con la app en segundo plano

    /// Al salir de la app: ¿hay que quedarse despierto por un partido? Y se pide a iOS que deje mirar de vez en cuando.
    func alSalir() {
        let f = activo ? falta : -1
        Despierto.shared.poner("goles", f >= 0 && f < 3 * 3600)
        if Despierto.shared.si { seguirDespierto() }
        pedirRato(f)
    }
    func alVolver() { Despierto.shared.poner("goles", false) }
    /// Mientras se está en segundo plano por un partido: en cuanto acabe, a dormir.
    private func seguirDespierto() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 120) {
            guard UIApplication.shared.applicationState == .background else { return }
            let f = self.activo ? self.falta : -1
            Despierto.shared.poner("goles", f >= 0 && f < 3 * 3600)
            if Despierto.shared.si { self.seguirDespierto() }
        }
    }
    /// (se registra al arrancar la app, antes de que acabe de abrirse: lo exige iOS)
    static func registrar() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: TAREA, using: .main) { t in
            var dicho = false                                  // (iOS solo admite que se diga una vez, y puede acabar el tiempo a la vez que el trabajo)
            let fin = { (b: Bool) in DispatchQueue.main.async { if !dicho { dicho = true; t.setTaskCompleted(success: b) } } }
            t.expirationHandler = { fin(false) }
            shared.pedirRato(shared.activo ? shared.falta : -1)
            shared.mirarAhora { fin(true) }
        }
    }
    private func pedirRato(_ falta: Double) {
        guard activo || vigila else { return }
        let q = BGAppRefreshTaskRequest(identifier: Self.TAREA)
        q.earliestBeginDate = Date(timeIntervalSinceNow: falta > 0 ? min(falta, vigila ? 900 : falta) : 900)
        try? BGTaskScheduler.shared.submit(q)
    }
    private func mirarAhora(_ ok: @escaping () -> Void) {
        let grupo = DispatchGroup()
        for m in [activo ? goles : nil, vigila ? cuenta : nil].compactMap({ $0 }) {
            grupo.enter()
            var dicho = false
            let fin: @convention(block) (JSValue?) -> Void = { _ in if !dicho { dicho = true; grupo.leave() } }
            let f = JSValue(object: unsafeBitCast(fin, to: AnyObject.self), in: js)!
            if let p = m.invokeMethod("ahora", withArguments: []), p.isObject { p.invokeMethod("then", withArguments: [f, f]) } else { fin(nil) }
        }
        grupo.notify(queue: .main, execute: ok)
    }
    #if DEBUG
    var paraProbar: String { "goles \(goles != nil && goles!.isObject) cuenta \(cuenta != nil && cuenta!.isObject)" }
    func probarGol() async -> String { await withCheckedContinuation { c in mirarAhora { c.resume(returning: UserDefaults.standard.string(forKey: "vigia-goles-dia") ?? "") } } }
    #endif
}
