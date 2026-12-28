/* =============================================================================
   PantallaWeb.swift — La ventana con la web.

   La web se sirve con un protocolo propio (tvsp://app/web/…, como en el ordenador): así
   guarda sus datos (localStorage, IndexedDB) y puede pedir cosas a otros servidores.
   window.Nativo se pone antes de que cargue. Sus funciones contestan al momento, como en
   Android: por dentro usan prompt(), lo único de WebKit que espera la respuesta.
   ============================================================================= */
import UIKit
import UniformTypeIdentifiers
import WebKit

/// Llamar a la web: Web.llamar("alListaBajada", true, "") → window.alListaBajada(true, "")
enum Web {
    static func llamar(_ funcion: String, _ args: Any?..., alAcabar: (() -> Void)? = nil) {
        let a = args.map { Json.texto($0 ?? NSNull()) }.joined(separator: ",")
        ejecutar("window.\(funcion) && window.\(funcion)(\(a)); 0", alAcabar: alAcabar)
    }
    static func ejecutar(_ js: String, alAcabar: (() -> Void)? = nil) {
        DispatchQueue.main.async {
            PantallaWeb.shared.web.evaluateJavaScript(js) { _, e in
                if let e { Registro.apuntar("Web: \((e as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? e.localizedDescription)") }
                alAcabar?()
            }
        }
    }
}

final class PantallaWeb: UIViewController, WKNavigationDelegate, WKUIDelegate, UIGestureRecognizerDelegate, UIDocumentPickerDelegate {
    static let shared = PantallaWeb()
    private var elegido: (([URL]?) -> Void)?
    private(set) var web: WKWebView!
    private let INICIO = URL(string: "tvsp://app/web/index.html")!
    private var caidas = 0

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { UIDevice.current.userInterfaceIdiom == .pad ? .all : .allButUpsideDown }

    override func loadView() {
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(Servidor(), forURLScheme: "tvsp")
        c.allowsInlineMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = []
        c.userContentController.addUserScript(WKUserScript(source: Puente.javascript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #if DEBUG
        c.userContentController.addUserScript(WKUserScript(source: "window.__errores = []; addEventListener('error', e => __errores.push(e.message + ' ' + (e.filename || '').split('/').pop() + ':' + e.lineno)); addEventListener('unhandledrejection', e => __errores.push('promesa: ' + (e.reason && (e.reason.name + ' ' + e.reason.message + ' ' + (e.reason.stack || '').split('\\n').slice(0, 3).join(' < ')) || e.reason) + ' en ' + location.hash));", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #endif
        web = WKWebView(frame: .zero, configuration: c)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isOpaque = false
        web.backgroundColor = .black
        web.scrollView.backgroundColor = .black
        web.scrollView.contentInsetAdjustmentBehavior = .never           // los bordes los reserva la web (env(safe-area-inset-…))
        web.scrollView.bounces = false
        web.allowsLinkPreview = false
        #if DEBUG
        if #available(iOS 16.4, *) { web.isInspectable = true }
        #endif
        view = web
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        // Volver: deslizar desde el borde izquierdo, como en cualquier app de iPhone
        let g = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(desdeElBorde))
        g.edges = .left
        g.delegate = self
        web.addGestureRecognizer(g)
        recargar()
    }
    /// Cargar la web desde el principio (al abrir la app y al ponerla al día).
    func recargar() { Interfaz.elegir(); web.load(URLRequest(url: INICIO)) }

    @objc private func desdeElBorde(_ g: UIScreenEdgePanGestureRecognizer) {
        guard g.state == .ended, g.translation(in: view).x > 60 || g.velocity(in: view).x > 500 else { return }
        volver()
    }
    /// Lo mismo que el botón Atrás de Android. En Inicio, sin nada abierto, no hace nada (en iOS no se sale así de una app).
    func volver() {
        Web.ejecutar("""
        (() => { if (window.alPulsarAtras && alPulsarAtras()) return;
          if (document.querySelector('.dialogo-capa') || !['', '#/inicio'].includes(location.hash) || estado.q || (!estado.perfil && estado.perfilAntes)) history.back(); })()
        """)
    }
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldBeRequiredToFailBy o: UIGestureRecognizer) -> Bool { g is UIScreenEdgePanGestureRecognizer }

    // MARK: Navegación

    func webView(_ w: WKWebView, decidePolicyFor n: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = n.request.url else { return decisionHandler(.cancel) }
        if u.scheme == "tvsp" || u.scheme == "about" || u.scheme == "blob" { return decisionHandler(.allow) }
        if n.targetFrame?.isMainFrame == false { return decisionHandler(.allow) }         // (algo incrustado en la página)
        decisionHandler(.cancel)
        abrirFuera(u)
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for n: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = n.request.url { abrirFuera(u) }
        return nil
    }
    /// YouTube, TMDB, AltStore… en su app o en Safari.
    func abrirFuera(_ u: URL) {
        guard ["http", "https", "altstore", "altstore-classic", "tel", "mailto"].contains(u.scheme ?? "") else { return }
        UIApplication.shared.open(u) { bien in
            if !bien { Web.ejecutar("nota(\((u.scheme!.hasPrefix("altstore") ? "No encuentro AltStore en este iPhone" : "No hay ninguna app para abrir esto").js))") }
        }
    }
    /// iOS cierra la web si falta memoria (por ejemplo, tras un rato con otra app): se vuelve a cargar sola.
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) {
        Registro.apuntar("iOS ha cerrado la web: se vuelve a cargar")
        caidas += 1
        DispatchQueue.main.asyncAfter(deadline: .now() + (caidas > 3 ? 3 : 0.2)) { w.load(URLRequest(url: self.INICIO)) }
    }

    // MARK: Ventanitas de JavaScript

    /// window.Nativo.loQueSea(…): llega como prompt("telon-nativo", json) y se contesta al momento.
    func webView(_ w: WKWebView, runJavaScriptTextInputPanelWithPrompt p: String, defaultText t: String?, initiatedByFrame f: WKFrameInfo, completionHandler ok: @escaping (String?) -> Void) {
        guard p == "telon-nativo", f.isMainFrame, f.securityOrigin.protocol == "tvsp", let t,
              let l = Json.leer(t) as? [Any], let funcion = l.first as? String, l.count > 1, let args = l[1] as? [Any] else { return ok(nil) }
        ok(Json.texto(["r": Puente.shared.llamar(funcion, args) ?? NSNull()]))
    }
    func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler ok: @escaping () -> Void) {
        let a = UIAlertController(title: nil, message: m, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Vale", style: .default) { _ in ok() })
        encima.present(a, animated: true)
    }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler ok: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: m, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Cancelar", style: .cancel) { _ in ok(false) })
        a.addAction(UIAlertAction(title: "Vale", style: .default) { _ in ok(true) })
        encima.present(a, animated: true)
    }
    /// «Elegir archivo» (tu lista): directamente la app Archivos, sin pasar por las fotos ni la cámara.
    @available(iOS 18.4, *)
    func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler ok: @escaping ([URL]?) -> Void) {
        let v = UIDocumentPickerViewController(forOpeningContentTypes: [.item], asCopy: true)
        v.allowsMultipleSelection = p.allowsMultipleSelection
        v.delegate = self
        elegido?(nil); elegido = ok
        encima.present(v, animated: true)
    }
    func documentPicker(_ v: UIDocumentPickerViewController, didPickDocumentsAt l: [URL]) { elegido?(l); elegido = nil }
    func documentPickerWasCancelled(_ v: UIDocumentPickerViewController) { elegido?(nil); elegido = nil }

    /// La pantalla que está delante ahora mismo.
    var encima: UIViewController { var v: UIViewController = self; while let p = v.presentedViewController, !p.isBeingDismissed { v = p }; return v }
}

