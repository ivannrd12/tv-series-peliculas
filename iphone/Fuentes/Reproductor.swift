/* =============================================================================
   Reproductor.swift — Ver un canal, una película o un capítulo, con el motor de VLC
   (abre lo que mandan los proveedores IPTV: .ts, HLS, MKV, sonido Dolby…).

   Lo mismo que ReproductorActivity.java y escritorio/nativo/reproductor.js:
     · todo lo que viene por http pasa por la app: una sola conexión con el servidor, que abre, repite y cierra ella (Conducto.swift);
     · qué hacer si no abre o se corta lo deciden las reglas de Turno.swift, y se le dice a quien está viendo;
     · un canal se abre por la dirección que funcionó la última vez (la web las pone en orden: Abierto.urlsCanal), y se le dice a la
       web cuál ha sido (alVerseCanal);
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
    /// A quién decirle en casa que la cuenta está en uso (Casa.swift), y cuál es este vídeo para la web (puede haberse abierto ya otro cuando este acabe de cerrarse).
    let casa: Casa.Donde?
    var vez: Int
    /// El sonido, movido a mano porque la película lo trae descuadrado (segundos; más de 0: suena más tarde).
    var desfase: Double
    var actual = 0, intento = 0, inicio = 0.0, pos = 0.0, dur = 0.0, cortes = 0
    var visto: Date?, bien = Set<String>(), fallos = Set<String>(), va = -1, sinManera: [String: Any]?
    /// En un canal: cuánto se va por detrás del directo y cuánto se puede retroceder (segundos; 0: no se puede).
    var atras = 0.0, ventana = 0.0, haIdoAtras = false          // (haIdoAtras: lo ha pedido, y diez segundos ya cuentan)
    /// Lo que no ha abierto: cuántas veces se ha repetido la misma dirección, por qué vuelta se va y la respuesta que mejor lo explica.
    /// Qué hacer lo deciden las reglas de Turno.siguiente: aquí solo se cuenta.
    var repetidas = 0, vuelta = 0, respuesta: Porque?
    /// Cuándo dejó de usar la cuenta el último aparato de casa (lo dice la web), y cuántas veces seguidas se ha parado VLC.
    var soltado = Date.distantPast, recargas = 0, incompleta = 0
    var reconectando = false, terminado = false, siguiente = false, apuntado = Date(), pausaDesde: Date?
    func deCero() { repetidas = 0; vuelta = 0; respuesta = nil; recargas = 0; incompleta = 0; reconectando = false }

    init(_ d: [String: Any]) {
        func t(_ k: String) -> String { d[k] as? String ?? "" }
        clave = t("clave"); titulo = t("titulo"); sub = t("sub"); sig = t("sig")
        urls = d["urls"] as? [String] ?? []
        directo = d["directo"] as? Bool ?? false; gratis = d["gratis"] as? Bool ?? false; libre = d["libre"] as? Bool ?? false
        gi = d["gi"] as? Int ?? -1
        inicio = d["inicio"] as? Double ?? 0
        if let t = d["soltado"] as? Double, t > 0 { soltado = Date(timeIntervalSince1970: t / 1000) }
        canales = (d["canales"] as? [[String: Any]] ?? []).compactMap(Canal.init)
        ajustes = d["ajustes"] as? [String: Any] ?? [:]
        teles = d["teles"] as? [[String: Any]] ?? []
        subtitulos = d["subtitulos"] as? [[String: Any]] ?? []
        let c = d["casa"] as? [String: Any]
        casa = Casa.Donde(c?["puntos"], c?["aparato"], c?["firma"])
        vez = d["vez"] as? Int ?? 0; desfase = d["desfase"] as? Double ?? 0
        actual = canales.firstIndex { $0.clave == clave } ?? 0
    }
    var canal: Canal? { directo && canales.indices.contains(actual) ? canales[actual] : nil }
    var archivo: Bool { !(urls.first ?? "").lowercased().hasPrefix("http") }
    /// ¿Lo que se abre ahora gasta la conexión de la cuenta? (lo gratuito y lo guardado, no)
    var usaLaCuenta: Bool { !archivo && !(gratis && gi < 0) && intento != gi }
    /// De quién es lo que se abre ahora: tu cuenta, u otra lista o servidor, que tiene su propio turno.
    var turno: Turno { usaLaCuenta ? .mia : .de(Red.url(urls[min(intento, urls.count - 1)])?.host ?? "nadie") }
    /// La siguiente dirección donde probar. Si el servidor ha dicho que no a la cuenta, pedirle el mismo canal en otro formato es
    /// llamar otra vez a la misma puerta: solo queda la emisión gratuita.
    func otraDireccion(_ causa: String = "") -> Int? { urls.indices.first { $0 > intento && !(directo && causa == "rechazada" && $0 != gi && intento != gi) } }
}

final class Reproductor: UIViewController, VLCMediaPlayerDelegate, UIGestureRecognizerDelegate {
    static private(set) var actual: Reproductor?
    /// «Datos del partido» de cada canal (los prepara la web: reproduccion/panel.js).
    private static var paneles: [String: String] = [:], partidos: [String: Double] = [:]
    /// El partido que se está viendo (0: ninguno): de ese no se avisa de los goles.
    static var partido: Double { actual.flatMap { $0.enSegundoPlano ? nil : partidos[$0.e.clave] } ?? 0 }
    /// Cerrar VLC tarda: fuera del hilo principal.
    private static let cierres = DispatchQueue(label: "vlc.cierres", qos: .userInitiated, attributes: .concurrent), cerrando = DispatchGroup()

    private(set) var e: Estado
    private var vlc: VLCMediaPlayer?, lienzo: UIView?, congelada: UIView?, medio: Intermediario?, av: MotorAV?
    /// El canal que se está descargando (Directo.swift), por qué byte se ha abierto en VLC y a qué hora llegó.
    private(set) var directo: Directo?
    private var abiertoEn = 0, abiertoHora = 0.0, moviendo: DispatchWorkItem?, haciaAtras: Double?, sinAV = Set<String>()
    private var controles: Controles!
    private var espera: DispatchWorkItem?, vigila: Timer?
    private var pedido = 0                      // cada vez que se pide algo a VLC (lo que llegue de lo anterior no cuenta)
    private var pedidoDesde = Date(), avanzo = Date(), acabado = false
    private var llenar = false, cambio = Date.distantPast, avisado = Date.distantPast, saliendo = false, enSegundoPlano = false, tumbado = true
    private var porVLC: Turno?                  // la conexión de la cuenta la tiene VLC (un HLS), y de quién es
    private var conVLC = false                  // ya se le ha dado (o se le va a dar) a VLC lo que se está pidiendo
    private var notado = false                  // y ya se ha notado (se cuenta una vez)
    private var corte: Porque?                  // el servidor ha cortado y se está volviendo a pedir (mientras, se ve lo guardado)
    /// Por donde llega lo que se está viendo (nil: un HLS o un archivo del iPhone).
    private var conducto: Conducto? { directo ?? medio }
    private var porSaltar: Double?, salto: (t: Double, desde: Date, veces: Int)?          // a dónde se ha pedido ir, hasta que VLC esté ahí

    // MARK: Abrir

    /// Nativo.reproducir(json): {clave, titulo, sub, directo, gratis, libre, urls[], inicio, canales[{c,n,u,a,g,l,pt,pi,pf,ps}], sig, teles[], ajustes}
    static func abrir(_ d: [String: Any]) {
        let e = Estado(d)
        guard !e.urls.isEmpty else { return }
        if let r = actual {
            // En pequeño y es lo mismo que se está viendo: a su tamaño, sin volver a abrirlo. Otra cosa: se cierra lo de antes (la conexión, lo primero) y se
            // abre grande. El capítulo que sigue solo, en el tamaño que esté
            let seguido = r.saliendo
            if r.marco != nil && !seguido && r.e.clave == e.clave && r.e.visto != nil { r.e.vez = e.vez } else { r.cambiarA(e) }
            if !seguido { r.ampliar() }
            return
        }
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

    // MARK: En pequeño

    /// El recuadro donde está mientras se sigue mirando por la app (Marco.swift); nil: a pantalla completa.
    private(set) var marco: Marco?
    private var mudandose = false, pulsos = 0
    func minimizar() {
        guard marco == nil, !mudandose, !saliendo, !controles.bloqueado, let detras = presentingViewController else { return }
        mudandose = true
        controles.cerrarPanel()
        let web = PantallaWeb.shared, escena = view.window?.windowScene
        detras.dismiss(animated: false) {
            self.mudandose = false
            guard !self.saliendo else { return }
            let m = Marco(self)
            self.marco = m
            self.controles.isHidden = true
            web.addChild(self)
            m.poner(en: web.view)
            self.didMove(toParent: web)
            m.reproduciendo(self.e.pausaDesde == nil); m.esperando(self.e.visto == nil)
            if !self.tumbado && UIDevice.current.userInterfaceIdiom == .phone { escena?.requestGeometryUpdate(.iOS(interfaceOrientations: .portrait)) }
            web.setNeedsUpdateOfSupportedInterfaceOrientations()
            Web.llamar("alVolverALaApp")
        }
    }
    func ampliar() {
        guard marco != nil, !mudandose, !saliendo else { return }
        mudandose = true
        let web = PantallaWeb.shared
        tumbado = web.view.bounds.width > web.view.bounds.height
        quitarMarco()
        controles.isHidden = false
        web.encima.present(self, animated: false) { self.mudandose = false; self.controles.mostrar() }
    }
    private func quitarMarco() {
        willMove(toParent: nil); view.removeFromSuperview(); removeFromParent()
        marco?.removeFromSuperview(); marco = nil
    }
    /// ¿Está gastando la conexión de la cuenta ahora mismo?
    var gastaLaCuenta: Bool { !saliendo && !enSegundoPlano && e.usaLaCuenta }

    // MARK: VLC

    /// Suelta lo que haya abierto. La conexión, al momento (lo siguiente espera su turno: Turno.paso). «luego»: cuando VLC también haya acabado.
    private func soltar(_ luego: (() -> Void)? = nil) {
        moviendo?.cancel(); haciaAtras = nil; corte = nil; conVLC = false
        if let x = av { av = nil; x.cerrar() }
        if let d = directo { directo = nil; d.callar(); if !Grabadora.shared.seQueda(d) { d.cerrar() } }
        if let x = medio { medio = nil; x.callar(); x.cerrar() }                   // (primero la conexión: así VLC no se queda esperando a que lleguen datos)
        quitarVLC()
        if let luego { Self.cerrando.notify(queue: .main, execute: luego) }
    }

    /// congelando: se va a abrir otra vez lo mismo. Mientras, se queda la última imagen en vez de la pantalla en negro.
    private func quitarVLC(congelando: Bool = false) {
        if !congelando { descongelar() }
        guard let viejo = vlc else { return }
        let tela = lienzo, t = porVLC
        if congelando, congelada == nil, e.visto != nil || e.reconectando, let tela, let foto = tela.snapshotView(afterScreenUpdates: false) {
            foto.frame = tela.frame; foto.autoresizingMask = [.flexibleWidth, .flexibleHeight]; foto.isUserInteractionEnabled = false
            view.insertSubview(foto, aboveSubview: tela); congelada = foto
        }
        vlc = nil; lienzo = nil; porVLC = nil; viejo.delegate = nil
        t?.cerrando(true)
        Self.parar(viejo, tela, t == nil ? 1.5 : 3) { t?.cerrada() }
    }

    private func descongelar() { congelada?.removeFromSuperview(); congelada = nil }

    /// Una cosa más que esperar antes de abrir otro vídeo. Devuelve a qué llamar cuando acabe (si en «tope» segundos no ha acabado, se sigue sin ella)
    private static func esperarA(_ que: String, _ tope: TimeInterval) -> () -> Void {
        cerrando.enter()
        var hecho = false
        let fin = { if !hecho { hecho = true; cerrando.leave() } }
        DispatchQueue.main.asyncAfter(deadline: .now() + tope) { if !hecho { Registro.apuntar("Tarda en cerrarse: \(que)"); fin() } }
        return { DispatchQueue.main.async(execute: fin) }
    }

    /// Cuando no quede nada cerrándose (ni vídeo ni conexión).
    static func alSoltarse(_ f: @escaping () -> Void) { cerrando.notify(queue: .main) { Turno.mia.alCerrarse(f) } }

    /// En VLC, `stop()` vuelve al momento (y avisa de que ha parado), pero el vídeo y su conexión se siguen cerrando en otro hilo.
    /// Solo es seguro que ha acabado cuando el reproductor se libera, que espera a ese hilo. Y tiene que liberarse aquí, fuera del hilo principal:
    /// si lo suelta el principal, se queda esperando a VLC, VLC al hilo principal, y la app se congela.
    private static func parar(_ viejo: VLCMediaPlayer, _ tela: UIView?, _ tope: TimeInterval, _ yaEsta: @escaping () -> Void) {
        let fin = esperarA(tope < 3 ? "el vídeo" : "el vídeo y su conexión", tope)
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
                DispatchQueue.main.async { tela?.removeFromSuperview(); fin(); yaEsta() }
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
        if !e.reconectando && e.repetidas == 0 && e.respuesta == nil && e.vuelta == 0 { controles.esperando(e.directo ? "Conectando…" : "Abriendo…") }
        let frenado = e.usaLaCuenta ? e.turno.aviso() : ""
        if !frenado.isEmpty { controles.esperando(frenado) }
        soltar()
        guard let u = dir.lowercased().hasPrefix("http") ? Red.url(dir) : (Carpeta.archivo(dir) ?? URL(fileURLWithPath: dir)) else { return noAbre(("otra", 0)) }
        let trozos = u.pathExtension.lowercased() == "m3u8"
        if trozos && e.directo && !sinAV.contains(dir) && (!e.usaLaCuenta || Cuenta.proteger(dir) == dir) { return cuandoSePueda(mio) { self.ponerEnAV(u, dir) } }
        if u.isFileURL { return cuandoSePueda(mio) { self.ponerEnVLC(u) } }
        if trozos || u.pathExtension.lowercased() == "mpd" { return abrirSuelto(u, mio) }
        // Al servidor se le pide ya (a su turno); mientras, acaba de cerrarse lo de antes y se prepara VLC
        let espera = e.otraDireccion() == nil ? 12.0 : 7.0, c: Conducto
        if e.directo {
            if let d = Grabadora.shared.directo(u) { directo = d; escuchar(d); return darAVLC(d, mio) }          // ya se está grabando este mismo canal: sirve esa descarga
            let d = Directo(u, e.turno, ajustes: e.ajustes); directo = d; c = d
        } else { let x = Intermediario(u, e.turno); medio = x; c = x }
        escuchar(c)
        c.empezar(tope: espera) { [weak self] bien in
            guard let self, self.pedido == mio, self.conducto === c else { return }
            guard bien else { self.soltar(); return self.abrirSuelto(u, mio) }      // iOS no deja, o no hay sitio: directamente con VLC
            if self.e.repetidas == 0 && self.e.vuelta == 0 || c.visto { self.darAVLC(c, mio) }          // (si se está insistiendo, VLC espera a que haya algo que ver)
        }
    }
    /// Cuando VLC haya acabado de cerrar lo de antes, si aún hace falta.
    private func cuandoSePueda(_ mio: Int, _ f: @escaping () -> Void) {
        Self.cerrando.notify(queue: .main) { [weak self] in if let self, self.pedido == mio, !self.saliendo, !self.enSegundoPlano { self.pedidoDesde = Date(); f() } }
    }
    /// Lo que no puede pasar por el conducto (HLS): lo pide VLC, a su turno.
    private func abrirSuelto(_ u: URL, _ mio: Int) {
        let t = e.turno, cuenta = e.usaLaCuenta
        cuandoSePueda(mio) { [weak self] in
            guard cuenta else { self?.ponerEnVLC(u); return }
            t.paso(en: .main, { self?.pedido == mio && self?.saliendo == false }) { guard let self else { return }; self.pedidoDesde = Date(); self.porVLC = t; self.ponerEnVLC(u) }
        }
    }
    private func darAVLC(_ c: Conducto, _ mio: Int) {
        if conVLC { return }
        conVLC = true
        cuandoSePueda(mio) { [weak self] in
            guard let self, self.conducto === c else { return }
            if let x = c as? Intermediario, let u = x.direccion { return self.ponerEnVLC(u) }
            guard let d = c as? Directo else { return }
            let abrir = { [weak self] (v: URL?, t: TimeInterval) in if let self, self.pedido == mio, self.directo === d, let v { self.abrirEn(v, t) } }
            if Grabadora.shared.directo(d.real) === d { d.direccion(atras: 2.5, abrir) } else { d.direccion(byte: 0, abrir) }
        }
    }
    /// Lo que cuenta el conducto.
    private func escuchar(_ c: Conducto) {
        let si = { [weak self, weak c] (f: @escaping (Reproductor, Conducto) -> Void) in if let self, let c, self.conducto === c, !self.saliendo, !self.enSegundoPlano { f(self, c) } }
        c.alLlegar = { si { r, c in r.pedidoDesde = Date(); r.darAVLC(c, r.pedido) } }
        c.esLista = { si { r, c in let u = c.real; r.soltar(); r.pedido += 1; r.abrirSuelto(u, r.pedido) } }          // era HLS sin decirlo: la pide VLC
        c.noAbre = { p in si { r, _ in r.noAbre(p) } }
        c.alCorte = { p in si { r, _ in
            r.corte = p
            if p == nil { r.avanzo = Date(); r.notado = false }
        } }
        c.seRinde = { p in si { r, _ in r.noSigue(p) } }
    }
    private func abrirEn(_ v: URL, _ t: TimeInterval) {
        abiertoEn = Int(v.deletingPathExtension().lastPathComponent) ?? 0; abiertoHora = t
        ponerEnVLC(v)
    }
    /// VLC ha llegado hasta un corte del canal: se abre por lo que ha venido detrás (o se espera a que venga).
    private func seguirTrasElCorte(_ d: Directo) {
        let mio = pedido
        controles.esperando(corte.map(Self.texto) ?? "")
        quitarVLC(congelando: true)
        d.siguienteCorte(abiertoEn) { [weak self, weak d] b in
            guard let self, let d, self.pedido == mio, self.directo === d, !self.saliendo else { return }
            d.direccion(byte: b) { v, t in self.abrirOtraVez(d, mio, v, t) }
        }
    }
    private func abrirOtraVez(_ d: Directo, _ mio: Int, _ v: URL?, _ t: TimeInterval) {
        guard pedido == mio, directo === d, !saliendo, let v else { return }
        acabado = false; e.reconectando = true; e.visto = nil
        abrirEn(v, t)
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
            self.otraVez()
        }
    }

    private func ponerEnVLC(_ u: URL) {
        let m = VLCMedia(url: u), a = self.e.ajustes
        m.addOption(":http-user-agent=\(Red.AGENTE)")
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
        descongelar()
        e.visto = Date(); e.bien.insert(e.clave); e.fallos.remove(e.clave); e.va = e.intento; e.inicio = 0; e.repetidas = 0; e.vuelta = 0; e.respuesta = nil
        porVLC?.dicho("", e.urls[e.intento])
        if e.directo { Web.llamar("alVerseCanal", e.clave, e.intento) }          // la próxima vez se abre directamente por aquí
        if haciaAtras == nil { Registro.apuntar("Se ve: \(e.titulo) (dirección \(e.intento + 1) de \(e.urls.count)\(av != nil ? ", con el reproductor de iOS" : ""))") }          // (al retroceder o volver al directo se abre otra vez lo guardado: no es una conexión nueva)
        dejarDicho()
        controles.esperando(nil)
        controles.reproduciendo(true)
        if !e.reconectando { controles.mostrar(); if e.directo && e.intento == e.gi { controles.aviso(e.intento == 0 ? "Emisión gratuita: no gasta tu cuenta" : "En tu lista ahora no va: es la emisión gratuita de la cadena") } }
        e.reconectando = false
        haciaAtras = nil
        guard let p else { return ajustarImagen() }
        for s in e.subtitulos { if let t = s["u"] as? String, let u = Red.url(t) { p.addPlaybackSlave(u, type: .subtitle, enforce: false) } }
        if e.desfase != 0 { p.currentAudioPlaybackDelay = Int(e.desfase * 1_000_000) }
        if ["no", ""].contains(e.ajustes["subs"] as? String ?? "no") { p.currentVideoSubTitleIndex = -1 }
        ajustarImagen()
        #if DEBUG
        Prueba.seVe()
        #endif
    }

    /// Cada segundo: ¿sigue llegando vídeo? VLC se queda esperando para siempre a un servidor que no contesta.
    private func vigilar() {
        pulsos += 1; if e.directo && pulsos % 4 == 0 && !saliendo && !enSegundoPlano { Web.ejecutar("window.alPulso && alPulso(); 0") }          // (los datos del partido: con el vídeo delante, iOS duerme los relojes de la web)
        guard vlc != nil || av != nil, !saliendo, !acabado, !enSegundoPlano else { return }
        if let m = av { e.atras = m.atras; e.ventana = m.maximo }
        if let d = directo {
            d.atrasMaximo { [weak self] v in if let self, self.directo === d { self.e.ventana = v } }
            if e.pausaDesde != nil { e.atras = min(max(e.atras, Date().timeIntervalSince1970 - abiertoHora - e.pos), max(e.ventana, 1)) }
        }
        let quieto = Date().timeIntervalSince(avanzo)
        if e.visto == nil {
            if let p = vlc, p.hasVideoOut && p.isPlaying { empiezaAVerse(p) }
            else if let c = conducto {                                              // del servidor se encarga el conducto: aquí, solo que VLC no pueda con lo que le llega
                if corte != nil { pedidoDesde = Date(); controles.esperando(Self.texto(corte!)) }
                else if c.visto && Date().timeIntervalSince(pedidoDesde) > (e.directo ? 15 : 30) { acabado = true; if e.reconectando { otraVez() } else { noAbre(("otra", 0)) } }
            } else if Date().timeIntervalSince(pedidoDesde) > (e.otraDireccion() == nil ? 15 : 12) { acabado = true; if e.reconectando { otraVez() } else { noAbre(("red", 0)) } }
        } else if e.pausaDesde == nil {
            if corte == nil && quieto > (conducto != nil ? 26 : e.directo ? 14 : 25) { acabado = true; otraVez() }
            else if quieto > (e.directo ? 2 : 3) { if corte != nil && !notado { notado = true; e.cortes += 1 }; controles.esperando(corte.map(Self.texto) ?? "") } else { controles.esperando(nil) }
        }
        controles.tiempo(e)
        if !e.directo, e.visto != nil, Date().timeIntervalSince(e.apuntado) > 60 { e.apuntado = Date(); guardarSitio(); dejarDicho() }        // por si se apaga el iPhone
    }

    // MARK: Se corta, no se abre, se acaba

    // Con el servidor habla el conducto; aquí se decide qué hacer con lo que cuenta (las reglas, en Turno.swift) y se le dice a quien está viendo.

    private static let AUN_LA_CUENTA = "Tu proveedor aún cuenta la conexión de antes. Esperando a que la suelte…"
    private static func texto(_ p: Porque) -> String { p.causa == "rechazada" ? AUN_LA_CUENTA : p.causa == "servidor" ? "El servidor está fallando (error \(p.http)). Reintentando…" : "El servidor ha cortado. Reconectando…" }

    /// VLC ha acabado con lo que tenía: el final de la película, un corte del canal, o que no puede con ello.
    private func alAcabarse(_ error: Bool) {
        guard e.visto != nil || e.reconectando else { return noAbre((e.archivo || conducto?.visto == true ? "otra" : "red", 0)) }
        if let d = directo, !error { return seguirTrasElCorte(d) }
        if e.directo || error { return otraVez() }
        let aMedias = e.dur > 0 && e.pos < e.dur * 0.9 && e.dur - e.pos > 120
        guard aMedias || e.dur <= 0, let paso = medio else { if aMedias { return otraVez() }; e.terminado = true; return salir() }
        // No ha acabado, o no se sabe lo que dura: ¿ha leído VLC hasta el último byte?
        let mio = pedido
        paso.hastaElFinal { [weak self] entera in
            guard let self, self.pedido == mio, !self.saliendo else { return }
            if entera && !aMedias { self.e.terminado = true; return self.salir() }
            if entera { self.e.incompleta += 1; if self.e.incompleta > 1 { return self.noSigue(("incompleta", 0)) } }          // dos veces, y ahí no hay más película
            self.otraVez()
        }
    }
    private func despues(_ t: TimeInterval, _ f: @escaping () -> Void) {
        espera?.cancel()
        let w = DispatchWorkItem { [weak self] in if self?.saliendo == false { f() } }
        espera = w
        DispatchQueue.main.asyncAfter(deadline: .now() + t, execute: w)
    }

    /// No ha llegado a abrirse por esta dirección: qué se hace lo deciden las reglas (Turno.siguiente).
    private func noAbre(_ p: Porque) {
        acabado = true
        Registro.apuntar("«\(e.titulo)»: la dirección \(e.intento + 1) de \(e.urls.count) no va (\(p.http > 0 ? "el servidor contesta \(p.http)" : p.causa))")
        if e.respuesta == nil || e.respuesta!.causa == "no_esta" { e.respuesta = p }          // la que mejor lo explica: la primera, salvo que solo diga «aquí no está»
        porVLC?.dicho(p.causa, e.urls[e.intento])
        let otra = e.otraDireccion(p.causa)
        var t = 0.0
        let q: Turno.Que = e.archivo ? .dejar : e.turno.siguiente(p.causa, repetidas: e.repetidas, vuelta: e.vuelta, otra: otra != nil, soltado: e.soltado)
        switch q {
        case .dejar: return noHayManera(e.respuesta!)
        case .repetir(let s): t = s; e.repetidas += 1; controles.esperando(Self.AUN_LA_CUENTA)
        case .otra: e.intento = otra!; e.repetidas = 0; controles.esperando(e.directo ? "Probando de otra forma…" : "Probando en otro servidor…")
        case .vuelta(let s): t = s; e.vuelta += 1; e.intento = 0; e.repetidas = 0; e.respuesta = nil; controles.esperando(p.causa == "red" ? "El servidor no contesta. Otro intento…" : "El servidor está fallando. Otro intento…")
        }
        soltar()
        despues(t) { [weak self] in self?.cargar() }
    }

    /// VLC se ha parado con el vídeo en marcha. Si lee del conducto, se le vuelve a dar lo mismo sin tocar la conexión; si no, se vuelve a pedir.
    private func otraVez() {
        if let v = e.visto, Date().timeIntervalSince(v) > 20 { e.recargas = 0 }
        e.recargas += 1; e.cortes += 1
        if !e.directo { e.inicio = max(e.inicio, e.pos) + (conducto != nil ? Double(e.recargas - 1) * 4 : 0) }          // (si es un trozo del archivo que no se entiende, un poco más adelante)
        guard let t = conducto != nil ? (e.recargas > 4 ? nil : 0) : Turno.trasCorte(e.recargas - 1) else { return noSigue((conducto != nil ? "otra" : "red", 0)) }
        Registro.apuntar("«\(e.titulo)» se ha parado: \(conducto != nil ? "se abre otra vez lo que está llegando" : "se vuelve a pedir")")
        e.visto = nil; e.reconectando = true
        controles.esperando(conducto != nil ? "" : "El servidor ha cortado. Reconectando…")
        guard let c = conducto else { soltar(); return despues(t) { [weak self] in self?.cargar() } }
        quitarVLC(congelando: true)
        let mio = pedido, atras = max(2.5, e.atras)
        cuandoSePueda(mio) { [weak self] in
            guard let self, self.conducto === c else { return }
            if let d = c as? Directo { return d.direccion(atras: atras) { v, t in self.abrirOtraVez(d, mio, v, t) } }
            self.acabado = false
            if let u = (c as? Intermediario)?.direccion { self.ponerEnVLC(u) }
        }
    }

    /// Se estaba viendo y el servidor no deja seguir. Una película se cierra guardando por dónde iba; un canal se queda, con el porqué.
    private func noSigue(_ p: Porque) { noHayManera(p, minuto: e.directo ? nil : Int(max(e.inicio, e.pos) / 60)) }

    private func noHayManera(_ p: Porque, minuto: Int? = nil) {
        acabado = true
        if e.directo {
            if e.va < 0 { e.bien.remove(e.clave); e.fallos.insert(e.clave) }        // (si se ha llegado a ver, no está «caído»)
            Registro.apuntar("No se puede reproducir: \(e.titulo)")
            e.respuesta = p; e.visto = nil
            soltar()
            controles.esperando(nil)
            let otro = e.canales.count > 1 ? "\nPrueba otro canal." : ""
            controles.fallo("No se puede ver «\(e.titulo)». Comprobando por qué…" + otro)
            let mio = pedido
            return Self.alSoltarse { [weak self] in self?.porQueSeCorta { c, _ in          // cómo está la cuenta, y si es este canal
                if let self, self.pedido == mio, !self.saliendo { self.controles.fallo("No se puede ver «\(self.e.titulo)».\n\(c)") }
            } }
        }
        let fallo = FalloPeli(p), error = p.http > 0 ? " (error \(p.http))" : ""
        let texto = p.causa == "incompleta" ? "El archivo de tu proveedor está incompleto: acaba en el minuto \(minuto ?? 0)."
            : minuto != nil && p.causa == "otra" && !e.archivo ? "El archivo de tu proveedor está estropeado a partir del minuto \(minuto!)."
            : minuto != nil && !e.archivo ? "Se ha cortado en el minuto \(minuto!) y el servidor no deja seguir\(error)." + (p.causa == "rechazada" && !e.libre ? " Suele ser porque tu cuenta se está usando en otro aparato." : "") + " Se ha guardado por dónde ibas: prueba dentro de un rato."
            : fallo.texto(tuya: !e.libre, archivo: e.archivo)
        if fallo.delTitulo && !e.archivo { e.fallos.insert(e.clave) }
        Registro.apuntar("«\(e.titulo)»: \(texto)")
        if minuto != nil { e.pos = max(e.inicio, e.pos) }
        // Se cierra, y la web dice por qué y qué se puede hacer (pantallas/nosve.js)
        e.sinManera = ["causa": p.causa == "incompleta" ? "otra" : p.causa, "http": p.http, "texto": texto, "archivo": e.archivo]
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
        e.actual = i; e.clave = c.clave; e.titulo = c.nombre; e.urls = c.urls; e.intento = 0; e.gratis = c.gratis; e.libre = c.libre; e.gi = c.gi; e.va = -1
        e.deCero(); e.cortes = 0; e.visto = nil; e.pos = 0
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
        despues(seguido ? 0.6 : 0.12) { [weak self] in self?.cargar() }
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
        e.deCero(); e.intento = 0; controles.esperando("Conectando…"); cargar()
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
            self.quitarVLC(congelando: true)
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
            "cajas": e.casa?.puntos ?? [], "aparato": e.casa?.aparato ?? "", "firma": e.casa?.firma ?? "",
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
    /// Mover el sonido (segundos) hasta que la voz cuadre con los labios. La web lo guarda para ese título.
    func desfasar(_ s: Double) {
        guard let p = vlc, !e.directo else { return }
        e.desfase = max(-5, min(5, (s * 100).rounded() / 100))
        p.currentAudioPlaybackDelay = Int(e.desfase * 1_000_000)
        Web.llamar("alAjustarSonido", e.clave, e.desfase)
        controles.aviso(e.desfase == 0 ? "El sonido, como viene en el vídeo" : String(format: "El sonido va %.2f s más %@", abs(e.desfase), e.desfase > 0 ? "tarde" : "pronto").replacingOccurrences(of: ".", with: ","))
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
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        // En el recuadro pequeño: al acabar de quitar la pantalla completa, iOS le devuelve su tamaño de antes, y solo se veía el centro de la imagen
        if let m = marco, view.frame != m.bounds { view.transform = .identity; view.frame = m.bounds }
        if llenar { ajustarImagen() }
    }
    #if DEBUG
    /// (las pruebas) Lo que mide la pantalla del vídeo y lo que mide la imagen de VLC dentro.
    var medidas: (CGRect, [CGRect]) { (view.bounds, lienzo?.subviews.map(\.frame) ?? []) }
    #endif

    func mandar(a t: [String: Any]) {
        guard let ip = t["ip"] as? String else { return }
        let c = e.clave, i = e.directo ? 0 : e.pos
        salir {
            Web.ejecutar("(async () => { const antes = Teles.destino; Teles.elegir(\(ip.js)); try { await enviarATele(\(c.js), \(i)); } finally { Teles.elegir(antes); } })(); 0")
        }
    }

    func porQueSeCorta(_ ok: @escaping (String, [String]) -> Void) {
        if e.archivo { return ok("Esto está guardado en el iPhone: no depende de la red.", []) }
        let s = vlc?.media?.statistics, nunca = e.visto == nil, suya = e.urls.indices.first { $0 != e.gi } ?? 0
        Diagnostico.analizar(url: e.urls[nunca ? suya : min(e.intento, e.urls.count - 1)], canal: nunca ? e.respuesta : nil, recibe: Double(s?.inputBitrate ?? 0) * 8_000_000, necesita: Double(s?.demuxBitrate ?? 0) * 8_000_000, reconexiones: e.cortes, seVe: e.visto != nil) { c, l in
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
        soltar(); Self.alSoltarse { Despierto.shared.alSalir(); DispatchQueue.main.asyncAfter(deadline: .now() + 1.5, execute: fin) }
    }
    func aPrimerPlano() {
        guard enSegundoPlano else { return }
        enSegundoPlano = false
        Web.llamar("alSoltarConexion", false)
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        try? AVAudioSession.sharedInstance().setActive(true)
        e.deCero()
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
        var r: [String: Any] = ["bien": Array(e.bien), "fallos": Array(e.fallos), "va": e.directo ? -1 : e.va, "siguiente": e.siguiente, "vez": e.vez]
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
        if marco != nil { quitarMarco(); fin() } else if presentingViewController != nil { presentingViewController?.dismiss(animated: true, completion: fin) } else { fin() }
    }
}
