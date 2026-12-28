/* =============================================================================
   HojaPartido.swift — «Datos del partido», a la derecha del vídeo (como PanelPartido.java en Android).

   Es una página de la propia app (web/panel.html), con el mismo aspecto que la ficha del partido. Lo que
   enseña lo prepara la web (reproduccion/panel.js) y llega por Nativo.panelPartido.
   ============================================================================= */
import UIKit
import WebKit

final class HojaPartido: UIView, WKNavigationDelegate, WKScriptMessageHandler {
    var alCerrar: (() -> Void)?
    private var web: WKWebView!, lista = false, html: String

    init(_ h: String) {
        html = h
        super.init(frame: .zero)
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(Servidor(), forURLScheme: "tvsp")
        c.userContentController.add(Debil(self), name: "panel")
        web = WKWebView(frame: bounds, configuration: c)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.navigationDelegate = self
        web.isOpaque = false; web.backgroundColor = UIColor(red: 0.055, green: 0.047, blue: 0.063, alpha: 1); web.scrollView.backgroundColor = web.backgroundColor
        web.scrollView.contentInsetAdjustmentBehavior = .never; web.scrollView.bounces = false; web.scrollView.isScrollEnabled = false          // (se mueve lo de dentro)
        web.allowsLinkPreview = false
        addSubview(web)
        web.load(URLRequest(url: URL(string: "tvsp://app/web/panel.html")!))
    }
    required init?(coder: NSCoder) { nil }

    func poner(_ h: String) { html = h; pintar() }
    private func pintar() { if lista { web.evaluateJavaScript("ponerPanel(\(Json.texto(html)))") { _, e in if let e { Registro.apuntar("Panel del partido: \(e.localizedDescription)") } } } }
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { lista = true; pintar() }
    /// iOS ha cerrado la página (falta de memoria): se vuelve a cargar.
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { lista = false; w.reload() }
    func webView(_ w: WKWebView, decidePolicyFor n: WKNavigationAction, decisionHandler ok: @escaping (WKNavigationActionPolicy) -> Void) { ok(n.request.url?.scheme == "tvsp" ? .allow : .cancel) }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { alCerrar?() }
    #if DEBUG
    func js(_ t: String) async -> Any? { try? await web.evaluateJavaScript(t) }
    #endif

    /// (WebKit se queda con quien escucha: que no sea la vista, o no se soltaría nunca)
    private final class Debil: NSObject, WKScriptMessageHandler {
        weak var de: HojaPartido?
        init(_ v: HojaPartido) { de = v }
        func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { de?.userContentController(c, didReceive: m) }
    }
}
