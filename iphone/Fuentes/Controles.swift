/* =============================================================================
   Controles.swift — Lo que se ve encima del vídeo (como PanelTactil.java en Android).

     Arriba:  volver, el título en grande y el capítulo (o lo que echan)
     Centro:  −10 s, pausa, +10 s; en un canal, además, el anterior y el siguiente a los lados
     Abajo:   la línea de tiempo y, con su nombre, los botones. En un canal, la derecha del todo es el directo
              y hacia la izquierda está lo que se puede retroceder

   Un toque los enseña o los esconde; se van solos a los 3,5 s. Doble toque a un lado: 10 s.
   En un canal, deslizar arriba o abajo cambia de canal. Pellizcar llena la pantalla.
   ============================================================================= */
import UIKit

enum Letra {
    private static let puestas: Void = {
        for f in ["titulos", "texto"] { CTFontManagerRegisterFontsForURL(Bundle.main.bundleURL.appendingPathComponent("web/fuentes/\(f).ttf") as CFURL, .process, nil) }
    }()
    static func titulo(_ t: CGFloat) -> UIFont { _ = puestas; return UIFont(name: "TelonTitulos", size: t) ?? .systemFont(ofSize: t, weight: .heavy) }
    static func texto(_ t: CGFloat, negrita: Bool = false) -> UIFont { _ = puestas; return negrita ? .systemFont(ofSize: t, weight: .semibold) : UIFont(name: "TelonTexto", size: t) ?? .systemFont(ofSize: t) }
}
extension UIColor {
    /// El rojo del telón (--telon en web/estilo.css).
    static let telon = UIColor(red: 0xD9 / 255, green: 0x0F / 255, blue: 0x2F / 255, alpha: 1)
    convenience init?(hex: String) {
        guard let n = Int(hex.replacingOccurrences(of: "#", with: ""), radix: 16) else { return nil }
        self.init(red: CGFloat(n >> 16 & 255) / 255, green: CGFloat(n >> 8 & 255) / 255, blue: CGFloat(n & 255) / 255, alpha: 1)
    }
}

/// HTML sencillo de la web (<b> <br> <font color> <small> <tt>) → texto con formato.
enum Html {
    static func texto(_ html: String, base: CGFloat = 15) -> NSAttributedString {
        let r = NSMutableAttributedString(), re = try! NSRegularExpression(pattern: "<([^>]+)>|([^<]+)"), ns = html as NSString
        var b = 0, chico = 0, fijo = 0, colores: [UIColor] = []
        let p = NSMutableParagraphStyle(); p.lineSpacing = 3
        re.enumerateMatches(in: html, range: NSRange(location: 0, length: ns.length)) { m, _, _ in
            guard let m else { return }
            if m.range(at: 1).location != NSNotFound {
                let e = ns.substring(with: m.range(at: 1)).lowercased(), n = e.split(separator: " ").first.map(String.init) ?? e
                switch n {
                case "br", "br/": r.append(NSAttributedString(string: "\n", attributes: [.font: Letra.texto(base), .paragraphStyle: p]))
                case "b": b += 1; case "/b": b = max(0, b - 1)
                case "small": chico += 1; case "/small": chico = max(0, chico - 1)
                case "tt": fijo += 1; case "/tt": fijo = max(0, fijo - 1)
                case "font": colores.append(e.range(of: "#[0-9a-f]{6}", options: .regularExpression).flatMap { UIColor(hex: String(e[$0])) } ?? .white)
                case "/font": _ = colores.popLast()
                default: break
                }
                return
            }
            var t = ns.substring(with: m.range(at: 2))
            for (a, c) in [("&nbsp;", "\u{a0}"), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", "\""), ("&#39;", "'"), ("&amp;", "&")] { t = t.replacingOccurrences(of: a, with: c) }
            let tam = chico > 0 ? base - 3 : base
            let f: UIFont = fijo > 0 ? .monospacedSystemFont(ofSize: tam - 1.5, weight: b > 0 ? .bold : .regular) : Letra.texto(tam, negrita: b > 0)
            r.append(NSAttributedString(string: t, attributes: [.font: f, .foregroundColor: colores.last ?? .white, .paragraphStyle: p]))
        }
        return r
    }
}

func reloj(_ s: Double) -> String {
    let s = max(0, Int(s)), h = s / 3600
    return h > 0 ? String(format: "%d:%02d:%02d", h, s % 3600 / 60, s % 60) : String(format: "%d:%02d", s / 60, s % 60)
}
private func horaDe(_ t: Double) -> String { let f = DateFormatter(); f.dateFormat = "HH:mm"; return f.string(from: Date(timeIntervalSince1970: t)) }

