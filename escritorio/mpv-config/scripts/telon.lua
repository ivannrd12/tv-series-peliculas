--[[ ===========================================================================
  telon.lua — Los controles del reproductor en el ordenador, con el aspecto de la app.

  Sustituyen a los de serie de mpv:
    al mover el ratón   arriba, el título en grande; abajo, la línea de tiempo y los botones
    al cambiar de canal el faldón: número y nombre, lo que echan, por dónde va y lo siguiente
    avisos              «Reconectando…», «Canal 12…»: una etiqueta arriba
    al acabar un capítulo, la tarjeta «Siguiente capítulo» (lo mismo que en el móvil y la tele: Siguiente.java)

  nativo/reproductor.js le manda los datos con script-message-to telon:
    datos {json}   qué se está viendo       canal {json}   enseñar el faldón       desfase n   cuánto se retrasa el sonido
    mini si|no     el vídeo está en pequeño, en una esquina
    aviso texto ms un aviso (sin texto: quitarlo)      hoja si|no   los datos del partido están puestos a la derecha (hojapartido.js):
                   los clics de ese lado y ◀ ▶ son suyos
  Lo que pulsan los botones vuelve como «script-message tvsp …», igual que las teclas (input.conf).
  Se dibuja en ASS sobre una pantalla que mide siempre 720 de alto. Solo se repinta si algo cambia.
=========================================================================== ]]
local mp, utils = require "mp", require "mp.utils"
local ICONOS = dofile(mp.command_native({ "expand-path", "~~/controles-iconos.lua" }))

local ALTO, ANCHO = 720, 1280
local ROJO, BLANCO, NEGRO = "2F0FD9", "FFFFFF", "000000"          -- (ASS: azul, verde, rojo)
local GRANDE, NORMAL = "Telon Titulos", "Telon Texto"
local MARGEN, OCULTAR = 40, 2.4

local datos = {}                                                    -- lo que manda la app
local prop = { pos = 0, dur = 0, pausa = false, vol = 100, mudo = false, completa = false, quieto = false, desde = 0, hasta = 0 }
local raton = { x = -1, y = -1, dentro = false }
local visto, alfa, faldon, aviso = 0, 0, 0, nil                     -- hasta cuándo se enseñan (hora de mp.get_time)
local arrastra, arrastra_x, arrastra_w, zonas = nil, 0, 1, {}
local ajuste, desfase = false, 0                                    -- el cuadro de ajustar el sonido · lo que se retrasa (s)
local mini = false                                                  -- en pequeño, en una esquina
local hoja, TODO = false, 1280                                      -- ¿están puestos los datos del partido? · el ancho con ellos
--- Lo que ocupan a la derecha (las mismas cuentas que medidas() en hojapartido.js), en nuestra escala.
local function hojaAncho(w, h) return hoja and math.min(430 * math.max(.8, math.min(3, h / 900)), w * .55) * ALTO / h or 0 end
local capa, antes, medida = mp.create_osd_overlay("ass-events"), nil, 0
capa.z = 2

