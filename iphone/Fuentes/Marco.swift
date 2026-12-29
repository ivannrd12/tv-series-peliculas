/* =============================================================================
   Marco.swift — El vídeo en pequeño, encima de la app, para seguir mirando por ella.

   Es la misma pantalla del reproductor (Reproductor.swift, «En pequeño»), metida en un recuadro: ni se corta el vídeo ni se toca la
   conexión. Se arrastra, y se queda pegado al lado más cercano. Un toque lo devuelve a su tamaño; tiene pausa y cerrar.
   ============================================================================= */
import UIKit

final class Marco: UIView {
    private unowned let r: Reproductor
    private let rueda = UIActivityIndicatorView(style: .medium), pausa = UIButton(type: .system), nota = UILabel()

    init(_ r: Reproductor) {
        self.r = r
        super.init(frame: .zero)
        backgroundColor = .black
        layer.cornerRadius = 12; layer.borderWidth = 1; layer.borderColor = UIColor(white: 1, alpha: 0.22).cgColor
        clipsToBounds = true
    }
    required init?(coder: NSCoder) { fatalError() }

    /// Abajo a la derecha, por encima del menú de la app.
    func poner(en padre: UIView) {
        let g = padre.bounds.inset(by: padre.safeAreaInsets), w = min(236, (g.width * 0.58).rounded()), h = (w * 9 / 16).rounded()
        frame = CGRect(x: g.maxX - w - 10, y: g.maxY - h - 76, width: w, height: h)
        autoresizingMask = [.flexibleLeftMargin, .flexibleTopMargin]
        padre.addSubview(self)
        r.view.frame = bounds; r.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        addSubview(r.view)
        rueda.color = .white; rueda.hidesWhenStopped = true; rueda.center = CGPoint(x: bounds.midX, y: bounds.midY); addSubview(rueda)
        nota.font = Letra.texto(14); nota.textColor = .white; nota.textAlignment = .center; nota.frame = bounds.insetBy(dx: 8, dy: 40); nota.isUserInteractionEnabled = false; addSubview(nota)
        boton(UIButton(type: .system), "xmark", "Cerrar el vídeo", CGPoint(x: bounds.maxX - 24, y: 24)) { [weak self] in self?.r.salir() }
        boton(UIButton(type: .system), "arrow.up.left.and.arrow.down.right", "A pantalla completa", CGPoint(x: 24, y: 24)) { [weak self] in self?.r.ampliar() }
        boton(pausa, "pause.fill", "Pausa", CGPoint(x: bounds.maxX - 24, y: bounds.maxY - 24)) { [weak self] in self?.r.pausa() }
        let toque = UITapGestureRecognizer(target: self, action: #selector(tocar)), mover = UIPanGestureRecognizer(target: self, action: #selector(arrastrar))
        addGestureRecognizer(toque); addGestureRecognizer(mover)
    }
    private func boton(_ b: UIButton, _ icono: String, _ nombre: String, _ centro: CGPoint, _ f: @escaping () -> Void) {
        b.frame = CGRect(x: 0, y: 0, width: 44, height: 44); b.center = centro                 // (el dedo necesita 44; el círculo que se ve, 28)
        let fondo = UIView(frame: CGRect(x: 8, y: 8, width: 28, height: 28)); fondo.backgroundColor = UIColor(white: 0, alpha: 0.6); fondo.layer.cornerRadius = 14; fondo.isUserInteractionEnabled = false
        b.insertSubview(fondo, at: 0)
        b.setImage(UIImage(systemName: icono, withConfiguration: UIImage.SymbolConfiguration(pointSize: 12, weight: .bold)), for: .normal)
        b.tintColor = .white; b.accessibilityLabel = nombre
        b.addAction(UIAction { _ in f() }, for: .touchUpInside)
        addSubview(b)
        if let i = b.imageView { b.bringSubviewToFront(i) }
    }

    override func layoutSubviews() { super.layoutSubviews(); if r.view.superview === self, r.view.frame != bounds { r.view.frame = bounds } }

    func esperando(_ si: Bool) { nota.text = ""; if si { rueda.startAnimating() } else { rueda.stopAnimating() } }
    func noSeVe() { rueda.stopAnimating(); nota.text = "No se ve" }
    func reproduciendo(_ si: Bool) {
        pausa.setImage(UIImage(systemName: si ? "pause.fill" : "play.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: 12, weight: .bold)), for: .normal)
        pausa.accessibilityLabel = si ? "Pausa" : "Seguir"
    }

    @objc private func tocar() { r.ampliar() }
    @objc private func arrastrar(_ g: UIPanGestureRecognizer) {
        guard let padre = superview else { return }
        let d = g.translation(in: padre)
        center = CGPoint(x: center.x + d.x, y: center.y + d.y)
        g.setTranslation(.zero, in: padre)
        guard g.state == .ended || g.state == .cancelled else { return }
        let z = padre.bounds.inset(by: padre.safeAreaInsets).insetBy(dx: 10, dy: 10)
        let x = center.x < z.midX ? z.minX + bounds.width / 2 : z.maxX - bounds.width / 2, y = min(max(center.y, z.minY + bounds.height / 2), z.maxY - bounds.height / 2)
        UIView.animate(withDuration: 0.22, delay: 0, options: .curveEaseOut) { self.center = CGPoint(x: x, y: y) }
    }
}