final class Controles: UIView, UITableViewDataSource, UITableViewDelegate {
    static let NO_GESTOS = 77
    private unowned let r: Reproductor
    private(set) var bloqueado = false
    private var arrastrando = false, esDirecto = false, ocultar: DispatchWorkItem?, saltado = 0, ultimoSalto = Date.distantPast

    private let capa = UIView(), sombra = CAGradientLayer()
    private let titulo = UILabel(), sub = UILabel(), izq = UILabel(), der = UILabel(), globo = UILabel()
    private let barra = UISlider(), centro = UIStackView(), acciones = UIStackView()
    private let play = UIButton(type: .system), antes = UIButton(type: .system), despues = UIButton(type: .system), menos = UIButton(type: .system), mas = UIButton(type: .system)
    private let rueda = UIActivityIndicatorView(style: .large), mensaje = UILabel(), cajaMensaje = UIStackView()
    private let candado = UIButton(type: .system), pulso = UILabel(), nota = Relleno(), avisoArriba = Relleno()
    private var bDirecto, bGrabar, bCanales, bPartido, bSiguiente, bMas, bTele, bBloquear: UIButton!
    private var panel: UIView?, cualPanel = "", tabla: UITableView?, tarjeta: UIButton!
    private var textoPanel: UITextView?, hoja: HojaPartido?

    init(_ r: Reproductor) {
        self.r = r
        super.init(frame: .zero)
        montar()
    }
    required init?(coder: NSCoder) { fatalError() }

    // MARK: Montar

