package com.geerusty.steadier.places;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import com.google.android.gms.location.Geofence;
import com.google.android.gms.location.GeofencingEvent;
import java.util.List;

/**
 * Geofence crossings, the hourly refresh, and re-registering after a restart
 * or an app update (Android forgets geofences then).
 */
public class PlaceReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        final Context app = context.getApplicationContext();
        final String action = intent == null ? null : intent.getAction();
        if (!new PlaceStore(app).on()) return;
        final PendingResult pending = goAsync();
        new Thread(() -> {
            try {
                if (PlaceWatch.ACTION_GEOFENCE.equals(action)) {
                    GeofencingEvent event = GeofencingEvent.fromIntent(intent);
                    if (event == null || event.hasError()) return;
                    int transition = event.getGeofenceTransition();
                    boolean leaving = transition == Geofence.GEOFENCE_TRANSITION_EXIT;
                    if (!leaving && transition != Geofence.GEOFENCE_TRANSITION_ENTER) return;
                    List<Geofence> fences = event.getTriggeringGeofences();
                    if (fences == null || fences.isEmpty()) return;
                    // Freshest task titles when there's signal; the saved list otherwise.
                    PlaceWatch.fetch(app);
                    long now = System.currentTimeMillis();
                    for (Geofence fence : fences) PlaceWatch.ring(app, fence.getRequestId(), leaving, now);
                } else {
                    // Hourly refresh, phone restart, app update, location switched off and on.
                    // Always re-register: Android silently drops geofences in some of these.
                    int got = PlaceWatch.fetch(app);
                    if (got < 0) return; // key refused: keep the last list, the app shows Reconnect
                    PlaceWatch.register(app, true);
                    PlaceWatch.scheduleRefresh(app);
                }
            } finally {
                pending.finish();
            }
        }).start();
    }
}
