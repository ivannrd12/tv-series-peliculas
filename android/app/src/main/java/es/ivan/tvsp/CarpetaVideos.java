package es.ivan.tvsp;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * «Tus vídeos» (móvil): los vídeos de una carpeta que elige la persona y de sus subcarpetas.
 * Se usa el selector de Android: la app solo puede leer esa carpeta, nada más del móvil.
 */
final class CarpetaVideos {
    private CarpetaVideos() { }
    private static final int MAX = 3000, HONDO = 5;

    /** Recordar el permiso (si no, se pierde al apagar) y decir cuál es: {id, nombre}. */
    static JSONObject recordar(Context c, Uri arbol) throws Exception {
        c.getContentResolver().takePersistableUriPermission(arbol, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        String id = DocumentsContract.getTreeDocumentId(arbol), nombre = id.substring(Math.max(id.lastIndexOf('/'), id.lastIndexOf(':')) + 1);
        return new JSONObject().put("id", arbol.toString()).put("nombre", nombre.isEmpty() ? "Mis vídeos" : nombre);
    }

    /** [{n: nombre, r: subcarpeta, u: dirección}], o null si ya no se puede leer la carpeta. */
    static JSONArray videos(Context c, String arbol) {
        try {
            Uri u = Uri.parse(arbol);
            JSONArray l = new JSONArray();
            recorrer(c.getContentResolver(), u, DocumentsContract.getTreeDocumentId(u), "", 0, l);
            return l;
        } catch (Exception e) { return null; }
    }

    private static void recorrer(ContentResolver cr, Uri arbol, String id, String ruta, int nivel, JSONArray l) throws Exception {
        Uri hijos = DocumentsContract.buildChildDocumentsUriUsingTree(arbol, id);
        try (Cursor q = cr.query(hijos, new String[]{Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE}, null, null, null)) {
            if (q == null) throw new Exception("sin permiso");
            while (q.moveToNext() && l.length() < MAX) {
                String hijo = q.getString(0), nombre = q.getString(1), tipo = q.getString(2);
                if (nombre == null || nombre.startsWith(".")) continue;
                if (Document.MIME_TYPE_DIR.equals(tipo)) { if (nivel < HONDO) recorrer(cr, arbol, hijo, ruta.isEmpty() ? nombre : ruta + "/" + nombre, nivel + 1, l); }
                else if (tipo != null && tipo.startsWith("video/") || nombre.toLowerCase(java.util.Locale.ROOT).matches(".*\\.(mkv|mp4|m4v|avi|webm|mov|ts|mpg|mpeg|wmv)"))
                    l.put(new JSONObject().put("n", nombre).put("r", ruta).put("u", DocumentsContract.buildDocumentUriUsingTree(arbol, hijo).toString()));
            }
        }
    }
}