    private func montar() {
        capa.frame = bounds; capa.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        sombra.colors = [0.85, 0.25, 0.25, 0.95].map { UIColor(white: 0, alpha: $0).cgColor }
        sombra.locations = [0, 0.35, 0.6, 1]
        capa.layer.addSublayer(sombra)
        addSubview(capa)

        // --- Arriba: volver y qué se está viendo ---
        let volver = icono("chevron.left", 22, "Volver") { [weak self] in self?.r.salir() }
        titulo.font = Letra.titulo(27); titulo.textColor = .white
        sub.font = Letra.texto(14); sub.textColor = UIColor(white: 1, alpha: 0.85)
        let textos = UIStackView(arrangedSubviews: [titulo, sub]); textos.axis = .vertical; textos.spacing = 1
        let pequeno = icono("pip.enter", 20, "Verlo en pequeño y seguir en la app") { [weak self] in self?.r.minimizar() }
        pequeno.widthAnchor.constraint(equalToConstant: 48).isActive = true; pequeno.heightAnchor.constraint(equalToConstant: 48).isActive = true
        textos.setContentHuggingPriority(.init(1), for: .horizontal); titulo.setContentCompressionResistancePriority(.defaultLow, for: .horizontal); sub.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        let arriba = UIStackView(arrangedSubviews: [volver, textos, pequeno]); arriba.alignment = .center; arriba.spacing = 6
        volver.widthAnchor.constraint(equalToConstant: 48).isActive = true; volver.heightAnchor.constraint(equalToConstant: 48).isActive = true

        // --- Centro ---
        for (b, n, t) in [(antes, 26.0, 60.0), (menos, 30, 64), (play, 32, 78), (mas, 30, 64), (despues, 26, 60)] {
            b.tintColor = .white
            b.setPreferredSymbolConfiguration(.init(pointSize: n, weight: .semibold), forImageIn: .normal)
            b.widthAnchor.constraint(equalToConstant: t).isActive = true; b.heightAnchor.constraint(equalToConstant: t).isActive = true
            centro.addArrangedSubview(b)
        }
        play.backgroundColor = .white; play.tintColor = .black; play.layer.cornerRadius = 39          // el botón principal es blanco, como en toda la app
        play.addAction(UIAction { [weak self] _ in self?.r.pausa(); self?.mostrar() }, for: .touchUpInside)
        for (b, icono, nombre, f) in [(antes, "chevron.down", "Canal anterior", { [weak self] in self?.r.canal(-1) }), (despues, "chevron.up", "Canal siguiente", { [weak self] in self?.r.canal(1) }),
                                      (menos, "gobackward.10", "Diez segundos atrás", { [weak self] in self?.r.saltar(-10) }), (mas, "goforward.10", "Diez segundos adelante", { [weak self] in self?.r.saltar(10) })] as [(UIButton, String, String, () -> Void)] {
            b.setImage(UIImage(systemName: icono), for: .normal); b.accessibilityLabel = nombre
            b.addAction(UIAction { [weak self] _ in f(); self?.mostrar() }, for: .touchUpInside)
        }
        centro.spacing = 34; centro.alignment = .center

        // --- Abajo: la línea de tiempo y, debajo, los botones con su nombre ---
        for l in [izq, der] { l.font = .monospacedDigitSystemFont(ofSize: 13, weight: .medium); l.textColor = .white; l.setContentCompressionResistancePriority(.required, for: .horizontal); l.setContentHuggingPriority(.required, for: .horizontal) }
        der.textColor = UIColor(white: 1, alpha: 0.8)
        barra.minimumTrackTintColor = .telon; barra.maximumTrackTintColor = UIColor(white: 1, alpha: 0.4)
        barra.accessibilityLabel = "Línea de tiempo"
        barra.setThumbImage(Self.bola(15), for: .normal); barra.setThumbImage(Self.bola(22), for: .highlighted)
        barra.addAction(UIAction { [weak self] _ in self?.arrastrar(true) }, for: .touchDown)
        barra.addAction(UIAction { [weak self] _ in guard let self else { return }; self.globo.text = self.donde }, for: .valueChanged)
        barra.addAction(UIAction { [weak self] _ in guard let self, self.arrastrando else { return }; if self.esDirecto { self.r.irAtras(self.atrasDeLaBarra) } else { self.r.irA(Double(self.barra.value) * self.r.e.dur) }; self.arrastrar(false) }, for: [.touchUpInside, .touchUpOutside, .touchCancel])
        let linea = UIStackView(arrangedSubviews: [izq, barra, der]); linea.alignment = .center; linea.spacing = 12
        linea.heightAnchor.constraint(equalToConstant: 34).isActive = true

        bDirecto = conNombre("forward.end.alt.fill", "Al directo") { [weak self] in self?.r.alDirecto() }
        bGrabar = conNombre("record.circle", "Grabar") { [weak self] in self?.r.grabar() }
        bSiguiente = conNombre("forward.end.fill", "Siguiente") { [weak self] in self?.r.siguiente() }
        bCanales = conNombre("list.bullet", "Canales") { [weak self] in self?.abrirCanales() }
        bPartido = conNombre("soccerball", "Partido") { [weak self] in self?.abrirPartido() }
        bMas = conNombre("slider.horizontal.3", "Audio y más") {}
        bMas.showsMenuAsPrimaryAction = true
        bMas.menu = UIMenu(children: [UIDeferredMenuElement.uncached { [weak self] ok in ok(self?.opciones() ?? []) }])
        bTele = conNombre("tv.badge.wifi", "Transmitir") {}
        bTele.showsMenuAsPrimaryAction = true
        bBloquear = conNombre("lock", "Bloquear") { [weak self] in self?.bloquear(true) }
        let hueco = UIView(); hueco.setContentHuggingPriority(.init(1), for: .horizontal)
        for v in [bDirecto, bSiguiente, bPartido, bCanales, bGrabar, hueco, bMas, bTele, bBloquear] as [UIView] { acciones.addArrangedSubview(v) }
        acciones.spacing = 2; acciones.alignment = .center
        let abajo = UIStackView(arrangedSubviews: [linea, acciones]); abajo.axis = .vertical; abajo.spacing = 0

        for v in [arriba, centro, abajo] { v.translatesAutoresizingMaskIntoConstraints = false; capa.addSubview(v) }
        let g = capa.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            arriba.topAnchor.constraint(equalTo: g.topAnchor, constant: 10), arriba.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 4), arriba.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -16),
            centro.centerXAnchor.constraint(equalTo: capa.centerXAnchor), centro.centerYAnchor.constraint(equalTo: capa.centerYAnchor),
            abajo.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 14), abajo.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -14), abajo.bottomAnchor.constraint(equalTo: capa.bottomAnchor, constant: -14),
        ])

        // --- Lo que se ve aunque los controles estén escondidos ---
        rueda.color = .white; rueda.hidesWhenStopped = true
        mensaje.font = Letra.texto(16); mensaje.textColor = .white; mensaje.textAlignment = .center; mensaje.numberOfLines = 0
        cajaMensaje.axis = .vertical; cajaMensaje.spacing = 14; cajaMensaje.alignment = .center
        cajaMensaje.addArrangedSubview(rueda); cajaMensaje.addArrangedSubview(mensaje)
        cajaMensaje.isUserInteractionEnabled = false
        globo.font = Letra.titulo(54); globo.textColor = .white; globo.isHidden = true
        pulso.font = Letra.titulo(24); pulso.textColor = .white; pulso.textAlignment = .center; pulso.backgroundColor = UIColor(white: 0, alpha: 0.55); pulso.layer.cornerRadius = 52; pulso.clipsToBounds = true; pulso.alpha = 0
        nota.alpha = 0; nota.numberOfLines = 0; nota.font = Letra.texto(15)
        avisoArriba.alpha = 0; avisoArriba.numberOfLines = 0
        var c = UIButton.Configuration.filled(); c.baseBackgroundColor = UIColor(white: 0, alpha: 0.85); c.image = UIImage(systemName: "lock.open.fill"); c.imagePadding = 8; c.title = "Toca para desbloquear"; c.cornerStyle = .capsule
        c.contentInsets = .init(top: 12, leading: 18, bottom: 12, trailing: 18)
        candado.configuration = c; candado.isHidden = true
        candado.addAction(UIAction { [weak self] _ in self?.bloquear(false) }, for: .touchUpInside)
        var t = UIButton.Configuration.filled(); t.baseBackgroundColor = .white; t.baseForegroundColor = .black; t.image = UIImage(systemName: "forward.end.fill"); t.imagePadding = 10; t.cornerStyle = .medium
        t.contentInsets = .init(top: 12, leading: 18, bottom: 12, trailing: 18); t.titleLineBreakMode = .byTruncatingTail
        tarjeta = UIButton(configuration: t, primaryAction: UIAction { [weak self] _ in self?.r.siguiente() }); tarjeta.isHidden = true
        for v in [cajaMensaje, globo, nota, avisoArriba, candado, tarjeta] as [UIView] { v.translatesAutoresizingMaskIntoConstraints = false; addSubview(v) }
        addSubview(pulso)
        let s = safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            cajaMensaje.centerXAnchor.constraint(equalTo: centerXAnchor), cajaMensaje.centerYAnchor.constraint(equalTo: centerYAnchor), cajaMensaje.widthAnchor.constraint(lessThanOrEqualTo: widthAnchor, multiplier: 0.7),
            globo.centerXAnchor.constraint(equalTo: centerXAnchor), globo.centerYAnchor.constraint(equalTo: centerYAnchor),
            nota.centerXAnchor.constraint(equalTo: centerXAnchor), nota.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -120), nota.widthAnchor.constraint(lessThanOrEqualTo: widthAnchor, multiplier: 0.7),
            avisoArriba.centerXAnchor.constraint(equalTo: centerXAnchor), avisoArriba.topAnchor.constraint(equalTo: s.topAnchor, constant: 14), avisoArriba.widthAnchor.constraint(lessThanOrEqualTo: widthAnchor, multiplier: 0.7),
            candado.centerXAnchor.constraint(equalTo: centerXAnchor), candado.bottomAnchor.constraint(equalTo: s.bottomAnchor, constant: -18),
            tarjeta.trailingAnchor.constraint(equalTo: s.trailingAnchor, constant: -20), tarjeta.bottomAnchor.constraint(equalTo: s.bottomAnchor, constant: -110), tarjeta.widthAnchor.constraint(lessThanOrEqualTo: widthAnchor, multiplier: 0.5),
        ])
        capa.alpha = 0
    }
    override func layoutSubviews() {
        super.layoutSubviews()
        CATransaction.begin(); CATransaction.setDisableActions(true); sombra.frame = bounds; CATransaction.commit()
        colocarPanel()
    }
    private static func bola(_ d: CGFloat) -> UIImage { UIGraphicsImageRenderer(size: CGSize(width: d, height: d)).image { UIColor.white.setFill(); $0.cgContext.fillEllipse(in: CGRect(x: 0, y: 0, width: d, height: d)) } }
    private func icono(_ s: String, _ t: CGFloat, _ nombre: String, _ f: @escaping () -> Void) -> UIButton {
        let b = UIButton(type: .system, primaryAction: UIAction { _ in f() })
        b.setImage(UIImage(systemName: s, withConfiguration: UIImage.SymbolConfiguration(pointSize: t, weight: .semibold)), for: .normal)
        b.tintColor = .white; b.accessibilityLabel = nombre
        return b
    }
    /// Un botón con su icono y su nombre al lado: se entiende sin probar.
    private func conNombre(_ s: String, _ nombre: String, _ f: @escaping () -> Void) -> UIButton {
        var c = UIButton.Configuration.plain()
        c.image = UIImage(systemName: s); c.imagePadding = 7; c.baseForegroundColor = .white
        c.preferredSymbolConfigurationForImage = .init(pointSize: 15, weight: .semibold)
        c.attributedTitle = AttributedString(nombre, attributes: .init([.font: Letra.texto(14)])); c.titleLineBreakMode = .byTruncatingTail
        c.contentInsets = .init(top: 11, leading: 10, bottom: 11, trailing: 10)
        let b = UIButton(configuration: c, primaryAction: UIAction { [weak self] _ in f(); self?.mostrar() })
        b.setContentCompressionResistancePriority(.defaultHigh, for: .horizontal)
        return b
    }

    // MARK: Lo que se está viendo

    func poner(_ e: Estado, panel: Bool) {
        esDirecto = e.directo
        let c = e.canal, varios = e.canales.count > 1
        titulo.text = c.map { varios ? "\(e.actual + 1)  \($0.nombre)" : $0.nombre } ?? e.titulo
        let ahora = Date().timeIntervalSince1970, hora = c.map { $0.fin > max($0.ini, ahora) && $0.ini > 0 ? "\(horaDe($0.ini)) – \(horaDe($0.fin))   " : "" } ?? ""
        sub.text = e.directo ? hora + (c?.programa ?? "") : e.sub
        sub.isHidden = (sub.text ?? "").isEmpty
        antes.isHidden = !e.directo || !varios; despues.isHidden = antes.isHidden
        bDirecto.isHidden = true; bGrabar.isHidden = !e.directo || !e.usaLaCuenta; bCanales.isHidden = !varios; bPartido.isHidden = !panel || !e.directo; bSiguiente.isHidden = e.sig.isEmpty || e.directo
        let teles = e.gratis && e.archivo ? [] : e.teles.filter { ($0["dlna"] as? String ?? "").isEmpty }
        bTele.isHidden = teles.isEmpty
        bTele.menu = UIMenu(title: "Transmitir a…", children: teles.map { t in
            UIAction(title: t["nombre"] as? String ?? "Tele", image: UIImage(systemName: t["pc"] as? Bool == true ? "desktopcomputer" : "tv")) { [weak self] _ in self?.r.mandar(a: t) } })
        tarjeta.isHidden = true
        tiempo(e)
    }
    func partido(_ html: String) {
        bPartido.isHidden = html.isEmpty || !esDirecto
        if cualPanel == "partido" { if html.isEmpty { cerrarPanel() } else { hoja?.poner(html) } }
    }
    func reproduciendo(_ si: Bool) {
        play.setImage(UIImage(systemName: si ? "pause.fill" : "play.fill"), for: .normal)
        play.accessibilityLabel = si ? "Pausa" : "Seguir"
        r.marco?.reproduciendo(si)
        if !si && r.e.pausaDesde != nil { mostrar() }
    }
    /// En un canal, la barra es lo que se tiene guardado: a la derecha del todo, el directo.
    private var largo: Double { max(r.e.ventana, 60) }
    private var atrasDeLaBarra: Double { let s = Double(1 - barra.value) * largo; return s < 6 ? 0 : s }
    private var donde: String { if esDirecto { let s = atrasDeLaBarra; return s > 0 ? "−" + reloj(s) : "En directo" }; return reloj(Double(barra.value) * r.e.dur) }
    func grabando(_ si: Bool) {
        bGrabar.configuration?.image = UIImage(systemName: si ? "stop.circle.fill" : "record.circle")
        bGrabar.configuration?.attributedTitle = AttributedString(si ? "Parar grabación" : "Grabar", attributes: .init([.font: Letra.texto(14)]))
        bGrabar.configuration?.baseForegroundColor = si ? UIColor(red: 1, green: 0.36, blue: 0.42, alpha: 1) : .white
    }
    func tiempo(_ e: Estado) {
        if e.directo {
            let hay = e.visto != nil || e.reconectando, puede = e.ventana > 0 && hay || arrastrando, vivo = e.atras < (e.haIdoAtras ? 6 : 14) && e.pausaDesde == nil
            menos.isHidden = !puede; mas.isHidden = !puede || vivo
            barra.isUserInteractionEnabled = puede; barra.isEnabled = true
            if !arrastrando { barra.value = vivo ? 1 : Float(max(0, 1 - e.atras / largo)) }
            izq.isHidden = vivo; izq.text = "−" + reloj(e.atras)
            der.isHidden = false; der.text = vivo ? "En directo" : "Directo"
            der.textColor = vivo ? UIColor(red: 1, green: 0.36, blue: 0.42, alpha: 1) : UIColor(white: 1, alpha: 0.6)
            bDirecto.isHidden = vivo || !hay
            return
        }
        izq.isHidden = false; der.isHidden = false; der.textColor = UIColor(white: 1, alpha: 0.8); menos.isHidden = false; mas.isHidden = false; barra.isUserInteractionEnabled = true
        if !arrastrando { barra.value = e.dur > 0 ? Float(e.pos / e.dur) : 0 }
        barra.isEnabled = e.dur > 0
        izq.text = reloj(e.pos); der.text = e.dur > 0 ? "−" + reloj(e.dur - e.pos) : ""
        // Al final de un capítulo, el siguiente a un toque
        let queda = e.dur - e.pos, toca = !e.sig.isEmpty && e.dur > 300 && queda < 40 && queda > 0 && e.visto != nil
        if tarjeta.isHidden == toca && !bloqueado {
            tarjeta.configuration?.title = "Siguiente: \(e.sig)"
            tarjeta.isHidden = !toca
        }
    }

    // MARK: Mensajes

    /// Conectando… ("" = solo la rueda; nil = quitarlo)
    func esperando(_ t: String?) {
        r.marco?.esperando(t != nil)
        guard let t else { rueda.stopAnimating(); mensaje.text = ""; centro.alpha = 1; return }
        mensaje.text = t; rueda.startAnimating(); centro.alpha = 0
    }
    func fallo(_ t: String) { r.marco?.noSeVe(); rueda.stopAnimating(); mensaje.text = t; centro.alpha = 0; mostrar() }
    func aviso(_ t: String) { nota.text = t; fundir(nota, 2.6) }
    func avisoPartido(_ html: String) { avisoArriba.attributedText = Html.texto(html, base: 16); avisoArriba.textAlignment = .center; fundir(avisoArriba, 10) }
    private func fundir(_ v: UIView, _ s: TimeInterval) {
        v.layer.removeAllAnimations()
        UIView.animate(withDuration: 0.15) { v.alpha = 1 } completion: { bien in if bien { UIView.animate(withDuration: 0.25, delay: s) { v.alpha = 0 } } }
    }
    /// Doble toque: un círculo al lado donde se ha tocado con lo que se lleva saltado (varios seguidos se suman).
    func destello(_ s: Int) {
        saltado = Date().timeIntervalSince(ultimoSalto) < 1 && (saltado > 0) == (s > 0) ? saltado + s : s
        ultimoSalto = Date()
        pulso.text = "\(saltado > 0 ? "+" : "−")\(abs(saltado)) s"
        pulso.frame = CGRect(x: s > 0 ? bounds.width - 214 : 110, y: bounds.midY - 52, width: 104, height: 104)
        fundir(pulso, 0.4)
    }

    // MARK: Enseñar y esconder

    var visibles: Bool { capa.alpha > 0.4 }
    func tocar() {
        if bloqueado { candado.isHidden = false; programarOcultar(2.5) }
        else if panel != nil { cerrarPanel() }
        else if visibles { esconder() } else { mostrar() }
    }
    func mostrar() {
        guard !bloqueado else { return }
        UIView.animate(withDuration: 0.13) { self.capa.alpha = 1 }
        programarOcultar(3.5)
    }
    private func programarOcultar(_ s: TimeInterval) {
        ocultar?.cancel()
        let w = DispatchWorkItem { [weak self] in
            guard let self else { return }
            // Mientras se arrastra, está en pausa, no hay imagen o hay un menú abierto, se quedan
            if !self.bloqueado && (self.arrastrando || self.r.e.pausaDesde != nil || self.r.e.visto == nil || self.r.presentedViewController != nil) { return self.programarOcultar(1.5) }
            self.esconder()
        }
        ocultar = w
        DispatchQueue.main.asyncAfter(deadline: .now() + s, execute: w)
    }
    private func esconder() {
        ocultar?.cancel()
        UIView.animate(withDuration: 0.18) { self.capa.alpha = 0 }
        candado.isHidden = true
    }
    private func bloquear(_ si: Bool) {
        bloqueado = si
        r.setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
        if si { cerrarPanel(); esconder(); tarjeta.isHidden = true; candado.isHidden = false; programarOcultar(2.5) } else { candado.isHidden = true; mostrar() }
    }
    private func arrastrar(_ si: Bool) {
        arrastrando = si
        centro.isHidden = si; globo.isHidden = !si
        if si { globo.text = donde }
        mostrar()
    }

    // MARK: Menú «Audio y más»

    private func opciones() -> [UIMenuElement] {
        var l: [UIMenuElement] = []
        let (audio, a) = r.pistas(audio: true), (subs, s) = r.pistas(audio: false)
        if audio.count > 1 { l.append(UIMenu(title: "Audio", image: UIImage(systemName: "waveform"), children: audio.map { p in UIAction(title: p.1, state: p.0 == a ? .on : .off) { [weak self] _ in self?.r.ponerPista(audio: true, p.0) } })) }
        if !subs.isEmpty {
            let no = UIAction(title: "Sin subtítulos", state: s < 0 ? .on : .off) { [weak self] _ in self?.r.ponerPista(audio: false, -1) }
            l.append(UIMenu(title: "Subtítulos", image: UIImage(systemName: "captions.bubble"), children: [no] + subs.map { p in UIAction(title: p.1, state: p.0 == s ? .on : .off) { [weak self] _ in self?.r.ponerPista(audio: false, p.0) } }))
        }
        let llena = r.llena
        l.append(UIAction(title: "Llenar la pantalla", image: UIImage(systemName: "rectangle.arrowtriangle.2.outward"), state: llena ? .on : .off) { [weak self] _ in self?.r.llena = !llena })
        if !esDirecto {
            let v = r.velocidad
            l.append(UIMenu(title: "Velocidad", image: UIImage(systemName: "speedometer"), children: [(Float(0.75), "0,75×"), (1, "Normal"), (1.25, "1,25×"), (1.5, "1,5×"), (2, "2×")].map { x in
                UIAction(title: x.1, state: abs(x.0 - v) < 0.01 ? .on : .off) { [weak self] _ in self?.r.velocidad = x.0 } }))
            // La voz no cuadra con los labios: se mueve a toques, sin que el menú se cierre
            l.append(UIMenu(title: "Cuadrar el sonido con la imagen", image: UIImage(systemName: "arrow.left.arrow.right"), children: [("Sonido antes", "minus", -0.1), ("Sonido después", "plus", 0.1), ("A cero", "arrow.counterclockwise", 0.0)].map { (t: String, i: String, d: Double) in
                UIAction(title: t, image: UIImage(systemName: i), attributes: .keepsMenuPresented) { [weak self] _ in guard let r = self?.r else { return }; r.desfasar(d == 0 ? 0 : r.e.desfase + d) } }))
        }
        l.append(UIAction(title: "¿Por qué se corta?", image: UIImage(systemName: "stethoscope")) { [weak self] _ in self?.abrirDiagnostico() })
        return l
    }

    // MARK: El panel de la derecha: canales, datos del partido y «¿Por qué se corta?»

    private func abrirPanel(_ cual: String, _ titulo: String, _ dentro: UIView) {
        cerrarPanel()
        let p = UIVisualEffectView(effect: UIBlurEffect(style: .systemUltraThinMaterialDark))
        p.tag = Self.NO_GESTOS
        p.contentView.backgroundColor = UIColor(white: 0.04, alpha: 0.72)
        let t = UILabel(); t.text = titulo; t.font = Letra.titulo(23); t.textColor = .white
        let x = icono("xmark", 17, "Cerrar") { [weak self] in self?.cerrarPanel() }
        for v in [t, x, dentro] as [UIView] { v.translatesAutoresizingMaskIntoConstraints = false; p.contentView.addSubview(v) }
        let g = p.contentView
        t.isHidden = titulo.isEmpty; x.isHidden = titulo.isEmpty
        if titulo.isEmpty { NSLayoutConstraint.activate([dentro.leadingAnchor.constraint(equalTo: g.leadingAnchor), dentro.trailingAnchor.constraint(equalTo: g.trailingAnchor), dentro.topAnchor.constraint(equalTo: g.topAnchor), dentro.bottomAnchor.constraint(equalTo: g.bottomAnchor)]) } else { NSLayoutConstraint.activate([
            t.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 18), t.topAnchor.constraint(equalTo: g.topAnchor, constant: 14),
            x.trailingAnchor.constraint(equalTo: g.safeAreaLayoutGuide.trailingAnchor, constant: -8), x.centerYAnchor.constraint(equalTo: t.centerYAnchor), x.widthAnchor.constraint(equalToConstant: 46), x.heightAnchor.constraint(equalToConstant: 46),
            dentro.leadingAnchor.constraint(equalTo: g.leadingAnchor), dentro.trailingAnchor.constraint(equalTo: g.safeAreaLayoutGuide.trailingAnchor), dentro.topAnchor.constraint(equalTo: t.bottomAnchor, constant: 10), dentro.bottomAnchor.constraint(equalTo: g.bottomAnchor),
        ]) }
        addSubview(p)
        panel = p; cualPanel = cual
        colocarPanel(); p.layoutIfNeeded()
        p.transform = CGAffineTransform(translationX: p.bounds.width, y: 0)
        UIView.animate(withDuration: 0.24, delay: 0, options: .curveEaseOut) { p.transform = .identity }
        esconder()
    }
    private func colocarPanel() {
        guard let p = panel, p.transform.isIdentity || p.bounds.width == 0 else { return }
        let ancho = min(bounds.width, 360 + safeAreaInsets.right)
        p.frame = CGRect(x: bounds.width - ancho, y: 0, width: ancho, height: bounds.height)
    }
    func cerrarPanel() {
        guard let p = panel else { return }
        if cualPanel == "partido" { Web.llamar("alMirarPartido", false) }
        panel = nil; cualPanel = ""; tabla = nil; textoPanel = nil; hoja = nil
        UIView.animate(withDuration: 0.18, animations: { p.transform = CGAffineTransform(translationX: p.bounds.width, y: 0) }) { _ in p.removeFromSuperview() }
    }
    private func texto(_ h: String) -> UITextView {
        let v = UITextView(); v.isEditable = false; v.isSelectable = false; v.backgroundColor = .clear; v.indicatorStyle = .white
        v.textContainerInset = UIEdgeInsets(top: 0, left: 13, bottom: 24, right: 13); v.attributedText = Html.texto(h)
        textoPanel = v
        return v
    }
    /// El del partido es una página entera, con su cabecera y su ✕.
    private func abrirPartido() {
        guard let h = r.panelDelPartido else { return }
        let v = HojaPartido(h)
        v.alCerrar = { [weak self] in self?.cerrarPanel() }
        abrirPanel("partido", "", v); hoja = v
        Web.llamar("alMirarPartido", true)
    }
    private func abrirDiagnostico() {
        let v = texto("Comprobando tu red, internet y el servidor del proveedor…")
        abrirPanel("diagnostico", "¿Por qué se corta?", v); textoPanel = v
        r.porQueSeCorta { [weak self] c, l in
            guard let self, self.cualPanel == "diagnostico" else { return }
            let esc = { (s: String) in s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;") }
            self.textoPanel?.attributedText = Html.texto("<font color=\"#ffcc66\">\(esc(c))</font><br><br>" + l.map(esc).joined(separator: "<br>"))
        }
    }
    private func abrirCanales() {
        let t = UITableView(frame: .zero, style: .plain)
        t.dataSource = self; t.delegate = self; t.backgroundColor = .clear; t.separatorStyle = .none; t.rowHeight = 58; t.indicatorStyle = .white
        t.contentInset.bottom = 20
        abrirPanel("canales", "Canales", t); tabla = t
        if r.e.canales.indices.contains(r.e.actual) { t.scrollToRow(at: IndexPath(row: r.e.actual, section: 0), at: .middle, animated: false) }
    }
    #if DEBUG
    var hojaDelPartido: HojaPartido? { hoja }
    func paraProbar(_ q: String) {
        switch q { case "mostrar": mostrar(); case "partido": abrirPartido(); case "canales": abrirCanales(); case "diagnostico": abrirDiagnostico(); default: cerrarPanel() }
    }
    #endif
    func tableView(_ t: UITableView, numberOfRowsInSection s: Int) -> Int { r.e.canales.count }
    func tableView(_ t: UITableView, cellForRowAt i: IndexPath) -> UITableViewCell {
        let c = t.dequeueReusableCell(withIdentifier: "c") ?? UITableViewCell(style: .subtitle, reuseIdentifier: "c"), k = r.e.canales[i.row], este = i.row == r.e.actual
        c.backgroundColor = este ? UIColor(white: 1, alpha: 0.14) : .clear
        c.textLabel?.text = "\(i.row + 1)  \(k.nombre)"; c.textLabel?.font = Letra.texto(16, negrita: este); c.textLabel?.textColor = .white
        c.detailTextLabel?.text = k.programa; c.detailTextLabel?.font = Letra.texto(13); c.detailTextLabel?.textColor = UIColor(white: 1, alpha: 0.65)
        let s = UIView(); s.backgroundColor = UIColor(white: 1, alpha: 0.2); c.selectedBackgroundView = s
        return c
    }
    func tableView(_ t: UITableView, didSelectRowAt i: IndexPath) { if i.row == r.e.actual { cerrarPanel() } else { r.irACanal(i.row) } }
}

/// Un texto con su fondo oscuro alrededor (avisos cortos).
final class Relleno: UILabel {
    private let m = UIEdgeInsets(top: 10, left: 16, bottom: 10, right: 16)
    override init(frame: CGRect) { super.init(frame: frame); textColor = .white; textAlignment = .center; backgroundColor = UIColor(white: 0.05, alpha: 0.88); layer.cornerRadius = 10; clipsToBounds = true }
    required init?(coder: NSCoder) { fatalError() }
    override func drawText(in r: CGRect) { super.drawText(in: r.inset(by: m)) }
    override func textRect(forBounds b: CGRect, limitedToNumberOfLines n: Int) -> CGRect { super.textRect(forBounds: b.inset(by: m), limitedToNumberOfLines: n).inset(by: UIEdgeInsets(top: -m.top, left: -m.left, bottom: -m.bottom, right: -m.right)) }
}
