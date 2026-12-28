/* =============================================================================
   Reproductor.swift — Ver un canal, una película o un capítulo, con el motor de VLC
   (abre lo que mandan los proveedores IPTV: .ts, HLS, MKV, sonido Dolby…).

   Lo mismo que ReproductorActivity.java y escritorio/nativo/reproductor.js:
     · un canal que se corta se vuelve a pedir solo, esperando cada vez un poco más;
     · un canal se abre por la dirección que funcionó la última vez (la web las pone en orden: Abierto.urlsCanal); si no va,
       se prueba la siguiente enseguida, y se le dice a la web cuál ha sido (alVerseCanal);
     · una peli que no se abre se prueba en los otros servidores de la cuenta;
     · nunca hay dos conexiones a la vez: la siguiente no se pide hasta cerrar la anterior;
     · un canal de la cuenta pasa por Directo.swift: se puede pausar, retroceder y grabar;
     · las emisiones gratuitas de las cadenas (HLS) las abre el reproductor de iOS (MotorAV.swift);
     · al cerrar se dice a la web por dónde iba (alSalirDelReproductor).
   Lo que se ve encima del vídeo está en Controles.swift.
   ============================================================================= */
import UIKit
import AVFoundation
import os
import MobileVLCKit

/// Un canal de la lista que se pasa para cambiar sin salir.
struct Canal {
    let clave, nombre, ahora, programa, luego: String, urls: [String], gi: Int, gratis, libre: Bool, ini, fin, luegoIni: Double
    init?(_ d: [String: Any]) {
        guard let c = d["c"] as? String, let u = d["u"] as? [String], !u.isEmpty else { return nil }
        clave = c; urls = u; nombre = d["n"] as? String ?? ""; ahora = d["a"] as? String ?? ""
        programa = d["pt"] as? String ?? ""; luego = d["ps"] as? String ?? ""
        gratis = d["g"] as? Bool ?? false; libre = d["l"] as? Bool ?? false; gi = d["gi"] as? Int ?? -1
        ini = d["pi"] as? Double ?? 0; fin = d["pf"] as? Double ?? 0; luegoIni = d["psi"] as? Double ?? 0
    }
}

/// Lo que se está viendo.
final class Estado {
    var clave, titulo, sub, sig: String, urls: [String], directo, gratis, libre: Bool
    /// Cuál de las direcciones es la emisión gratuita de la cadena (-1: ninguna).
    var gi: Int
    let canales: [Canal], ajustes: [String: Any], teles: [[String: Any]], subtitulos: [[String: Any]]
    var actual = 0, intento = 0, inicio = 0.0, pos = 0.0, dur = 0.0, cortes = 0, seguidos = 0
    var visto: Date?, bien = Set<String>(), fallos = Set<String>(), va = -1, fallo = FalloPeli(), sinManera: [String: Any]?
    /// En un canal: cuánto se va por detrás del directo y cuánto se puede retroceder (segundos; 0: no se puede).
    var atras = 0.0, ventana = 0.0, haIdoAtras = false          // (haIdoAtras: lo ha pedido, y diez segundos ya cuentan)
    /// Un canal que aún no se ha visto: lo que contestó cada dirección (la primera es la que lo explica) y si ya se ha insistido por si el
    /// proveedor no había soltado el canal de antes.
    var respuestas: [(causa: String, http: Int)] = [], insistido = false
    var enteras = 0, reconectando = false, terminado = false, siguiente = false, apuntado = Date(), pausaDesde: Date?

    init(_ d: [String: Any]) {
        func t(_ k: String) -> String { d[k] as? String ?? "" }
        clave = t("clave"); titulo = t("titulo"); sub = t("sub"); sig = t("sig")
        urls = d["urls"] as? [String] ?? []
        directo = d["directo"] as? Bool ?? false; gratis = d["gratis"] as? Bool ?? false; libre = d["libre"] as? Bool ?? false
        gi = d["gi"] as? Int ?? -1
        inicio = d["inicio"] as? Double ?? 0
        canales = (d["canales"] as? [[String: Any]] ?? []).compactMap(Canal.init)
        ajustes = d["ajustes"] as? [String: Any] ?? [:]
        teles = d["teles"] as? [[String: Any]] ?? []
        subtitulos = d["subtitulos"] as? [[String: Any]] ?? []
        actual = canales.firstIndex { $0.clave == clave } ?? 0
    }
    var canal: Canal? { directo && canales.indices.contains(actual) ? canales[actual] : nil }
    var archivo: Bool { !(urls.first ?? "").lowercased().hasPrefix("http") }
    /// ¿Lo que se abre ahora gasta la conexión de la cuenta? (lo gratuito y lo guardado, no)
    var usaLaCuenta: Bool { !archivo && !(gratis && gi < 0) && intento != gi }
}

final class Reproductor: UIViewController, VLCMediaPlayerDelegate, UIGestureRecognizerDelegate {
    static private(set) var actual: Reproductor?
    /// «Datos del partido» de cada canal (los prepara la web: reproduccion/panel.js).
    private static var paneles: [String: String] = [:], partidos: [String: Double] = [:]
    /// El partido que se está viendo (0: ninguno): de ese no se avisa de los goles.
    static var partido: Double { actual.flatMap { $0.enSegundoPlano ? nil : partidos[$0.e.clave] } ?? 0 }
    /// Un canal que se corta se vuelve a pedir, esperando cada vez un poco más (insistir muy rápido hace que
    /// algunos proveedores bloqueen la cuenta). Si aguanta 30 s viéndose, se empieza de cero.
    private static let ESPERAS: [TimeInterval] = [0.5, 1, 2, 3, 5, 5, 8, 8]
    /// Cerrar una conexión puede tardar si el servidor no contesta: de una en una y fuera del hilo principal.
    private static let cierres = DispatchQueue(label: "vlc.cierres", qos: .userInitiated, attributes: .concurrent), cerrando = DispatchGroup()
    /// Cuándo se cerró lo último de la cuenta: durante unos segundos el proveedor puede seguir contándolo y decir que no a lo siguiente.
    private static var ultimoCierre = Date.distantPast

    private(set) var e: Estado
    private var vlc: VLCMediaPlayer?, lienzo: UIView?, medio: Intermediario?, av: MotorAV?
    /// El canal que se está descargando (Directo.swift), por qué byte se ha abierto en VLC y a qué hora llegó.
    private(set) var directo: Directo?
    private var abiertoEn = 0, abiertoHora = 0.0, moviendo: DispatchWorkItem?, haciaAtras: Double?, sinAV = Set<String>()
    private var controles: Controles!
    private var espera: DispatchWorkItem?, vigila: Timer?
    private var pedido = 0                      // cada vez que se pide algo a VLC (lo que llegue de lo anterior no cuenta)
    private var pedidoDesde = Date(), avanzo = Date(), acabado = false
    private var llenar = false, cambio = Date.distantPast, avisado = Date.distantPast, saliendo = false, enSegundoPlano = false, tumbado = true
    private var aPelo = false                   // los canales, sin pasar por el intermediario
    private var porSaltar: Double?, salto: (t: Double, desde: Date, veces: Int)?          // a dónde se ha pedido ir, hasta que VLC esté ahí

