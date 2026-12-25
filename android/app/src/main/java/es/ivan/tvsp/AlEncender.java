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
        }
        else {                                       // móvil: las alarmas se pierden al apagar
            Avisos.reprogramar(c);
            Grabaciones.reprogramar(c);
            VigilaCuenta.reprogramar(c);
            Goles.reprogramar(c);
        }
        // Se acaba de actualizar desde la app: volver a abrirla, si Android lo deja
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction())) Actualizador.terminada(c, MainActivity.esTele(c));
    }
}
