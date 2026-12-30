/* =============================================================================
   Puente.swift — window.Nativo en el iPhone: cada función de la web, a su sitio.
   La lista de funciones es la misma que en Android (web/js/puente.js la explica). Las que
   iOS no permite (teles sin Telón, abrirse al encender…) no están, y la web no las ofrece.
   ============================================================================= */
import UIKit

final class Puente {
    static let shared = Puente()
    static var version: String { Interfaz.version }
    /// De un aviso pulsado: lo que la web tiene que abrir (Nativo.pendiente()).
    var pendiente = ""

    static let FUNCIONES = ["esTele", "nombre", "version", "salir", "diagnostico", "miDireccion", "tipoInstalacion",
        "reproducir", "panelPartido", "avisoPartido", "bajarLista", "borrarListaLeida", "pedirWeb", "pedirWebCon", "mandarWeb", "sistema", "soy", "ponerNombre", "enlazados", "olvidarAparato", "enlazar", "enlazarNumero", "enlazarDejar", "presentarse", "casa",
        "mirarInicio", "listaPendiente", "pendiente",
        "guardarCuenta", "guardarCuentaDe", "hayCuenta", "completar", "espacioLibre", "ocupa",
        "descargar", "descargas", "descargada", "borrarDescarga", "pausarDescarga",
        "programarGrabacion", "grabaciones", "borrarGrabacion", "pararGrabacion", "elegirCarpeta", "videosDeCarpeta",
        "programarAvisos", "avisosGol", "vigilarCuenta", "historialCuenta", "borrarHistorialCuenta", "buscarTeles", "voz", "abrirAjustesDelMovil", "compartirTexto",
        "versionInstalada", "actualizar", "cancelarActualizar", "interfazBien"]

    static let javascript = """
    (() => {
      const N = { iphone: true };
      for (const m of \(Json.texto(FUNCIONES))) N[m] = (...a) => { const r = prompt("telon-nativo", JSON.stringify([m, a])); return r === null ? undefined : JSON.parse(r).r ?? undefined; };
      Object.defineProperty(window, "Nativo", { value: Object.freeze(N) });
    })();
    """

