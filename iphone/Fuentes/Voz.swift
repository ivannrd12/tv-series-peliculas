/* =============================================================================
   Voz.swift — Buscar con la voz (Nativo.voz): una hojita abajo que dice lo que va
   entendiendo. Al callarse un momento, se busca (window.alOirVoz, en buscar.js).
   Lo entiende el propio iOS; los permisos (micrófono y voz) los pide la primera vez.
   ============================================================================= */
import AVFoundation
import Speech
import UIKit

final class Voz: UIViewController {
    private let oido = SFSpeechRecognizer(locale: Locale(identifier: "es-ES")), micro = AVAudioEngine(), letrero = UILabel()
    private var peticion: SFSpeechAudioBufferRecognitionRequest?, tarea: SFSpeechRecognitionTask?, silencio: Timer?, acabado = false

    static func escuchar() {
        SFSpeechRecognizer.requestAuthorization { voz in
            AVAudioSession.sharedInstance().requestRecordPermission { micro in
                DispatchQueue.main.async {
                    guard voz == .authorized, micro else { return Web.llamar("nota", "Para buscar con la voz, activa Micrófono y Reconocimiento de voz en Ajustes del iPhone → Telón.", 5000) }
                    guard Reproductor.actual == nil, !(PantallaWeb.shared.encima is Voz) else { return }
                    let v = Voz(); v.modalPresentationStyle = .pageSheet
                    if let h = v.sheetPresentationController { h.detents = [.custom { _ in 230 }]; h.prefersGrabberVisible = true; h.preferredCornerRadius = 18 }
                    PantallaWeb.shared.encima.present(v, animated: true)
                }
            }
        }
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0x16 / 255, green: 0x14 / 255, blue: 0x1A / 255, alpha: 1)
        let ic = UIImageView(image: UIImage(systemName: "mic.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: 30, weight: .semibold)))
        ic.tintColor = .telon; ic.isAccessibilityElement = false
        letrero.font = Letra.titulo(28); letrero.textColor = .white; letrero.textAlignment = .center; letrero.numberOfLines = 2; letrero.adjustsFontSizeToFitWidth = true; letrero.minimumScaleFactor = 0.6
        letrero.text = "Te escucho…"
        let ayuda = UILabel(); ayuda.font = Letra.texto(15); ayuda.textColor = UIColor(white: 1, alpha: 0.7); ayuda.text = "Di un canal, un equipo, una película o un actor"; ayuda.textAlignment = .center; ayuda.numberOfLines = 2
        let pila = UIStackView(arrangedSubviews: [ic, letrero, ayuda]); pila.axis = .vertical; pila.alignment = .center; pila.spacing = 14; pila.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(pila)
        NSLayoutConstraint.activate([pila.centerXAnchor.constraint(equalTo: view.centerXAnchor), pila.centerYAnchor.constraint(equalTo: view.centerYAnchor), pila.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, constant: -40)])
        if !UIAccessibility.isReduceMotionEnabled { UIView.animate(withDuration: 0.7, delay: 0, options: [.autoreverse, .repeat, .allowUserInteraction]) { ic.alpha = 0.35 } }
        view.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(listo)))
        empezar()
    }
    override func viewDidDisappear(_ a: Bool) { super.viewDidDisappear(a); parar() }

    private func empezar() {
        let q = SFSpeechAudioBufferRecognitionRequest(); q.shouldReportPartialResults = true; q.taskHint = .search; peticion = q
        do {
            let s = AVAudioSession.sharedInstance()
            try s.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .mixWithOthers]); try s.setActive(true)      // (mezclando: si se está grabando un canal, no se corta)
            let e = micro.inputNode, f = e.outputFormat(forBus: 0)
            guard f.sampleRate > 0, f.channelCount > 0, let oido, oido.isAvailable else { throw NSError(domain: "voz", code: 1) }
            e.installTap(onBus: 0, bufferSize: 1024, format: f) { b, _ in q.append(b) }
            micro.prepare(); try micro.start()
            tarea = oido.recognitionTask(with: q) { [weak self] r, e in DispatchQueue.main.async { self?.llega(r, e) } }
        } catch { Registro.apuntar("Voz: \(error.localizedDescription)"); letrero.text = "Ahora no puedo escucharte"; esperar(2) }
        esperar(6)
    }
    private func llega(_ r: SFSpeechRecognitionResult?, _ e: Error?) {
        guard !acabado else { return }
        if let t = r?.bestTranscription.formattedString, !t.isEmpty { letrero.text = t; esperar(1.3) }
        if r?.isFinal == true || (e != nil && r == nil) { listo() }
    }
    /// Tanto rato sin decir nada más: se acabó.
    private func esperar(_ s: TimeInterval) { silencio?.invalidate(); silencio = Timer.scheduledTimer(withTimeInterval: s, repeats: false) { [weak self] _ in self?.listo() } }
    @objc private func listo() {
        guard !acabado else { return }
        acabado = true
        let t = letrero.text ?? "", dicho = t.hasSuffix("…") || t.hasPrefix("Ahora no") ? "" : t
        parar()
        dismiss(animated: true) { dicho.isEmpty ? Web.llamar("nota", "No te he entendido. Prueba otra vez.") : Web.llamar("alOirVoz", dicho) }
    }
    private func parar() {
        acabado = true; silencio?.invalidate(); tarea?.cancel(); tarea = nil; peticion?.endAudio(); peticion = nil
        if micro.isRunning { micro.stop(); micro.inputNode.removeTap(onBus: 0) }
        // El sonido, como estaba: si se graba algo, lo que mantiene la app despierta sigue sonando
        try? AVAudioSession.sharedInstance().setCategory(.playback, options: .mixWithOthers)
        if !Despierto.shared.si { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
    }
}
