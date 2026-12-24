package es.ivan.tvsp;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Al encender la caja, arrancar el receptor para que los móviles puedan mandar cosas a la tele. */
public class AlEncender extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        if (MainActivity.esTele(c)) {
            ReceptorService.arrancar(c);
            // Se acaba de actualizar desde la app: volver a abrirla (si tiene permiso para abrirse sola)
            if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction()) && android.provider.Settings.canDrawOverlays(c))
                try { c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignorado) { }
        }
        else {                                       // móvil: las alarmas se pierden al apagar
            Avisos.reprogramar(c);
            Grabaciones.reprogramar(c);
            VigilaCuenta.reprogramar(c);
            Goles.reprogramar(c);
        }
    }
}