/// tvsp://app/web/… → archivos de la web; tvsp://app/datos/… → la lista descargada y las carátulas de lo guardado.
final class Servidor: NSObject, WKURLSchemeHandler {
    private var vivas = Set<ObjectIdentifier>()          // (solo se toca en el hilo principal)
    private let cola = DispatchQueue(label: "servidor", qos: .userInitiated, attributes: .concurrent)
    private static let TIPOS = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "png": "image/png", "svg": "image/svg+xml",
                                "jpg": "image/jpeg", "json": "application/json", "m3u": "audio/x-mpegurl; charset=utf-8", "woff2": "font/woff2", "ttf": "font/ttf", "txt": "text/plain; charset=utf-8"]

    static func archivo(_ u: URL) -> URL? {
        let ruta = u.path                                   // (ya sin %20 ni ?v=…)
        if ruta.contains("..") { return nil }
        if ruta.hasPrefix("/web/"), let d = Interfaz.puesta { return d.appendingPathComponent(String(ruta.dropFirst(5))) }
        if ruta.hasPrefix("/web/") { return Bundle.main.bundleURL.appendingPathComponent(String(ruta.dropFirst())) }
        if ruta == "/datos/lista.m3u" { return Carpetas.lista }
        if ruta.hasPrefix("/datos/caratulas/"), ruta.hasSuffix(".jpg") { return Carpetas.caratulas.appendingPathComponent((ruta as NSString).lastPathComponent) }
        return nil
    }

    func webView(_ w: WKWebView, start t: WKURLSchemeTask) {
        let id = ObjectIdentifier(t as AnyObject), u = t.request.url!
        vivas.insert(id)
        cola.async {
            let f = Servidor.archivo(u), h = f.flatMap { try? FileHandle(forReadingFrom: $0) }
            let largo = f.flatMap { try? FileManager.default.attributesOfItem(atPath: $0.path)[.size] as? Int } ?? 0
            var cab = ["Content-Type": Servidor.TIPOS[f?.pathExtension.lowercased() ?? ""] ?? "application/octet-stream", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*"]
            if h != nil { cab["Content-Length"] = String(largo) }
            let r = HTTPURLResponse(url: u, statusCode: h == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: cab)!
            self.si(id) { t.didReceive(r) }
            // A trozos: una lista puede tener 50 MB
            while let d = autoreleasepool(invoking: { h?.readData(ofLength: 1 << 19) }), !d.isEmpty { if !self.si(id, { t.didReceive(d) }) { break } }
            try? h?.close()
            self.si(id) { t.didFinish(); self.vivas.remove(id) }
        }
    }
    func webView(_ w: WKWebView, stop t: WKURLSchemeTask) { vivas.remove(ObjectIdentifier(t as AnyObject)) }
    /// Hacerlo solo si la web no ha dejado ya de esperarlo (contestar a una petición anulada cierra la app).
    @discardableResult private func si(_ id: ObjectIdentifier, _ f: () -> Void) -> Bool { DispatchQueue.main.sync { if vivas.contains(id) { f(); return true }; return false } }
}
