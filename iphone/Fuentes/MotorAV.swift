/* =============================================================================
   MotorAV.swift — El reproductor propio de iOS, para las emisiones gratuitas de las cadenas (HLS).

   La 1, La 2, laSexta… emiten por internet a trozos (HLS), que es justo lo que mejor sabe hacer iOS:
   cambia de calidad según la conexión, gasta menos batería y deja retroceder lo que la cadena guarde.
   VLC se queda para todo lo demás (y para esto mismo, si iOS no puede con ello).
   ============================================================================= */
import AVFoundation
import AVKit
import UIKit

final class MotorAV: NSObject, AVPictureInPictureControllerDelegate {
    let lienzo = Lienzo(), av: AVPlayer
    private var ojos: [NSKeyValueObservation] = [], avisos: [NSObjectProtocol] = [], reloj: Any?, visto = false, acabado = false
    private(set) var ventana: AVPictureInPictureController?
    var alVerse: (() -> Void)?, alFallar: ((String) -> Void)?, alTiempo: (() -> Void)?

    final class Lienzo: UIView {
        override class var layerClass: AnyClass { AVPlayerLayer.self }
        var capa: AVPlayerLayer { layer as! AVPlayerLayer }
    }

    init(_ u: URL) {
        let i = AVPlayerItem(asset: AVURLAsset(url: u, options: ["AVURLAssetHTTPHeaderFieldsKey": ["User-Agent": Red.NAVEGADOR]]))
        av = AVPlayer(playerItem: i)
        av.automaticallyWaitsToMinimizeStalling = true
        super.init()
        lienzo.isUserInteractionEnabled = false
        lienzo.capa.player = av
        lienzo.capa.videoGravity = .resizeAspect
        ojos.append(i.observe(\.status) { [weak self] i, _ in if i.status == .failed { self?.fallar(i.error?.localizedDescription ?? "no abre") } })
        ojos.append(lienzo.capa.observe(\.isReadyForDisplay) { [weak self] c, _ in if c.isReadyForDisplay { self?.yaSeVe() } })
        avisos.append(NotificationCenter.default.addObserver(forName: .AVPlayerItemFailedToPlayToEndTime, object: i, queue: .main) { [weak self] _ in self?.fallar("cortado") })
        avisos.append(NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: i, queue: .main) { [weak self] _ in self?.fallar("fin") })
        reloj = av.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 2), queue: .main) { [weak self] _ in self?.alTiempo?() }
        if AVPictureInPictureController.isPictureInPictureSupported() { ventana = AVPictureInPictureController(playerLayer: lienzo.capa); ventana?.canStartPictureInPictureAutomaticallyFromInline = true; ventana?.delegate = self }
        av.play()
    }
    private func yaSeVe() { DispatchQueue.main.async { if !self.visto && !self.acabado { self.visto = true; self.alVerse?() } } }
    private func fallar(_ t: String) { DispatchQueue.main.async { if !self.acabado { self.acabado = true; self.alFallar?(t) } } }
    func cerrar() {
        acabado = true
        ojos = []; avisos.forEach { NotificationCenter.default.removeObserver($0) }; avisos = []
        if let r = reloj { av.removeTimeObserver(r); reloj = nil }
        av.pause(); av.replaceCurrentItem(with: nil)
        lienzo.capa.player = nil; lienzo.removeFromSuperview()
    }

    private var enVentana = false
    func pictureInPictureControllerWillStartPictureInPicture(_ c: AVPictureInPictureController) { enVentana = true }
    func pictureInPictureControllerDidStopPictureInPicture(_ c: AVPictureInPictureController) { enVentana = false; if UIApplication.shared.applicationState == .background { av.pause() } }
    func pictureInPictureController(_ c: AVPictureInPictureController, restoreUserInterfaceForPictureInPictureStopWithCompletionHandler ok: @escaping (Bool) -> Void) { ok(true) }
    /// Al salir de la app se queda en una ventanita; si el iPhone no lo tiene activado, se para.
    func aSegundoPlano(_ parar: @escaping () -> Void) { DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { if !self.enVentana && UIApplication.shared.applicationState == .background { parar() } } }

    var tiempo: Double { let t = av.currentTime().seconds; return t.isFinite ? t : 0 }
    var reproduciendo: Bool { av.rate > 0 }
    private var guardado: CMTimeRange? { av.currentItem?.seekableTimeRanges.last?.timeRangeValue }
    /// Cuánto se puede retroceder (lo que la cadena guarda) y cuánto se va por detrás del directo. (El final de lo que da iOS ya es el directo, con su margen.)
    var maximo: Double { guard let g = guardado, g.duration.seconds.isFinite else { return 0 }; return max(0, g.duration.seconds - 3) }
    var atras: Double { guard let g = guardado, g.end.seconds.isFinite else { return 0 }; return min(maximo, max(0, g.end.seconds - tiempo - 3)) }
    func irAtras(_ s: Double) {
        guard let g = guardado else { return }
        av.seek(to: CMTime(seconds: max(g.start.seconds + 1, g.end.seconds - 1 - s), preferredTimescale: 600), toleranceBefore: .init(seconds: 2, preferredTimescale: 600), toleranceAfter: .init(seconds: 2, preferredTimescale: 600))
        av.play()
    }

    func pistas(audio: Bool) -> ([(Int32, String)], Int32) {
        guard let i = av.currentItem, let g = i.asset.mediaSelectionGroup(forMediaCharacteristic: audio ? .audible : .legible) else { return ([], -1) }
        let ops = AVMediaSelectionGroup.mediaSelectionOptions(from: g.options, withoutMediaCharacteristics: [.containsOnlyForcedSubtitles]), e = i.currentMediaSelection.selectedMediaOption(in: g)
        return (ops.enumerated().map { (Int32($0.offset), $0.element.displayName) }, e.flatMap { ops.firstIndex(of: $0) }.map(Int32.init) ?? -1)
    }
    func ponerPista(audio: Bool, _ n: Int32) {
        guard let i = av.currentItem, let g = i.asset.mediaSelectionGroup(forMediaCharacteristic: audio ? .audible : .legible) else { return }
        let ops = AVMediaSelectionGroup.mediaSelectionOptions(from: g.options, withoutMediaCharacteristics: [.containsOnlyForcedSubtitles])
        i.select(ops.indices.contains(Int(n)) ? ops[Int(n)] : nil, in: g)
    }
}
