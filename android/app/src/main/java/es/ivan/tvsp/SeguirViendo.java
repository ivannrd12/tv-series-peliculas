package es.ivan.tvsp;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;

import androidx.tvprovider.media.tv.TvContractCompat;
import androidx.tvprovider.media.tv.WatchNextProgram;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * "Seguir viendo" en la pantalla de inicio de Google TV (fila "Continuar viendo").
 *
 * Android TV tiene una lista común (Watch Next) donde cada app pone lo que tienes
 * a medias. Cada vez que cambia nuestro "Seguir viendo" se borra lo nuestro de esa
 * lista y se vuelve a poner entero. Al pulsar una tarjeta en el inicio de la tele,
 * se abre la app con "clave" e "inicio" y empieza a reproducir donde ibas.
 */
public class SeguirViendo {

    private static final int MAXIMO = 12;

    /** items: [{clave, titulo, episodio, imagen, pos (s), dur (s), ts (s)}] */
    public static void publicar(Context ctx, JSONArray items) {
        ContentResolver cr = ctx.getContentResolver();
        try {
            // 1) Quitar lo que pusimos la otra vez (cada app solo ve sus propias filas)
            try (Cursor c = cr.query(TvContractCompat.WatchNextPrograms.CONTENT_URI,
                    new String[]{TvContractCompat.WatchNextPrograms._ID}, null, null, null)) {
                while (c != null && c.moveToNext())
                    cr.delete(TvContractCompat.buildWatchNextProgramUri(c.getLong(0)), null, null);
            }
            // 2) Poner lo de ahora
            for (int i = 0; i < Math.min(items.length(), MAXIMO); i++) {
                JSONObject it = items.getJSONObject(i);
                String episodio = it.optString("episodio");
                Intent abrir = new Intent(ctx, MainActivity.class)
                        .putExtra("clave", it.getString("clave"))
                        .putExtra("inicio", it.optDouble("pos", 0));
                WatchNextProgram.Builder p = new WatchNextProgram.Builder()
                        .setWatchNextType(TvContractCompat.WatchNextPrograms.WATCH_NEXT_TYPE_CONTINUE)
                        .setType(episodio.isEmpty() ? TvContractCompat.PreviewPrograms.TYPE_MOVIE
                                : TvContractCompat.PreviewPrograms.TYPE_TV_EPISODE)
                        .setTitle(it.getString("titulo"))
                        .setLastEngagementTimeUtcMillis((long) (it.optDouble("ts", 0) * 1000))
                        .setLastPlaybackPositionMillis((int) (it.optDouble("pos", 0) * 1000))
                        .setDurationMillis((int) (it.optDouble("dur", 0) * 1000))
                        .setInternalProviderId(it.getString("clave"))
                        .setIntent(abrir);
                if (!episodio.isEmpty()) p.setEpisodeTitle(episodio);
                String img = it.optString("imagen");
                if (!img.isEmpty()) {
                    p.setPosterArtUri(Uri.parse(img))
                     .setPosterArtAspectRatio(TvContractCompat.PreviewPrograms.ASPECT_RATIO_2_3);
                }
                cr.insert(TvContractCompat.WatchNextPrograms.CONTENT_URI, p.build().toContentValues());
            }
        } catch (Exception ignorado) {
            // Algunas teles no tienen esta lista: no pasa nada, la app sigue igual
        }
    }
}
