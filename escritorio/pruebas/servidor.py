"""Servidor de vídeo para las pruebas: como http.server, pero deja pedir desde un punto (Range), como los de verdad.
Uso: python servidor.py PUERTO CARPETA"""
import functools
import http.server
import os
import re
import sys


class Servidor(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        archivo = self.translate_path(self.path)
        rango = re.match(r"bytes=(\d+)-", self.headers.get("Range") or "")
        if not rango or not os.path.isfile(archivo):
            return super().do_GET()
        largo, desde = os.path.getsize(archivo), int(rango[1])
        if desde >= largo:
            self.send_error(416)
            return
        self.send_response(206)
        self.send_header("Content-Range", f"bytes {desde}-{largo - 1}/{largo}")
        self.send_header("Content-Length", str(largo - desde))
        self.end_headers()
        with open(archivo, "rb") as f:
            f.seek(desde)
            try:
                self.copyfile(f, self.wfile)
            except OSError:
                pass

    def log_message(self, *a):
        pass


# (sin entrar en la carpeta: en Windows no se podría borrar al acabar)
http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), functools.partial(Servidor, directory=sys.argv[2])).serve_forever()