    func llamar(_ f: String, _ a: [Any]) -> Any? {
        func t(_ i: Int) -> String { i < a.count ? (a[i] as? String ?? (a[i] as? NSNumber)?.stringValue ?? "") : "" }
        switch f {
        // El aparato
        case "esTele": return false
        case "nombre": return Hogar.nombre
        case "version": return Puente.version
        // Poner al día la interfaz (la app entera, iOS no deja): Interfaz.swift
        case "versionInstalada": return Interfaz.propia
        case "actualizar": Interfaz.actualizar(Json.objeto(t(0)))
        case "cancelarActualizar": Interfaz.cancelar()
        case "interfazBien": Interfaz.bien()
        case "salir": return nil                                     // (en iOS una app no se cierra sola)
        case "diagnostico": return Registro.texto
        case "miDireccion": return ""
        case "tipoInstalacion": return "iphone"
        case "espacioLibre":
            return (try? Carpetas.videos.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage) ?? 0
        case "ocupa":
            let mide = { (d: URL) -> Int in
                (FileManager.default.enumerator(at: d, includingPropertiesForKeys: [.totalFileAllocatedSizeKey])?.compactMap { ($0 as? URL).flatMap { try? $0.resourceValues(forKeys: [.totalFileAllocatedSizeKey]).totalFileAllocatedSize } } ?? []).reduce(0, +)
            }
            let casa = URL(fileURLWithPath: NSHomeDirectory()), temporal = mide(casa.appendingPathComponent("Library/Caches")) + mide(casa.appendingPathComponent("tmp"))
            return Json.texto(["app": mide(Bundle.main.bundleURL), "datos": max(0, mide(casa) - temporal), "temporal": temporal])
        case "compartirTexto":
            let s = UIActivityViewController(activityItems: [t(0)], applicationActivities: nil), v = PantallaWeb.shared.encima
            s.popoverPresentationController?.sourceView = v.view
            s.popoverPresentationController?.sourceRect = CGRect(x: v.view.bounds.midX, y: v.view.bounds.maxY - 80, width: 1, height: 1)
            v.present(s, animated: true)
        // Vídeo
        case "reproducir": Reproductor.abrir(Json.objeto(Cuenta.completar(t(0))))
        case "panelPartido": Reproductor.panelPartido(t(0), t(1), Double(t(2)) ?? 0)
        case "avisoPartido": Reproductor.actual?.avisoPartido(t(0))
        // Lista y red
        case "bajarLista": Red.bajarLista(t(0))
        case "borrarListaLeida": Red.borrarListaLeida()
        case "pedirWeb": Red.pedirWeb(a.first ?? "", t(1), [:])
        case "pedirWebCon": Red.pedirWeb(a.first ?? "", t(1), Json.objeto(t(2)).compactMapValues { $0 as? String })
        // Los aparatos de casa: Hogar.swift
        case "soy": return Hogar.id
        case "ponerNombre": Hogar.ponerNombre(t(0))
        case "enlazados": return Json.texto(Hogar.lista)
        case "olvidarAparato": Hogar.olvidar(t(0))
        case "enlazar": let b = t(0); Task { await Hogar.shared.enlazar(b) { Web.llamar("alEnlazar", $0) } }
        case "enlazarNumero": let n = t(0); Task { await Hogar.shared.numero(n) { Web.llamar("alEnlazar", $0) } }
        case "enlazarDejar": Task { await Hogar.shared.dejar() }
        case "presentarse": let b = t(0); Task { try? await Hogar.shared.presentarse(b) }
        case "casa":
            let id = a.first ?? "", base = t(1), ruta = t(2), cuerpo = (a.count > 3 ? a[3] as? String : nil).map { Data($0.utf8) }, ms = Double(t(4)) ?? 5000
            Task {
                do {
                    let r = try await Hogar.shared.pedir(base, ruta, cuerpo, espera: max(1, ms / 1000))
                    Web.llamar("alRespuestaWeb", id, r.codigo == 200, r.codigo == 200 ? String(decoding: r.cuerpo, as: UTF8.self) : "HTTP \(r.codigo)")
                } catch { Web.llamar("alRespuestaWeb", id, false, (error as? URLError).map { Red.frase($0) } ?? "no responde") }
            }
        case "mandarWeb": Red.mandarWeb(a.first ?? "", t(1), t(2))
        case "sistema":
            var u = utsname(); uname(&u)
            let modelo = withUnsafeBytes(of: &u.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
            return "\(modelo), iOS \(UIDevice.current.systemVersion)"
        case "mirarInicio":
            let id = a.first ?? "", n = max(1024, min(1_000_000, Int(t(2)) ?? 0))
            MiraInicio.mirar(Cuenta.completar(t(1)), n) { Web.llamar("alMirarInicio", id, $0) }
        case "listaPendiente": return ""
        case "pendiente": defer { pendiente = "" }; return pendiente
        // Cuenta protegida
        case "guardarCuenta": return Cuenta.guardar(t(0), t(1))
        case "guardarCuentaDe": return Cuenta.guardarDe(t(0), t(1), t(2))
        case "hayCuenta": return Cuenta.hay
        case "completar": return Cuenta.completar(t(0))
        // Descargas
        case "descargar": Descargas.shared.descargar(Json.objeto(t(0)))
        case "descargas": return Descargas.shared.paraLaWeb()
        case "descargada": return Descargas.shared.descargada(t(0))
        case "borrarDescarga": Descargas.shared.borrar(t(0))
        case "pausarDescarga": Descargas.shared.pausar(t(0), (a.last as? NSNumber)?.boolValue ?? true)
        // Grabaciones y «Tus vídeos»
        case "programarGrabacion": return Grabadora.shared.programar(Json.objeto(t(0)))
        case "grabaciones": return Grabadora.shared.paraLaWeb
        case "borrarGrabacion": Grabadora.shared.borrar(t(0))
        case "pararGrabacion": Grabadora.shared.parar()
        case "elegirCarpeta": Carpeta.elegir()
        case "videosDeCarpeta": Carpeta.videos(t(0))
        // Avisos y teles
        case "avisosGol": Vigia.shared.avisosGol(t(0))
        case "vigilarCuenta": Vigia.shared.vigilarCuenta(t(0))
        case "historialCuenta": return Vigia.shared.historial
        case "borrarHistorialCuenta": Vigia.shared.borrarHistorial()
        case "abrirAjustesDelMovil": if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) }
        case "programarAvisos": Avisos.shared.programar(Json.lista(t(0)))
        case "buscarTeles": Teles.buscar()
        case "voz": Voz.escuchar()
        default: Registro.apuntar("La web ha pedido algo que aquí no hay: \(f)")
        }
        return nil
    }
}