-- ---------------------------------------------------------------- dibujo
local function a(v) return string.format("%02X", math.max(0, math.min(255, math.floor(255 - v * 255 + .5)))) end
local function limpio(t) return (tostring(t or ""):gsub("\\", "\\\226\129\160"):gsub("{", "\\{"):gsub("\n", " ")) end
local ev = {}
local function caja(x, y, w, h, color, op, r)
  r = math.min(r or 0, w / 2, h / 2)
  local d
  if r > 0 then
    local k = r * .4477
    d = string.format("m %.1f 0 l %.1f 0 b %.1f 0 %.1f %.1f %.1f %.1f l %.1f %.1f b %.1f %.1f %.1f %.1f %.1f %.1f l %.1f %.1f b %.1f %.1f 0 %.1f 0 %.1f l 0 %.1f b 0 %.1f %.1f 0 %.1f 0",
      r, w - r, w - k, w, k, w, r, w, h - r, w, h - k, w - k, h, w - r, h, r, h, k, h, h - k, h - r, r, k, k, r)
  else d = string.format("m 0 0 l %.1f 0 l %.1f %.1f l 0 %.1f", w, w, h, h) end
  ev[#ev + 1] = string.format("{\\an7\\pos(%.1f,%.1f)\\bord0\\shad0\\blur0\\1c&H%s&\\1a&H%s&\\p1}%s", x, y, color, a(op), d)
end
local function texto(x, y, t, tam, o)
  o = o or {}
  ev[#ev + 1] = string.format("{\\an%d\\pos(%.1f,%.1f)\\q2\\bord0\\shad0\\fn%s\\fs%.0f\\1c&H%s&\\1a&H%s&%s}%s", o.an or 7, x, y, o.grande and GRANDE or NORMAL, tam,
    o.color or BLANCO, a((o.op or 1)), o.ancho and string.format("\\clip(%d,0,%d,%d)", x - 4, x + o.ancho, ALTO) or "", limpio(t))
end
local function icono(n, x, y, lado, color, op)
  local k = lado / 256 * 100
  ev[#ev + 1] = string.format("{\\an7\\pos(%.1f,%.1f)\\bord0\\shad0\\fscx%.2f\\fscy%.2f\\1c&H%s&\\1a&H%s&\\p1}%s", x - lado / 2, y - lado / 2, k, k, color or BLANCO, a(op or 1), "m 0 0 m 256 256 " .. ICONOS[n])
end
--- La sombra de arriba o de abajo, para que se lean los textos: un bloque negro medio fuera de la pantalla, muy difuminado
--- (libass guarda el difuminado: solo cuesta la primera vez).
local function sombra(arriba, alto, op)
  local y0, y1 = -160, alto - 90
  if not arriba then y0, y1 = ALTO - alto + 90, ALTO + 160 end
  ev[#ev + 1] = string.format("{\\an7\\pos(-200,%d)\\bord0\\shad0\\blur60\\1c&H000000&\\1a&H%s&\\p1}m 0 0 l %d 0 l %d %d l 0 %d", y0, a(op), ANCHO + 400, ANCHO + 400, y1 - y0, y1 - y0)
end
local function hora(s)
  s = math.max(0, math.floor(s or 0))
  local h, m, x = math.floor(s / 3600), math.floor(s % 3600 / 60), s % 60
  return h > 0 and string.format("%d:%02d:%02d", h, m, x) or string.format("%d:%02d", m, x)
end
local reloj = function(t) return os.date("%H:%M", t) end

--- Un botón: su icono (o etiqueta), lo que hace y su nombre, que sale encima al poner el ratón.
local function boton(n, x, y, lado, nombre, hacer, op)
  local alto = math.max(28, lado * .5)
  local en = raton.dentro and math.abs(raton.x - x) < lado * .75 and math.abs(raton.y - y) < alto
  if en then caja(x - lado * .75, y - lado * .75, lado * 1.5, lado * 1.5, BLANCO, .16 * op, lado) end
  icono(n, x, y, lado * (en and 1.08 or 1), BLANCO, op)
  if en and nombre then texto(x, y - lado * .75 - 8, nombre, 19, { an = 2, op = op }) end
  zonas[#zonas + 1] = { x - lado * .75, y - alto, x + lado * .75, y + alto, hacer }
end

local tvsp = function(...) mp.commandv("script-message", "tvsp", ...) end

-- ¿Se está en directo o viendo algo de antes? Lo que se va por detrás del final de lo guardado sube y baja sin parar
-- (los datos llegan a trozos), así que no vale un límite fijo: el botón parpadeaba. Manda lo que se ha hecho: se está en
-- directo hasta que se vuelve atrás, se pausa un rato o se queda muy atrás de verdad. (Lo mismo que EnDirecto.java.)
local vivo, alFinal, buscando, posVista, pausaDesde, lejosDesde = true, false, false, 0, nil, nil
local function alDirecto() vivo = true; lejosDesde = nil; pausaDesde = nil end
local function volverAlDirecto() alFinal = true; mp.commandv("seek", 100, "absolute-percent") end
local function mirarDirecto()
  if not (vivo and datos.directo) then return end
  if prop.hasta - prop.pos < 40 then lejosDesde = nil
  elseif not lejosDesde then lejosDesde = mp.get_time()
  elseif mp.get_time() - lejosDesde > 5 then vivo = false end
end
mp.register_event("start-file", alDirecto)
mp.register_event("seek", function() buscando = true end)
mp.register_event("playback-restart", function()
  if not buscando then return end
  buscando = false
  local pos = mp.get_property_number("time-pos") or prop.pos
  if alFinal or prop.hasta - pos < 5 then alDirecto() elseif pos < posVista - 3 then vivo = false end
  alFinal = false; posVista = pos
end)
mp.observe_property("time-pos", "number", function(_, v) if v and not buscando and math.abs(v - posVista) < 3 then posVista = v elseif v and posVista == 0 then posVista = v end; mirarDirecto() end)
mp.observe_property("pause", "bool", function(_, si)
  if si then pausaDesde = mp.get_time() elseif pausaDesde then if mp.get_time() - pausaDesde > 6 then vivo = false end; pausaDesde = nil end
end)

-- ---------------------------------------------------------------- los controles
--- En directo se puede retroceder hasta donde llega lo guardado: la línea va de ahí a ahora.
local function tramo()
  if datos.directo then return prop.desde, math.max(prop.hasta, prop.desde + 1) end
  return 0, math.max(prop.dur, 1)
end
local function controles(op)
  sombra(true, 210, .8 * op); sombra(false, 260, .92 * op)
  -- Arriba: volver y el título
  boton("volver", MARGEN + 12, 52, 30, nil, function() tvsp("cerrar") end, op)
  texto(MARGEN + 46, 24, datos.titulo or "", 52, { grande = true, op = op, ancho = ANCHO - 320 })
  local bajo = datos.directo and datos.programa or datos.sub
  if bajo and bajo ~= "" then texto(MARGEN + 48, 74, bajo, 22, { op = .85 * op, ancho = ANCHO - 320 }) end
  -- La línea de tiempo
  local x0, x1, y = MARGEN, ANCHO - MARGEN, ALTO - 104
  local ini, fin = tramo()
  local va = math.max(0, math.min(1, (prop.pos - ini) / (fin - ini)))
  if datos.directo and vivo then va = 1 end           -- en directo de verdad: la línea, llena
  if arrastra == "linea" then va = math.max(0, math.min(1, (raton.x - x0) / (x1 - x0))) end
  local en = arrastra == "linea" or (raton.dentro and math.abs(raton.y - y) < 16)
  local g = en and 8 or 5
  caja(x0, y - g / 2, x1 - x0, g, BLANCO, .3 * op, g / 2)
  if va > 0 then caja(x0, y - g / 2, math.max(g, (x1 - x0) * va), g, ROJO, op, g / 2) end
  caja(x0 + (x1 - x0) * va - (en and 9 or 7), y - (en and 9 or 7), en and 18 or 14, en and 18 or 14, BLANCO, op, 9)
  zonas[#zonas + 1] = { x0 - 6, y - 16, x1 + 6, y + 16, nil, "linea" }
  if en and raton.x >= x0 and raton.x <= x1 then
    local t = ini + (fin - ini) * (raton.x - x0) / (x1 - x0)
    texto(raton.x, y - 16, datos.directo and (fin - t < 8 and "En directo" or "−" .. hora(fin - t)) or hora(t), 20, { an = 2, op = op })
  end
  -- Los botones
  local by, atraso = ALTO - 52, fin - prop.pos
  local x = MARGEN + 16
  boton(prop.pausa and "play" or "pausa", x, by, 36, prop.pausa and "Seguir" or "Pausa", function() mp.commandv("cycle", "pause") end, op); x = x + 62
  boton("atras10", x, by, 31, "10 segundos atrás", function() mp.commandv("seek", -10) end, op); x = x + 54
  boton("adelante10", x, by, 31, "10 segundos adelante", function() mp.commandv("seek", 10) end, op); x = x + 58
  boton((prop.mudo or prop.vol < 1) and "silencio" or "volumen", x, by, 31, "Silencio", function() mp.commandv("cycle", "mute") end, op); x = x + 30
  local vw = 96
  caja(x, by - 2.5, vw, 5, BLANCO, .3 * op, 2.5)
  caja(x, by - 2.5, math.max(5, vw * (prop.mudo and 0 or prop.vol / 100)), 5, BLANCO, op, 2.5)
  caja(x + vw * (prop.mudo and 0 or prop.vol / 100) - 6, by - 6, 12, 12, BLANCO, op, 6)
  zonas[#zonas + 1] = { x - 6, by - 18, x + vw + 6, by + 18, nil, "volumen", x, vw }; x = x + vw + 34
  if datos.directo then
    caja(x, by - 15, vivo and 96 or 146, 30, vivo and ROJO or BLANCO, (vivo and 1 or .22) * op, 5)
    texto(x + (vivo and 48 or 73), by, vivo and "En directo" or "Volver al directo", 19, { an = 5, op = op })
    if not vivo then zonas[#zonas + 1] = { x, by - 18, x + 146, by + 18, volverAlDirecto } end
    texto(x + (vivo and 112 or 162), by, vivo and "" or "−" .. hora(atraso), 21, { an = 4, op = .9 * op })
  else texto(x, by, hora(prop.pos) .. "  de  " .. hora(prop.dur), 21, { an = 4, op = .9 * op }) end
  -- …y a la derecha
  local d = ANCHO - MARGEN - 16
  boton(prop.completa and "salir_completa" or "completa", d, by, 31, prop.completa and "Salir" or "Pantalla completa", function() mp.commandv("cycle", "fullscreen") end, op); d = d - 56
  boton("mini", d, by, 31, "En pequeño, y seguir en la app", function() tvsp("mini") end, op); d = d - 56
  boton("subtitulos", d, by, 31, "Subtítulos", function() mp.commandv("cycle", "sub"); mp.osd_message("") end, op); d = d - 56
  boton("audio", d, by, 31, "Audio", function() tvsp("audio") end, op); d = d - 56
  if not datos.directo then boton("desfase", d, by, 31, "Ajustar el sonido con la imagen", function() ajuste = not ajuste end, op); d = d - 56 end
  if datos.partido then boton("deportes", d, by, 31, "Datos del partido", function() tvsp("panel") end, op); d = d - 56 end
  if datos.sig then boton("siguiente", d, by, 31, "Siguiente capítulo", function() tvsp("siguiente") end, op); d = d - 56 end
  if datos.directo and (datos.canales or 0) > 1 and ANCHO > 1000 then
    boton("flecha_abajo", d, by, 26, "Canal anterior", function() tvsp("canal", "-1") end, op); d = d - 48
    boton("flecha_arriba", d, by, 26, "Canal siguiente", function() tvsp("canal", "1") end, op)
  end
end

--- En pequeño: al pasar el ratón, parar, volver a su tamaño y cerrar. De lo demás se arrastra la ventana.
local function pintarMini(op)
  caja(0, 0, ANCHO, ALTO, NEGRO, .55 * op)
  boton("ampliar", 92, 92, 84, nil, function() tvsp("ampliar") end, op)
  boton("cerrar", ANCHO - 92, 92, 84, nil, function() tvsp("cerrar") end, op)
  boton(prop.pausa and "play" or "pausa", ANCHO / 2, ALTO / 2, 150, nil, function() mp.commandv("cycle", "pause") end, op)
  texto(46, ALTO - 50, datos.titulo or "", 58, { an = 1, grande = true, op = op, ancho = ANCHO - 92 })
  if not datos.directo and prop.dur > 0 then
    caja(0, ALTO - 14, ANCHO, 14, BLANCO, .3 * op); caja(0, ALTO - 14, ANCHO * math.min(1, prop.pos / prop.dur), 14, ROJO, op)
  end
end

--- El sonido va antes o después que la imagen: un cuadro encima de los botones para ir moviéndolo hasta que cuadre.
local function pintarAjuste(op)
  local w, h = 470, 136
  local x, y = ANCHO - MARGEN - w, ALTO - 144 - h
  caja(x, y, w, h, "17120F", .95 * op, 10)
  texto(x + w / 2, y + 26, "Muévelo hasta que la voz cuadre con los labios", 20, { an = 5, op = .75 * op })
  local s = desfase
  texto(x + w / 2, y + 62, s == 0 and "Sin ajustar" or string.format("%s%.2f s", s > 0 and "+" or "−", math.abs(s)):gsub("%.", ","), 34, { an = 5, grande = true, op = op })
  local function b(x0, ancho, t, v)
    local en = raton.dentro and raton.x >= x0 and raton.x <= x0 + ancho and raton.y >= y + 88 and raton.y <= y + 124
    caja(x0, y + 88, ancho, 36, BLANCO, (en and .3 or .16) * op, 7); texto(x0 + ancho / 2, y + 106, t, 19, { an = 5, op = op })
    zonas[#zonas + 1] = { x0, y + 88, x0 + ancho, y + 124, function() tvsp("desfase", v) end }
  end
  b(x + 14, 172, "◀ Sonido antes", "-0.05"); b(x + 194, 82, "A cero", "0"); b(x + 284, 172, "Sonido después ▶", "0.05")
end

--- «Siguiente capítulo»: sale en los últimos 25 segundos (en vídeos de más de 8 minutos). La línea se llena hasta que empieza solo.
local ANTES, quitada, sale = 25, false, 0
local function toca()
  local falta = prop.dur - prop.pos
  local si = datos.sig and not datos.directo and prop.dur > 480 and falta <= ANTES and falta >= 0
  if not si then quitada = false end                                -- (si se vuelve atrás, podrá salir otra vez)
  return si and not quitada and not prop.quieto and not mini
end
local function tarjeta(op)
  local w, h = 420, 92
  local x, y = ANCHO - MARGEN - w + (1 - op) * 40, ALTO - 144 - h   -- por encima de los controles, para que no baile al mover el ratón
  local en = raton.x >= x and raton.x <= x + w and raton.y >= y and raton.y <= y + h and raton.dentro
  local cruz = en and raton.x > x + w - 56
  caja(x, y, w, h, "17120F", .95 * op, 10)
  if en and not cruz then caja(x, y, w, h, BLANCO, .08 * op, 10) end
  caja(x + 20, y + 21, 48, 48, BLANCO, op, 24); icono("play", x + 46, y + 45, 22, NEGRO, op)
  texto(x + 86, y + 35, "Siguiente capítulo", 18, { an = 4, op = .7 * op })
  texto(x + 86, y + 60, datos.sig, 28, { an = 4, grande = true, op = op, ancho = w - 86 - 62 })
  texto(x + w - 32, y + 44, "×", 34, { an = 5, op = (cruz and 1 or .7) * op })
  if datos.sigSolo then
    caja(x + 10, y + h - 4, w - 20, 4, BLANCO, .2 * op, 2)
    caja(x + 10, y + h - 4, math.max(4, (w - 20) * math.min(1, 1 - (prop.dur - prop.pos) / ANTES)), 4, ROJO, op, 2)
  end
  zonas[#zonas + 1] = { x, y, x + w, y + h, function() tvsp("siguiente") end, fija = true }
  zonas[#zonas + 1] = { x + w - 56, y, x + w, y + h, function() quitada = true end, fija = true }
end

--- El faldón del canal: lo mismo que en la tele (android: Rotulo.java).
local function pintarFaldon(op)
  local ahora, y = os.time(), ALTO - 62
  sombra(false, 330, .93 * op)
  local prog, luego, ini, fin = datos.programa, datos.luego, datos.ini, datos.fin
  if datos.luegoIni and ahora >= datos.luegoIni then prog, luego, ini, fin = luego, nil, nil, nil end
  if luego and luego ~= "" then texto(56, y, "Después: " .. luego, 21, { an = 1, op = .62 * op }); y = y - 34 end
  if ini and fin and fin > ini and ahora < fin then
    caja(56, y - 13, 460, 5, BLANCO, .3 * op, 2.5); caja(56, y - 13, math.max(5, 460 * math.min(1, (ahora - ini) / (fin - ini))), 5, ROJO, op, 2.5)
    texto(534, y, reloj(ini) .. " – " .. reloj(fin), 20, { an = 1, op = .85 * op }); y = y - 36
  end
  if prog and prog ~= "" then texto(56, y, prog, 28, { an = 1, op = op }); y = y - 36 end
  local num = datos.numero and tostring(datos.numero) .. "  " or ""
  ev[#ev + 1] = string.format("{\\an1\\pos(54,%d)\\q2\\bord0\\shad0\\fn%s\\fs76\\1c&HFFFFFF&\\1a&H%s&}%s{\\1a&H%s&}%s", y, GRANDE, a(.6 * op), num, a(op), limpio(datos.titulo))
end

local function pintar()
  local t = mp.get_time()
  local w, h = mp.get_osd_size()
  if not w or w < 2 then return end
  TODO = ALTO * w / h
  ANCHO = TODO - hojaAncho(w, h)                                    -- los controles, en el sitio que queda
  ev, zonas = {}, {}
  local ver = (t < visto or prop.pausa or arrastra) and not prop.quieto
  local meta = ver and 1 or 0
  alfa = alfa + (meta - alfa) * .45; if math.abs(meta - alfa) < .04 then alfa = meta end
  if alfa == 0 or datos.directo or mini then ajuste = false end
  if mini then if alfa > 0 then pintarMini(alfa) end
  elseif alfa > 0 then controles(alfa); if ajuste then pintarAjuste(alfa) end
  elseif t < faldon and datos.titulo then pintarFaldon(math.min(1, (faldon - t) * 3)) end
  local siguiente = toca()
  sale = siguiente and math.min(1, sale + .2) or 0
  if siguiente then tarjeta(sale) end
  if prop.pausa and alfa > .5 and not arrastra and not mini then
    caja(ANCHO / 2 - 46, ALTO / 2 - 46, 92, 92, BLANCO, .95, 46); icono("play", ANCHO / 2 + 3, ALTO / 2, 42, NEGRO, 1)
    zonas[#zonas + 1] = { ANCHO / 2 - 46, ALTO / 2 - 46, ANCHO / 2 + 46, ALTO / 2 + 46, function() mp.commandv("set", "pause", "no") end }
  end
  if aviso and t < aviso.hasta then
    local lineas, ancho = {}, 0
    for l in (aviso.texto .. "\n"):gmatch("(.-)\n") do if l ~= "" then lineas[#lineas + 1] = l; ancho = math.max(ancho, utf8 and utf8.len(l) or #l) end end
    local k = mini and 2.2 or 1                                     -- (en pequeño, la letra más grande: la ventana mide la tercera parte)
    ancho = math.min(ANCHO - 80, ancho * 11.6 * k + 44)
    local y0 = mini and ALTO - 60 - #lineas * 27 * k or alfa > .5 and 118 or 34
    caja(ANCHO / 2 - ancho / 2, y0, ancho, 24 + #lineas * 27 * k, NEGRO, .84, 8)
    for i, l in ipairs(lineas) do texto(ANCHO / 2, y0 + 12 + (i - .5) * 27 * k, l, 22 * k, { an = 5 }) end
  end
  capa.res_x, capa.res_y, capa.data = TODO, ALTO, table.concat(ev, "\n")
  if capa.data == antes and medida == TODO then return end
  antes, medida = capa.data, TODO
  if capa.data == "" then capa:remove() else capa:update() end
end

-- Se repinta deprisa solo mientras algo se mueve; con los controles a la vista, dos veces por segundo; sin nada, nunca
local pulso
local function latir()
  pintar()
  local t = mp.get_time()
  local mueve = arrastra or (alfa > 0 and alfa < 1) or (t < faldon and faldon - t < .4) or (t < visto) ~= (alfa == 1) or (sale > 0 and sale < 1)
  local hay = alfa > 0 or t < faldon or (aviso and t < aviso.hasta) or prop.pausa or sale > 0
  pulso:kill()
  if mueve then pulso.timeout = .033; pulso:resume() elseif hay then pulso.timeout = .25; pulso:resume() elseif capa.data ~= "" then pulso.timeout = .1; pulso:resume() end
end
pulso = mp.add_timeout(.1, latir)
local function ya() pulso:kill(); pulso.timeout = .001; pulso:resume() end

-- ---------------------------------------------------------------- el ratón
local function mirarRaton()
  local w, h = mp.get_osd_size()
  local x, y = mp.get_mouse_pos()
  if not w or w < 2 or not x then return end
  raton.x, raton.y = x * ALTO / h, y * ALTO / h
end
--- Dónde cuentan los clics: en los controles, si se ven; en lo demás, se queda como estaba (doble clic: pantalla completa).
local function enZona()
  for i = #zonas, 1, -1 do local z = zonas[i]; if (alfa >= .3 or z.fija) and raton.x >= z[1] and raton.x <= z[3] and raton.y >= z[2] and raton.y <= z[4] then return z end end
end
local function arrastrar()
  if arrastra == "volumen" then
    mp.set_property_number("volume", math.max(0, math.min(100, (raton.x - arrastra_x) / arrastra_w * 100))); mp.set_property_bool("mute", false)
  end
end
mp.add_forced_key_binding("mouse_move", "telon-mover", function()
  local ax, ay = raton.x, raton.y
  mirarRaton(); raton.dentro = true
  if ax < 0 or math.abs(ax - raton.x) + math.abs(ay - raton.y) > 1.5 then visto = mp.get_time() + OCULTAR; if arrastra then arrastrar() end; ya() end
end)
mp.add_forced_key_binding("mouse_leave", "telon-salir", function() raton.dentro = false; visto = math.min(visto, mp.get_time() + .3); ya() end)
local ultimo = 0
mp.add_forced_key_binding("mbtn_left", "telon-clic", function(e)
  if e.event == "down" or e.event == "press" then
    mirarRaton()
    if hoja and raton.x >= ANCHO then return tvsp("clic", string.format("%.4f,%.4f", (raton.x - ANCHO) / (TODO - ANCHO), raton.y / ALTO)) end
    local z = enZona()
    if z and z[6] then arrastra = z[6]; arrastra_x, arrastra_w = z[7], z[8]; arrastrar(); return ya() end
    if z and z[5] then z[5](); visto = mp.get_time() + (ajuste and 8 or OCULTAR); return ya() end
    if mini then                                                     -- de aquí se arrastra la ventana (desde mpv 0.38 hay que pedírselo); con dos clics, a su tamaño
      local t = mp.get_time()
      if t - ultimo < .35 then ultimo = 0; return tvsp("ampliar") end
      ultimo = t; return mp.command_native_async({ "begin-vo-dragging" }, function() end)
    end
    local t = mp.get_time()                                          -- fuera de los botones: un clic enseña los controles; dos, pantalla completa
    if t - ultimo < .35 then mp.commandv("cycle", "fullscreen"); ultimo = 0 else ultimo = t; visto = t + OCULTAR; ya() end
  elseif e.event == "up" and arrastra then
    if arrastra == "linea" then
      local ini, fin = tramo()
      local t = ini + (fin - ini) * math.max(0, math.min(1, (raton.x - MARGEN) / (ANCHO - 2 * MARGEN)))
      if datos.directo and fin - t < 5 then volverAlDirecto() else mp.commandv("seek", t, "absolute") end
      prop.pos = t
    end
    arrastra = nil; visto = mp.get_time() + OCULTAR; ya()
  end
end, { complex = true })
mp.add_forced_key_binding("mbtn_left_dbl", "telon-doble", function() end)      -- (ya lo cuenta el de arriba)

-- ---------------------------------------------------------------- lo que cambia
local function observar(nombre, clave, tipo) mp.observe_property(nombre, tipo, function(_, v) if v == nil then v = tipo == "bool" and false or 0 end; if prop[clave] ~= v then prop[clave] = v; if clave == "pausa" or clave == "vol" or clave == "mudo" or clave == "completa" then if clave ~= "completa" then visto = math.max(visto, mp.get_time() + 1.2) end; ya() end end end) end
observar("time-pos", "pos", "number"); observar("duration", "dur", "number"); observar("pause", "pausa", "bool"); observar("volume", "vol", "number"); observar("mute", "mudo", "bool"); observar("fullscreen", "completa", "bool")
mp.observe_property("time-pos", "number", function() if sale == 0 and datos.sig and toca() then ya() end end)      -- (toca la tarjeta: despertar al dibujo)
mp.observe_property("demuxer-cache-state", "native", function(_, v)
  local r = v and v["seekable-ranges"]
  r = r and r[#r]
  prop.desde, prop.hasta = r and r.start or prop.pos, r and r["end"] or prop.pos
end)
mp.observe_property("osd-dimensions", "native", function() antes = nil; ya() end)
--- Al cambiar de audio o de subtítulos: cuál ha quedado
for tipo, nombre in pairs({ aid = "Audio", sid = "Subtítulos" }) do
  local listo = false
  mp.observe_property(tipo, "string", function(_, v)
    if not listo or not datos.titulo or mp.get_time() < (datos.abierto or 0) + 4 then listo = true; return end
    local t = "desactivados"
    for _, p in ipairs(mp.get_property_native("track-list") or {}) do if p.selected and p.type == (tipo == "aid" and "audio" or "sub") then t = p.title or p.lang or ("pista " .. p.id) end end
    if v == "no" and tipo == "aid" then t = "ninguno" end
    aviso = { texto = nombre .. ": " .. t, hasta = mp.get_time() + 2 }; ya()
  end)
end

mp.register_script_message("datos", function(j)
  local eran = datos
  datos = utils.parse_json(j) or {}; desfase = datos.desfase or 0
  datos.abierto = eran.titulo == datos.titulo and eran.abierto or mp.get_time(); prop.pos, prop.dur = mp.get_property_number("time-pos", 0), mp.get_property_number("duration", 0)
  ya()
end)
mp.register_script_message("partido", function(si) datos.partido = si == "si"; ya() end)
mp.register_script_message("hoja", function(si)
  hoja = si == "si"
  for tecla, a in pairs({ LEFT = "izq", RIGHT = "der" }) do
    if hoja then mp.add_forced_key_binding(tecla, "telon-hoja-" .. a, function() tvsp("pestana", a) end) else mp.remove_key_binding("telon-hoja-" .. a) end
  end
  visto = 0; ya()
end)
mp.register_script_message("mini", function(si) mini = si == "si"; visto = mini and 0 or mp.get_time() + OCULTAR; raton.dentro = false; faldon = 0; antes = nil; ya() end)
mp.register_script_message("desfase", function(s) desfase = tonumber(s) or 0; ya() end)
mp.register_script_message("canal", function() faldon = mp.get_time() + 4.5; ya() end)
mp.register_script_message("controles", function() visto = mp.get_time() + 3; ya() end)
mp.register_script_message("quieto", function(si) prop.quieto = si == "si"; ya() end)
mp.register_script_message("aviso", function(t, ms) aviso = t ~= "" and { texto = t, hasta = mp.get_time() + (tonumber(ms) or 3000) / 1000 } or nil; ya() end)
mp.register_script_message("hola", function() mp.commandv("script-message", "tvsp", "listo") end)      -- la app pregunta si está