    // MARK: Abrir

    /// Nativo.reproducir(json): {clave, titulo, sub, directo, gratis, libre, urls[], inicio, canales[{c,n,u,a,g,l,pt,pi,pf,ps}], sig, teles[], ajustes}
    static func abrir(_ d: [String: Any]) {
        let e = Estado(d)
        guard !e.urls.isEmpty else { return }
        if let r = actual { r.cambiarA(e); return }
        let r = Reproductor(e), web = PantallaWeb.shared
        actual = r
        r.tumbado = web.view.bounds.width > web.view.bounds.height
        r.modalPresentationStyle = .fullScreen
        r.modalTransitionStyle = .crossDissolve
        web.encima.present(r, animated: true)
    }
    private init(_ e: Estado) { self.e = e; super.init(nibName: nil, bundle: nil) }
    required init?(coder: NSCoder) { fatalError() }

    /// Otra cosa con el reproductor ya abierto (el capítulo siguiente).
    private func cambiarA(_ nuevo: Estado) {
        guardarSitio()
        saliendo = false; porSaltar = nil
        e = nuevo
        controles?.cerrarPanel()
        empezar()
    }

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { controles?.bloqueado == true ? .all : [] }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { UIDevice.current.userInterfaceIdiom == .pad ? .all : .landscape }
    override var preferredInterfaceOrientationForPresentation: UIInterfaceOrientation { .landscapeRight }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        controles = Controles(self)
        controles.frame = view.bounds
        controles.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(controles)
        for d in [UISwipeGestureRecognizer.Direction.up, .down] {              // canales: deslizar arriba o abajo
            let g = UISwipeGestureRecognizer(target: self, action: #selector(deslizar)); g.direction = d; g.delegate = self; controles.addGestureRecognizer(g)
        }
        let p = UIPinchGestureRecognizer(target: self, action: #selector(pellizcar)); p.delegate = self; controles.addGestureRecognizer(p)
        let doble = UITapGestureRecognizer(target: self, action: #selector(dosToques)); doble.numberOfTapsRequired = 2; doble.delegate = self
        let uno = UITapGestureRecognizer(target: self, action: #selector(unToque)); uno.delegate = self; uno.require(toFail: doble)
        controles.addGestureRecognizer(doble); controles.addGestureRecognizer(uno)
        NotificationCenter.default.addObserver(self, selector: #selector(interrupcion), name: AVAudioSession.interruptionNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(cambiaElSonido), name: AVAudioSession.routeChangeNotification, object: nil)
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        try? AVAudioSession.sharedInstance().setActive(true)
        UIApplication.shared.isIdleTimerDisabled = true                       // que no se apague la pantalla
        empezar()
    }

    private func empezar() {
        Registro.apuntar("Abriendo: \(e.titulo)")
        if e.usaLaCuenta && Grabadora.shared.estaGrabando && !Grabadora.shared.grabando(e.clave) { Grabadora.shared.parar() }          // (la web ya ha avisado de que se para)
        controles.grabando(Grabadora.shared.grabando(e.clave))
        if e.usaLaCuenta { Descargas.shared.esperar(true) }                    // la cuenta suele dar una sola conexión
        controles.poner(e, panel: Self.paneles[e.clave] != nil)
        controles.mostrar()
        cargar()
        vigila?.invalidate()
        vigila = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.vigilar() }
    }

    // MARK: VLC

    /// Cierra lo que haya abierto (de verdad: la conexión también) y, cuando TODO lo que se estaba cerrando esté cerrado, sigue.
    /// (Aunque aquí ya no haya nada puesto, puede que lo de antes aún se esté cerrando.)
    private func soltar(_ luego: (() -> Void)? = nil) {
        let suya = medio == nil && directo == nil && !e.archivo          // la conexión la tiene VLC (lo que no pasa por aquí)
        moviendo?.cancel(); haciaAtras = nil
        if directo != nil || medio != nil || suya && vlc != nil { Self.ultimoCierre = Date() }
        if let x = av { av = nil; x.cerrar() }
        if let d = directo { directo = nil; d.esLista = nil; d.alCortarse = nil; if !Grabadora.shared.seQueda(d) { d.cerrar(Self.esperarA("la conexión", 5)) } }
        if let paso = medio { medio = nil; paso.cerrar(Self.esperarA("la conexión", 5)) }        // (primero la conexión: así VLC no se queda esperando a que lleguen datos)
        quitarVLC(suya ? 5 : 1.5)
        if let luego { Self.cerrando.notify(queue: .main, execute: luego) }
    }

    private func quitarVLC(_ tope: TimeInterval) { if let viejo = vlc { let tela = lienzo; vlc = nil; lienzo = nil; viejo.delegate = nil; Self.parar(viejo, tela, tope) } }

    /// Una cosa más que esperar antes de abrir otro vídeo. Devuelve a qué llamar cuando acabe (si en «tope» segundos no ha acabado, se sigue sin ella)
    private static func esperarA(_ que: String, _ tope: TimeInterval) -> () -> Void {
        cerrando.enter()
        var hecho = false
        let fin = { if !hecho { hecho = true; cerrando.leave() } }
        DispatchQueue.main.asyncAfter(deadline: .now() + tope) { if !hecho { Registro.apuntar("Tarda en cerrarse: \(que)"); fin() } }
        return { DispatchQueue.main.async(execute: fin) }
    }

    /// Cuando no quede nada cerrándose (ni vídeo ni conexión).
    static func alSoltarse(_ f: @escaping () -> Void) { cerrando.notify(queue: .main, execute: f) }

    /// En VLC, `stop()` vuelve al momento (y avisa de que ha parado), pero el vídeo y su conexión se siguen cerrando en otro hilo.
    /// Solo es seguro que ha acabado cuando el reproductor se libera, que espera a ese hilo. Y tiene que liberarse aquí, fuera del hilo principal:
    /// si lo suelta el principal, se queda esperando a VLC, VLC al hilo principal, y la app se congela.
    private static func parar(_ viejo: VLCMediaPlayer, _ tela: UIView?, _ tope: TimeInterval) {
        let fin = esperarA(tope < 5 ? "el vídeo" : "el vídeo y su conexión", tope)
        final class Caja { var aviso: NSObjectProtocol? }
        let caja = Caja()
        caja.aviso = NotificationCenter.default.addObserver(forName: NSNotification.Name(rawValue: VLCMediaPlayerStateChanged), object: viejo, queue: nil) { _ in
            guard viejo.state == .stopped, let a = caja.aviso else { return }          // (hasta el aviso, este bloque es quien lo conserva)
            caja.aviso = nil
            let mio = Unmanaged.passRetained(viejo)
            NotificationCenter.default.removeObserver(a)
            cierres.async {
                let vara = Unmanaged.passRetained(NSObject()), uno = duenos(vara); vara.release()
                var vueltas = 0
                while duenos(mio) > uno && vueltas < 400 { vueltas += 1; usleep(5000) }          // (el hilo principal aún puede tenerlo cogido un instante)
                if vueltas == 400 { Registro.apuntar("Tarda en cerrarse: el vídeo anterior lo tenía cogido alguien más") }
                autoreleasepool { mio.release() }
                DispatchQueue.main.async { tela?.removeFromSuperview(); fin() }
            }
        }
        cierres.async { viejo.stop() }
    }
    @inline(never) private static func duenos<T: AnyObject>(_ u: Unmanaged<T>) -> Int { autoreleasepool { u._withUnsafeGuaranteedRef { CFGetRetainCount($0) } } }

    /// Pide lo que toca (con la posición de inicio, si es una peli o un capítulo).
    private func cargar() {
        espera?.cancel()
        pedido += 1; acabado = false; pedidoDesde = Date(); avanzo = Date(); e.visto = nil; e.pausaDesde = nil; salto = nil; e.atras = 0; e.ventana = 0; e.haIdoAtras = false
        let mio = pedido, dir = e.urls[min(e.intento, e.urls.count - 1)]
        if e.usaLaCuenta { Descargas.shared.esperar(true) }
        if !e.reconectando && e.seguidos == 0 { controles.esperando(e.directo ? "Conectando…" : "Abriendo…") }
        soltar { [weak self] in
            guard let self, self.pedido == mio, !self.saliendo, !self.enSegundoPlano else { return }
            guard let u = dir.lowercased().hasPrefix("http") ? Red.url(dir) : (Carpeta.archivo(dir) ?? URL(fileURLWithPath: dir)) else { return self.seCorto("dirección rara") }
            let trozos = u.pathExtension.lowercased() == "m3u8"
            if trozos && self.e.directo && !self.sinAV.contains(dir) && (!self.e.usaLaCuenta || Cuenta.proteger(dir) == dir) { return self.ponerEnAV(u, dir) }
            if u.isFileURL || trozos || u.pathExtension.lowercased() == "mpd" { return self.ponerEnVLC(u) }
            if self.e.directo { return self.aPelo ? self.ponerEnVLC(u) : self.ponerDirecto(u, mio) }
            // Una película, por el intermediario: una sola conexión y varios minutos guardados por delante
            let x = Intermediario(u)
            self.medio = x
            x.empezar { [weak self] local in if let self, self.pedido == mio, self.medio === x { self.ponerEnVLC(local ?? u) } }
        }
    }
    /// Un canal: se descarga a un archivo que va rodando y VLC lo lee de ahí. Si ya se está grabando este mismo canal, sirve esa descarga.
    private func ponerDirecto(_ u: URL, _ mio: Int) {
        if let d = Grabadora.shared.directo(u) {
            escuchar(d)
            return d.direccion(atras: 2.5) { [weak self] v, t in if let self, self.pedido == mio, self.directo === d, let v { self.abrirEn(v, t) } }
        }
        let d = Directo(u, ajustes: e.ajustes)
        escuchar(d)
        d.empezar { [weak self, weak d] bien in
            guard let self, let d, self.pedido == mio, self.directo === d else { return }
            guard bien else { self.aPelo = true; self.directo = nil; d.cerrar(); return self.ponerEnVLC(u) }
            d.direccion(byte: 0) { v, t in if self.pedido == mio, self.directo === d, let v { self.abrirEn(v, t) } }
        }
    }
    private func escuchar(_ d: Directo) {
        directo = d
        d.esLista = { [weak self, weak d] in                                      // era HLS sin decirlo: la pide VLC
            guard let self, let d, self.directo === d else { return }
            let mio = self.pedido, u = d.real
            self.acabado = true
            self.soltar { [weak self] in if let self, self.pedido == mio, !self.saliendo, !self.enSegundoPlano { self.pedidoDesde = Date(); self.acabado = false; self.ponerEnVLC(u) } }
        }
        d.alCortarse = { [weak self, weak d] in if let self, let d, self.directo === d { self.seCortoLaDescarga(d) } }
    }
    private func abrirEn(_ v: URL, _ t: TimeInterval) {
        abiertoEn = Int(v.deletingPathExtension().lastPathComponent) ?? 0; abiertoHora = t
        ponerEnVLC(v)
    }
    /// El servidor ha cortado el canal. Si se estaba viendo, se vuelve a pedir sin tocar VLC, que aún tiene de donde leer.
    private func seCortoLaDescarga(_ d: Directo) {
        guard !saliendo, !enSegundoPlano else { return }
        if e.visto == nil && e.cortes == 0 { acabado = true; return seCorto("no abre") }
        if d.duro > 30 { e.seguidos = 0 }
        guard e.seguidos < Self.ESPERAS.count else { acabado = true; return seCorto("cortado") }
        let t = Self.ESPERAS[e.seguidos]
        e.seguidos += 1; e.cortes += 1
        Registro.apuntar("El servidor cortó «\(e.titulo)»: se vuelve a pedir")
        DispatchQueue.main.asyncAfter(deadline: .now() + t) { [weak self, weak d] in if let self, let d, self.directo === d { d.otraVez() } }
    }
    /// VLC ha llegado hasta el corte: se abre por lo que ha venido detrás (o se espera a que venga).
    private func seguirTrasElCorte(_ d: Directo) {
        let mio = pedido
        controles.esperando("Reconectando…")
        quitarVLC(1.5)
        d.siguienteCorte(abiertoEn) { [weak self, weak d] b in
            guard let self, let d, self.pedido == mio, self.directo === d, !self.saliendo else { return }
            d.direccion(byte: b) { v, t in
                guard self.pedido == mio, self.directo === d, !self.saliendo, let v else { return }
                self.acabado = false; self.e.reconectando = true; self.e.visto = nil
                self.abrirEn(v, t)
            }
        }
    }

    /// La emisión gratuita de una cadena, con el reproductor de iOS. Si no puede, la misma dirección con VLC.
    private func ponerEnAV(_ u: URL, _ dir: String) {
        let mio = pedido, m = MotorAV(u)
        av = m
        m.lienzo.frame = view.bounds; m.lienzo.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.insertSubview(m.lienzo, at: 0)
        pedidoDesde = Date(); avanzo = Date()
        m.alVerse = { [weak self] in if let self, self.pedido == mio { self.empiezaAVerse(nil) } }
        m.alTiempo = { [weak self, weak m] in
            guard let self, let m, self.pedido == mio else { return }
            if abs(m.tiempo - self.e.pos) > 0.05 { self.avanzo = Date(); self.e.pos = m.tiempo }
            self.e.atras = m.atras; self.e.ventana = m.maximo
            self.controles.tiempo(self.e)
        }
        m.alFallar = { [weak self] razon in
            guard let self, self.pedido == mio else { return }
            if self.e.visto == nil {
                Registro.apuntar("«\(self.e.titulo)»: iOS no puede con esta emisión (\(razon)); se prueba con VLC")
                self.sinAV.insert(dir); return self.cargar()
            }
            self.seCorto(razon)
        }
    }

    private func ponerEnVLC(_ u: URL) {
        let m = VLCMedia(url: u), a = self.e.ajustes
        m.addOption(":http-user-agent=\(Red.AGENTE)")
        if u.host != "127.0.0.1" { m.addOption(":http-reconnect") }
        m.addOption(":network-caching=\(self.e.directo ? 1500 : 2500)")
        m.addOption(":no-sub-autodetect-file")
        if let i = a["audio"] as? String, i != "orig" { m.addOption(":audio-language=\(Self.idiomas(i))") } else if a["audio"] == nil { m.addOption(":audio-language=\(Self.idiomas("es"))") }
        if let s = a["subs"] as? String, s != "no", !s.isEmpty { m.addOption(":sub-language=\(Self.idiomas(s))") }
        if self.e.inicio > 0 && !self.e.directo { m.addOption(":start-time=\(Int(self.e.inicio))") }
        let tela = UIView(frame: self.view.bounds)
        tela.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        tela.isUserInteractionEnabled = false
        self.view.insertSubview(tela, at: 0)
        let p = VLCMediaPlayer()
        p.delegate = self
        p.drawable = tela
        p.media = m
        self.vlc = p; self.lienzo = tela
        self.pedidoDesde = Date(); self.avanzo = Date()
        p.play()
    }
    /// "es" → "spa,es,esp" (VLC elige la primera pista que coincida).
    private static func idiomas(_ c: String) -> String {
        ["es": "spa,es,esp,cas", "en": "eng,en", "ca": "cat,ca", "fr": "fra,fre,fr", "de": "deu,ger,de", "it": "ita,it", "pt": "por,pt"][c] ?? c
    }

    func mediaPlayerStateChanged(_ n: Notification) {
        guard let p = n.object as? VLCMediaPlayer, p === vlc else { return }
        switch p.state {
        case .error, .ended, .stopped:
            if acabado { return }
            acabado = true
            ponerAlDia(p)
            if let d = directo, e.visto != nil || e.cortes > 0 { return seguirTrasElCorte(d) }
            alAcabarse(p.state == .error)
        default: controles.reproduciendo(p.isPlaying || p.state == .buffering && e.pausaDesde == nil)
        }
    }
    func mediaPlayerTimeChanged(_ n: Notification) {
        guard let p = n.object as? VLCMediaPlayer, p === vlc else { return }
        ponerAlDia(p)
        if e.visto == nil && (p.hasVideoOut || e.pos > 0) { empiezaAVerse(p) }
    }
    private func ponerAlDia(_ p: VLCMediaPlayer) {
        let t = Double(p.time.intValue) / 1000, l = Double(p.media?.length.intValue ?? 0) / 1000
        if l > 0 && !e.directo { e.dur = l; if let s = porSaltar { porSaltar = nil; return irA(s) } }
        if let s = salto, t > 0 {
            // Tras un salto, VLC aún dice un momento la hora de antes; y si estaba empezando, puede no hacer caso: se le pide otra vez
            let hace = Date().timeIntervalSince(s.desde)
            if t > s.t - 8 && t < s.t + hace + 8 || hace > 2 && s.veces > 1 { salto = nil }
            else if hace > 2 { return saltarA(s.t, s.veces + 1) }
            else { return }
        }
        if t > 0 { if abs(t - e.pos) > 0.05 { avanzo = Date() }; e.pos = t }
        if directo != nil && haciaAtras == nil { e.atras = max(0, Date().timeIntervalSince1970 - abiertoHora - t) }
        controles.tiempo(e)
    }

    /// Ya hay imagen.
    private func empiezaAVerse(_ p: VLCMediaPlayer?) {
        e.visto = Date(); e.bien.insert(e.clave); e.fallos.remove(e.clave); e.va = e.intento; e.fallo.olvidar(seVe: true); e.inicio = 0
        if e.directo { e.respuestas = []; e.insistido = false; Web.llamar("alVerseCanal", e.clave, e.intento) }          // la próxima vez se abre directamente por aquí
        if haciaAtras == nil { Registro.apuntar("Se ve: \(e.titulo) (dirección \(e.intento + 1) de \(e.urls.count)\(av != nil ? ", con el reproductor de iOS" : aPelo ? ", sin pasar por la app" : ""))") }          // (al retroceder o volver al directo se abre otra vez lo guardado: no es una conexión nueva)
        dejarDicho()
        controles.esperando(nil)
        controles.reproduciendo(true)
        if !e.reconectando { controles.mostrar(); if e.directo && e.intento == e.gi { controles.aviso(e.intento == 0 ? "Emisión gratuita: no gasta tu cuenta" : "En tu lista ahora no va: es la emisión gratuita de la cadena") } }
        e.reconectando = false
        haciaAtras = nil
        guard let p else { return ajustarImagen() }
        for s in e.subtitulos { if let t = s["u"] as? String, let u = Red.url(t) { p.addPlaybackSlave(u, type: .subtitle, enforce: false) } }
        if ["no", ""].contains(e.ajustes["subs"] as? String ?? "no") { p.currentVideoSubTitleIndex = -1 }
        ajustarImagen()
        #if DEBUG
        Prueba.seVe()
        #endif
    }

    /// Cada segundo: ¿sigue llegando vídeo? VLC se queda esperando para siempre a un servidor que no contesta.
    private func vigilar() {
        guard vlc != nil || av != nil, !saliendo, !acabado, !enSegundoPlano else { return }
        if let m = av { e.atras = m.atras; e.ventana = m.maximo }
        if let d = directo {
            d.atrasMaximo { [weak self] v in if let self, self.directo === d { self.e.ventana = v } }
            if e.pausaDesde != nil { e.atras = min(max(e.atras, Date().timeIntervalSince1970 - abiertoHora - e.pos), max(e.ventana, 1)) }
        }
        if e.visto == nil {
            if let p = vlc, p.hasVideoOut && p.isPlaying { empiezaAVerse(p) }
            else if Date().timeIntervalSince(pedidoDesde) > tope { acabado = true; seCorto("no contesta") }
        } else if e.pausaDesde == nil {
            if Date().timeIntervalSince(avanzo) > (directo != nil ? 40 : e.directo ? 14 : 25) { acabado = true; seCorto("no llega nada") }
            else if Date().timeIntervalSince(avanzo) > (e.directo ? 2 : 3) { controles.esperando("") } else { controles.esperando(nil) }
        }
        controles.tiempo(e)
        if !e.directo, e.visto != nil, Date().timeIntervalSince(e.apuntado) > 60 { e.apuntado = Date(); guardarSitio(); dejarDicho() }        // por si se apaga el iPhone
    }

    /// Lo que se espera a que se vea algo. Un canal con otra dirección que probar, si el servidor no ha mandado nada, poco: casi siempre la otra va al momento.
    private var tope: TimeInterval {
        if directo != nil && e.cortes > 0 { return 45 }
        if !e.directo { return 20 }
        guard e.cortes == 0, e.seguidos == 0, e.intento + 1 < e.urls.count else { return 15 }
        if let d = directo { return d.llega ? 15 : 7 }
        return 12
    }

    // MARK: Se corta, no se abre, se acaba

    private func alAcabarse(_ error: Bool) {
        if e.directo || error { return seCorto(error ? "error" : "fin") }
        if e.visto == nil && e.enteras == 0 { return seCorto("no abre") }
        let aMedias = e.dur > 0 && e.pos < e.dur * 0.9 && e.dur - e.pos > 120
        guard aMedias || e.dur <= 0, let paso = medio else { if aMedias { return seCorto("a medias") }; e.terminado = true; return salir() }
        // No ha acabado, o no se sabe lo que dura: ¿ha leído VLC hasta el último byte?
        let mio = pedido
        paso.hastaElFinal { [weak self] entera in
            guard let self, self.pedido == mio, !self.saliendo else { return }
            if entera && !aMedias { self.e.terminado = true; return self.salir() }
            if entera { self.e.enteras += 1; if self.e.enteras > 1 { return self.noSigue(incompleta: true) } }          // dos veces, y ahí no hay más película
            self.seCorto("a medias")
        }
    }
    private func despues(_ t: TimeInterval, _ f: @escaping () -> Void) {
        espera?.cancel()
        let w = DispatchWorkItem { [weak self] in if self?.saliendo == false { f() } }
        espera = w
        DispatchQueue.main.asyncAfter(deadline: .now() + t, execute: w)
    }

    /// Se ha cortado o no se ha podido abrir (las mismas reglas que en Android y en el ordenador).
    private func seCorto(_ razon: String) {
        let seVeia = e.visto != nil
        if !e.directo && !seVeia && e.cortes == 0 { return noSeAbre() }
        if seVeia {
            if Date().timeIntervalSince(e.visto!) > 30 { e.seguidos = 0 }
            e.cortes += 1
            if !e.directo { e.inicio = max(e.inicio, e.pos) }
        } else if e.cortes == 0 {
            var c: (causa: String, http: Int) = (razon == "no contesta" ? "red" : "otra", 0)
            if let f = directo?.fallo { let k = FalloPeli.causa(f); c = (causa: k.0, http: k.1) }
            let http = c.http > 0 ? "el servidor contesta \(c.http)" : razon
            Registro.apuntar("\(e.titulo): la dirección \(e.intento + 1) de \(e.urls.count) no va (\(http))")
            // Un «no» justo después de cerrar otro canal: puede ser solo que el proveedor aún lo cuente. Se le da un momento, una vez
            if c.causa == "rechazada", !e.insistido, e.usaLaCuenta, Date().timeIntervalSince(Self.ultimoCierre) < 12 {
                e.insistido = true; soltar()
                return despues(1.5) { [weak self] in self?.cargar() }
            }
            e.respuestas.append(c)
            if e.intento + 1 < e.urls.count { e.intento += 1; return cargar() }
        }
        e.visto = nil
        // Otra vuelta a todas, solo si el servidor no ha dicho claramente que no
        let vueltas = seVeia || e.cortes > 0 ? Self.ESPERAS.count + (e.directo ? 0 : 6) : e.directo && !e.respuestas.contains { ["no_esta", "rechazada"].contains($0.causa) } ? 1 : 0
        if e.seguidos < vueltas {
            let t = seVeia || e.cortes > 0 ? Self.ESPERAS[min(e.seguidos, Self.ESPERAS.count - 1)] : 2
            e.seguidos += 1; e.reconectando = e.cortes > 0
            if !seVeia {
                if e.cortes == 0 { e.intento = 0; aPelo.toggle() }                 // (la segunda vuelta, sin intermediario: por si es de un servidor raro)
                else if e.seguidos % 3 == 0 { e.intento = (e.intento + 1) % e.urls.count }          // se veía y no vuelve: la misma un par de veces y luego las otras
            }
            Registro.apuntar(seVeia ? "El servidor cortó «\(e.titulo)» (\(razon)): se vuelve a pedir" : "«\(e.titulo)» no abre: otro intento (\(e.seguidos))")
            controles.esperando("Reconectando…")
            soltar()
            return despues(t) { [weak self] in self?.cargar() }
        }
        if !e.directo { return noSigue() }
        e.fallos.insert(e.clave); if e.cortes == 0 { e.bien.remove(e.clave) }
        Registro.apuntar("No se puede reproducir: \(e.titulo)")
        soltar()
        controles.esperando(nil)
        controles.fallo("No se puede reproducir «\(e.titulo)»." + (e.canales.count > 1 ? "\nPrueba otro canal." : ""))
        // Por qué: lo que contestó el servidor a cada dirección, y cómo está la cuenta
        let mio = pedido
        Self.cerrando.notify(queue: .main) { [weak self] in self?.porQueSeCorta { c, _ in
            if let self, self.pedido == mio { self.controles.fallo("No se puede reproducir «\(self.e.titulo)».\n\(c)") }
        } }
    }

    /// Una peli que se estaba viendo se ha cortado y no hay manera de seguir. Se cierra, guardando por dónde iba, y la web dice por qué (pantallas/nosve.js).
    private func noSigue(incompleta: Bool = false) {
        let mio = pedido, minuto = Int(max(e.inicio, e.pos) / 60)
        let decir = { [weak self] (r: [String: Any]?) in
            guard let self, self.pedido == mio, !self.saliendo else { return }
            let c = r.map(FalloPeli.causa) ?? ("red", 0), error = c.1 > 0 ? " (error \(c.1))" : ""
            let texto = incompleta ? "El archivo de tu proveedor está incompleto: acaba en el minuto \(minuto)."
                : "Se ha cortado en el minuto \(minuto) y el servidor no deja seguir\(error)." + (c.0 == "rechazada" && !self.e.libre ? " Suele ser porque tu cuenta se está usando en otro aparato." : "") + " Se ha guardado por dónde ibas: prueba dentro de un rato."
            Registro.apuntar("«\(self.e.titulo)»: \(texto)")
            self.e.pos = max(self.e.inicio, self.e.pos)
            self.e.sinManera = ["causa": incompleta ? "otra" : c.0, "http": c.1, "texto": texto, "archivo": self.e.archivo]
            self.salir()
        }
        if !incompleta, let paso = medio { paso.porque(decir) } else { decir(nil) }
    }

    /// Una peli que no ha llegado a abrirse: la misma en otro servidor de la cuenta; si no puede ninguno, otra vuelta al rato.
    private func noSeAbre() {
        let mio = pedido, dir = e.urls[min(e.intento, e.urls.count - 1)], archivo = e.archivo, paso = medio
        let sabido = { [weak self] (r: [String: Any]?) in
            guard let self, self.pedido == mio, !self.saliendo else { return }
            self.soltar {
                guard self.pedido == mio, !self.saliendo else { return }
                if archivo { return self.trasNoAbrirse(("otra", 0)) }
                if let r { return self.trasNoAbrirse(FalloPeli.causa(r)) }          // el intermediario ya sabe lo que contestó el servidor
                MiraInicio.mirar(dir, 4096) { r in DispatchQueue.main.async { if self.pedido == mio && !self.saliendo { self.trasNoAbrirse(FalloPeli.causa(r)) } } }
            }
        }
        if let paso { paso.porque(sabido) } else { sabido(nil) }
    }
    private func trasNoAbrirse(_ c: (String, Int)) {
        e.fallo.apuntar(c)
        Registro.apuntar("«\(e.titulo)» no se abre por la dirección \(e.intento + 1) de \(e.urls.count) (\(c.0)\(c.1 > 0 ? " \(c.1)" : ""))")
        if e.intento + 1 < e.urls.count { e.intento += 1; cargar(); controles.esperando("Probando en otro servidor…"); return }
        let porque = e.fallo.texto(tuya: !e.libre, archivo: e.archivo), t = e.archivo ? 0 : e.fallo.otraVuelta()
        if t > 0 {
            controles.esperando("\(porque)\nSe vuelve a intentar…")
            return despues(t) { [weak self] in guard let self else { return }; self.e.fallo.olvidar(); self.e.intento = 0; self.cargar(); self.controles.esperando("Volviendo a intentarlo…") }
        }
        // Se cierra, y la web dice por qué y qué se puede hacer (pantallas/nosve.js)
        if e.fallo.delTitulo && !e.archivo { e.fallos.insert(e.clave) }
        Registro.apuntar(porque)
        e.sinManera = ["causa": e.fallo.causa.isEmpty ? "otra" : e.fallo.causa, "http": e.fallo.http, "texto": porque, "archivo": e.archivo]
        salir()
    }

    // MARK: Canales

    func irACanal(_ i: Int) {
        guard e.directo, e.canales.count > 1 else { return }
        let n = e.canales.count, i = ((i % n) + n) % n, c = e.canales[i]
        if Grabadora.shared.estaGrabando && !c.gratis && !Grabadora.shared.grabando(c.clave) {          // la cuenta solo da una conexión
            guard Date().timeIntervalSince(avisado) < 5 else { avisado = Date(); return controles.aviso("Se está grabando. Si cambias de canal, la grabación se para: hazlo otra vez para cambiar") }
            Grabadora.shared.parar()
        }
        e.actual = i; e.clave = c.clave; e.titulo = c.nombre; e.urls = c.urls; e.intento = 0; e.gratis = c.gratis; e.libre = c.libre; e.gi = c.gi; e.respuestas = []; e.insistido = false
        if e.visto == nil { aPelo = false }
        e.cortes = 0; e.seguidos = 0; e.visto = nil; e.reconectando = false; e.pos = 0
        if e.usaLaCuenta { Descargas.shared.esperar(true) }
        controles.cerrarPanel()
        controles.poner(e, panel: Self.paneles[c.clave] != nil)
        controles.esperando("Conectando…")
        controles.mostrar()
        // El nombre sale al momento, pero no se conecta hasta dejar de pulsar: al pasar 5 canales seguidos se abrirían 5 conexiones a la cuenta
        pedido += 1; acabado = true
        soltar()
        let seguido = Date().timeIntervalSince(cambio) < 1.5
        cambio = Date()
        despues(seguido ? 0.6 : 0.25) { [weak self] in self?.cargar() }
        Web.llamar("alCanalReproductor", c.clave)                              // la web prepara «Datos del partido» del nuevo canal
    }
    func canal(_ n: Int) { irACanal(e.actual + n) }

    static func panelPartido(_ clave: String, _ html: String, _ partido: Double = 0) {
        partidos[clave] = html.isEmpty || partido <= 0 ? nil : partido
        if html.isEmpty { paneles[clave] = nil } else { if paneles.count > 60 { paneles.removeAll() }; paneles[clave] = html }
        if let r = actual, r.e.clave == clave, r.isViewLoaded { r.controles.partido(html) }
    }
    var panelDelPartido: String? { Self.paneles[e.clave] }
    func avisoPartido(_ html: String) { if isViewLoaded { controles.avisoPartido(html) } }

    // MARK: Lo que hacen los botones

    func pausa() {
        if let m = av {
            if e.pausaDesde == nil { m.av.pause(); e.pausaDesde = Date() } else { m.av.play(); e.pausaDesde = nil; avanzo = Date() }
            controles.reproduciendo(e.pausaDesde == nil); return controles.tiempo(e)
        }
        guard let p = vlc else { return }
        if e.pausaDesde == nil && p.isPlaying { p.pause(); e.pausaDesde = Date(); controles.reproduciendo(false) }
        else if e.directo && e.ventana <= 0, let d = e.pausaDesde, Date().timeIntervalSince(d) > 20 { alDirecto() }        // sin nada guardado, tras una pausa larga el canal ya va por otro sitio
        else { p.play(); e.pausaDesde = nil; avanzo = Date(); controles.reproduciendo(true) }
        controles.tiempo(e)
    }
    func alDirecto() {
        if e.visto != nil && (av != nil || directo != nil && e.ventana > 0) { return irAtras(0) }
        e.seguidos = 0; e.reconectando = false; controles.esperando("Conectando…"); cargar()
    }
    func saltar(_ s: Double) { if e.directo { if e.ventana > 0 { irAtras((haciaAtras ?? e.atras) - s) } } else { irA(e.pos + s) } }
    /// En un canal: a «s» segundos por detrás del directo (0: al directo). Sin tocar la conexión con el proveedor.
    func irAtras(_ s: Double) {
        guard e.directo, e.ventana > 0 || s <= 0 else { return }
        let s = s < 5 ? 0 : min(s, max(0, e.ventana - 2)), mio = pedido
        e.atras = s; e.haIdoAtras = s >= 5; e.pausaDesde = nil; avanzo = Date()
        controles.reproduciendo(true)
        if let m = av { m.irAtras(s); return controles.tiempo(e) }
        guard let d = directo else { return }
        haciaAtras = s
        controles.esperando(""); controles.tiempo(e)
        moviendo?.cancel()
        let w = DispatchWorkItem { [weak self] in                                  // (varios toques seguidos son un solo salto)
            guard let self, self.directo === d, self.pedido == mio, !self.saliendo else { return }
            self.pedido += 1
            let este = self.pedido
            self.acabado = true
            self.quitarVLC(1.5)
            Self.cerrando.notify(queue: .main) {
                guard self.directo === d, self.pedido == este, !self.saliendo, !self.enSegundoPlano else { return }
                d.direccion(atras: max(2.5, s)) { v, t in
                    guard self.directo === d, self.pedido == este, let v else { return }
                    self.acabado = false; self.e.visto = nil; self.e.reconectando = true
                    self.abrirEn(v, t)
                }
            }
        }
        moviendo = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35, execute: w)
    }
    /// ● Grabar lo que se está viendo (hasta que acabe el programa o se pare).
    var sePuedeGrabar: Bool { e.directo && directo != nil && e.visto != nil }
    func grabar() {
        if Grabadora.shared.grabando(e.clave) { Grabadora.shared.parar(); return controles.aviso("Grabación guardada en Descargas y grabaciones") }
        guard sePuedeGrabar, let c = e.canal else { return controles.aviso("Este canal no se puede grabar") }
        if Grabadora.shared.estaGrabando { return controles.aviso("Ya se está grabando otra cosa") }
        let ahora = Date().timeIntervalSince1970, conGuia = c.fin > ahora + 60 && c.fin - ahora < 4 * 3600
        let error = Grabadora.shared.programar(["id": "g\(Int(ahora))", "titulo": conGuia && !c.programa.isEmpty ? c.programa : c.nombre, "canal": c.nombre, "clave": c.clave, "urls": e.urls.map(Cuenta.proteger),
            "ini": conGuia ? max(c.ini, ahora - 3 * 3600) : ahora, "fin": conGuia ? c.fin : ahora + 2 * 3600])
        controles.aviso(error.isEmpty ? (conGuia ? "Grabando hasta que acabe el programa" : "Grabando (dos horas como mucho)") : error)
        cambiaLaGrabacion()
    }
    func cambiaLaGrabacion() { if isViewLoaded { controles.grabando(Grabadora.shared.grabando(e.clave)) } }

    func irA(_ s: Double) {
        guard !e.directo else { return }
        guard vlc != nil, e.dur > 0 else { porSaltar = s; return }             // se está abriendo: en cuanto se sepa lo que dura
        saltarA(max(0, min(e.dur - 2, s)), 0)
    }
    private func saltarA(_ t: Double, _ veces: Int) {
        vlc?.time = VLCTime(int: Int32(t * 1000))
        salto = (t, Date(), veces)
        e.pos = t; avanzo = Date()
        controles.tiempo(e)
    }
    func siguiente() { e.siguiente = true; salir() }

    /// Las pistas de audio o de subtítulos: [(número, nombre)] y la que está puesta.
    func pistas(audio: Bool) -> ([(Int32, String)], Int32) {
        if let m = av { return m.pistas(audio: audio) }
        guard let p = vlc else { return ([], -1) }
        let n = (audio ? p.audioTrackIndexes : p.videoSubTitlesIndexes) as? [NSNumber] ?? [], t = (audio ? p.audioTrackNames : p.videoSubTitlesNames) as? [String] ?? []
        let l = zip(n, t).map { ($0.int32Value, Self.enEspanol($1)) }.filter { $0.0 >= 0 }
        return (l, audio ? p.currentAudioTrackIndex : p.currentVideoSubTitleIndex)
    }
    func ponerPista(audio: Bool, _ i: Int32) { if let m = av { m.ponerPista(audio: audio, i) } else if audio { vlc?.currentAudioTrackIndex = i } else { vlc?.currentVideoSubTitleIndex = i } }
    /// "Track 1 - [Spanish]" → "Español"
    private static func enEspanol(_ t: String) -> String {
        var r = t.replacingOccurrences(of: "Track", with: "Pista").replacingOccurrences(of: "Closed captions", with: "Subtítulos")
        let m = ["Spanish": "Español", "Castilian": "Castellano", "English": "Inglés", "French": "Francés", "German": "Alemán", "Italian": "Italiano", "Portuguese": "Portugués", "Catalan": "Catalán",
                 "Basque": "Euskera", "Galician": "Gallego", "Japanese": "Japonés", "Undetermined": "Sin indicar", "Original audio": "Original"]
        for (a, b) in m { r = r.replacingOccurrences(of: a, with: b) }
        if let c = r.range(of: "["), let f = r.range(of: "]", range: c.upperBound..<r.endIndex) {
            let idioma = String(r[c.upperBound..<f.lowerBound]), antes = r[..<c.lowerBound].trimmingCharacters(in: CharacterSet(charactersIn: " -"))
            return antes.isEmpty || antes.hasPrefix("Pista") ? idioma + (antes.isEmpty ? "" : " (\(antes.lowercased()))") : "\(antes), \(idioma)"
        }
        return r
    }
    var velocidad: Float { get { vlc?.rate ?? 1 } set { vlc?.rate = newValue } }
    var llena: Bool { get { llenar } set { llenar = newValue; ajustarImagen() } }
    /// Normal: la imagen entera, con franjas si hace falta. Llena: se recorta lo que sobra.
    private func ajustarImagen() {
        av?.lienzo.capa.videoGravity = llenar ? .resizeAspectFill : .resizeAspect
        guard let p = vlc else { return }
        let b = view.bounds.size
        if llenar, b.height > 0 { "\(Int(b.width)):\(Int(b.height))".withCString { p.videoCropGeometry = UnsafeMutablePointer(mutating: $0) } } else { p.videoCropGeometry = nil }
    }
    override func viewDidLayoutSubviews() { super.viewDidLayoutSubviews(); if llenar { ajustarImagen() } }

    func mandar(a t: [String: Any]) {
        guard let ip = t["ip"] as? String else { return }
        let c = e.clave, i = e.directo ? 0 : e.pos
        salir {
            Web.ejecutar("(async () => { const antes = Teles.destino; Teles.elegir(\(ip.js)); try { await enviarATele(\(c.js), \(i)); } finally { Teles.elegir(antes); } })(); 0")
        }
    }

    func porQueSeCorta(_ ok: @escaping (String, [String]) -> Void) {
        if e.archivo { return ok("Esto está guardado en el iPhone: no depende de la red.", []) }
        let s = vlc?.media?.statistics, nunca = e.visto == nil && e.cortes == 0, suya = e.urls.indices.first { $0 != e.gi } ?? 0
        Diagnostico.analizar(url: e.urls[nunca ? suya : min(e.intento, e.urls.count - 1)], canal: nunca ? e.respuestas.first : nil, recibe: Double(s?.inputBitrate ?? 0) * 8_000_000, necesita: Double(s?.demuxBitrate ?? 0) * 8_000_000, reconexiones: e.cortes, seVe: e.visto != nil) { c, l in
            DispatchQueue.main.async { ok(c, l) }
        }
    }

    #if DEBUG
    var comoVa: String { "VLC \(vlc?.state.rawValue ?? -1) \(vlc?.isPlaying == true) \(medio?.comoVa ?? "")" }
    #endif

    // MARK: Gestos

    @objc private func unToque() { controles.tocar() }
    @objc private func dosToques(_ g: UITapGestureRecognizer) {
        guard !controles.bloqueado, !e.directo || e.ventana > 0 else { return controles.tocar() }
        let x = g.location(in: view).x / max(1, view.bounds.width)
        if x < 0.4 { saltar(-10); controles.destello(-10) } else if x > 0.6 { saltar(10); controles.destello(10) } else { pausa(); controles.mostrar() }
    }
    @objc private func deslizar(_ g: UISwipeGestureRecognizer) { if e.directo && !controles.bloqueado { canal(g.direction == .up ? 1 : -1) } }
    @objc private func pellizcar(_ g: UIPinchGestureRecognizer) {
        guard g.state == .ended, !controles.bloqueado else { return }
        if g.scale > 1.15 && !llenar { llena = true; controles.aviso("Llenar la pantalla") } else if g.scale < 0.87 && llenar { llena = false; controles.aviso("Imagen entera") }
    }
    /// Los gestos, solo en el vídeo: no en los botones, la línea de tiempo ni el panel.
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldReceive t: UITouch) -> Bool {
        var v = t.view
        while let x = v, x !== controles { if x is UIControl || x is UIScrollView || x.tag == Controles.NO_GESTOS { return false }; v = x.superview }
        return true
    }

    // MARK: Segundo plano, llamadas, auriculares

    private var enMarcha: Bool { av?.reproduciendo ?? vlc?.isPlaying ?? false }

    /// Se sale de la app con el vídeo puesto: se suelta la conexión (la cuenta queda libre) y al volver se sigue.
    func aSegundoPlano() {
        guard !saliendo, !enSegundoPlano else { return }
        if let m = av { return m.aSegundoPlano { [weak self] in if self?.e.pausaDesde == nil { self?.pausa() } } }       // una emisión gratuita: en su ventanita, sin gastar la cuenta
        let grabando = Grabadora.shared.grabando(e.clave)
        enSegundoPlano = true
        Registro.viendo(nil)
        var tarea = UIBackgroundTaskIdentifier.invalid
        let fin = { if tarea != .invalid { UIApplication.shared.endBackgroundTask(tarea); tarea = .invalid } }
        tarea = UIApplication.shared.beginBackgroundTask(expirationHandler: fin)
        guardarSitio()
        espera?.cancel(); pedido += 1
        if e.visto != nil && !e.directo { e.inicio = e.pos }
        if !grabando { Web.llamar("alSoltarConexion", true) }
        soltar { Despierto.shared.alSalir(); DispatchQueue.main.asyncAfter(deadline: .now() + 2, execute: fin) }
    }
    func aPrimerPlano() {
        guard enSegundoPlano else { return }
        enSegundoPlano = false
        Web.llamar("alSoltarConexion", false)
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        try? AVAudioSession.sharedInstance().setActive(true)
        e.seguidos = 0; e.reconectando = false
        controles.esperando(e.directo ? "Conectando…" : "Abriendo…")
        cargar()
        cambiaLaGrabacion()
    }
    @objc private func interrupcion(_ n: Notification) {
        guard let t = n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt else { return }
        DispatchQueue.main.async {
            if t == AVAudioSession.InterruptionType.began.rawValue { if self.e.pausaDesde == nil && self.enMarcha { self.pausa() } }
            else { try? AVAudioSession.sharedInstance().setActive(true); self.controles.mostrar() }
        }
    }
    /// Se quitan los auriculares: pausa, como hacen todas las apps de vídeo.
    @objc private func cambiaElSonido(_ n: Notification) {
        guard n.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue else { return }
        DispatchQueue.main.async { if self.e.pausaDesde == nil && self.enMarcha { self.pausa(); self.controles.mostrar() } }
    }

    // MARK: Cerrar

    /// Por si la app se cierra sola con el vídeo puesto: qué se veía, por dónde iba y cuánta memoria quedaba.
    private func dejarDicho() { Registro.viendo("«\(e.titulo)», minuto \(Int(e.pos / 60)) (quedaban \(os_proc_available_memory() / 1_000_000) MB de memoria)") }
    private func guardarSitio() { if !e.directo && e.dur > 0 && e.pos > 0 { Web.llamar("alGuardarSitio", e.clave, e.pos, e.dur) } }

    /// Cerrar el vídeo y decir a la web por dónde iba. Si la web pone enseguida otra cosa (el capítulo siguiente), se sigue en esta misma pantalla.
    func salir(_ luego: (() -> Void)? = nil) {
        guard !saliendo else { return }
        saliendo = true
        espera?.cancel(); vigila?.invalidate(); pedido += 1
        let e = self.e, seguira = e.terminado || e.siguiente
        soltar()
        if !seguira { cerrarPantalla() } else { controles.esperando("") }
        var r: [String: Any] = ["bien": Array(e.bien), "fallos": Array(e.fallos), "va": e.directo ? -1 : e.va, "siguiente": e.siguiente]
        r["fallo"] = e.sinManera ?? NSNull()
        Web.llamar("alSalirDelReproductor", e.clave, e.pos, e.dur, e.terminado, r) {
            if seguira && self.saliendo { self.cerrarPantalla() }                // (si ha puesto otra cosa, «saliendo» ya es false)
            luego?()
        }
    }
    private func cerrarPantalla() {
        guard Reproductor.actual === self else { return }
        Reproductor.actual = nil
        Registro.viendo(nil)
        if e.usaLaCuenta { Vigia.shared.heCerrado() }
        UIApplication.shared.isIdleTimerDisabled = false
        Descargas.shared.esperar(false)
        let web = PantallaWeb.shared, escena = view.window?.windowScene
        let fin = {
            // De vuelta en la web, como estaba el móvil antes de abrir el vídeo
            if !self.tumbado && UIDevice.current.userInterfaceIdiom == .phone { escena?.requestGeometryUpdate(.iOS(interfaceOrientations: .portrait)) }
            web.setNeedsUpdateOfSupportedInterfaceOrientations()
            if Despierto.shared.si { Despierto.shared.alSalir() } else { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
            Web.llamar("alVolverALaApp")
            #if DEBUG
            Prueba.cerrado()
            #endif
        }
        if presentingViewController != nil { presentingViewController?.dismiss(animated: true, completion: fin) } else { fin() }
    }
}
