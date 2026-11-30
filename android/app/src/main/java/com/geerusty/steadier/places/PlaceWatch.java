package com.geerusty.steadier.places;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.SystemClock;
import com.geerusty.steadier.R;
import com.google.android.gms.location.Geofence;
import com.google.android.gms.location.GeofencingClient;
import com.google.android.gms.location.GeofencingRequest;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.tasks.Tasks;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.TimeZone;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Watches saved places with Steadier closed (Android geofencing). Places come
 * from Steadier with the widget's read-only key; the phone tells nobody where
 * it is. Same rules as in the app: once per visit, not again within 30
 * minutes, nothing in quiet hours, only tasks linked to the place.
 */
public final class PlaceWatch {
    private PlaceWatch() {}

    static final String CHANNEL = "places";
    static final long COOLDOWN_MS = 30 * 60_000L;
    static final long REFRESH_MS = AlarmManager.INTERVAL_HOUR;
    static final String ACTION_GEOFENCE = "com.geerusty.steadier.places.GEOFENCE";
    static final String ACTION_REFRESH = "com.geerusty.steadier.places.REFRESH";

    /** 1 = updated, 0 = no change possible (offline etc.), -1 = key refused. */
    static int fetch(Context context) {
        String key = widgetKey(context);
        if (key == null) return -1;
        HttpURLConnection connection = null;
        try {
            URL url = new URL(context.getString(R.string.launchUrl) + "api/widget/places");
            connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(8000);
            connection.setRequestProperty("Authorization", "Bearer " + key);
            connection.setRequestProperty("Accept", "application/json");
            int status = connection.getResponseCode();
            if (status == 401) return -1;
            if (status != 200) return 0;
            InputStream in = connection.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int n;
            while ((n = in.read(buffer)) > 0) {
                out.write(buffer, 0, n);
                if (out.size() > 512 * 1024) return 0;
            }
            String body = out.toString("UTF-8");
            JSONObject parsed = new JSONObject(body);
            if (parsed.optInt("version") != 1) return 0;
            new PlaceStore(context).saveSnapshot(body);
            return 1;
        } catch (Exception e) {
            return 0;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    /** The widget's read-only key, kept by the widget's own storage. */
    static String widgetKey(Context context) {
        return context.getApplicationContext()
            .getSharedPreferences("steadier_widget", Context.MODE_PRIVATE).getString("key", null);
    }

    static boolean hasLocation(Context context) {
        if (Build.VERSION.SDK_INT < 23) return true;
        boolean fine = context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean background = Build.VERSION.SDK_INT < 29
            || context.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
        return fine && background;
    }

    private static PendingIntent geofenceIntent(Context context) {
        Intent intent = new Intent(context, PlaceReceiver.class).setAction(ACTION_GEOFENCE);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
        return PendingIntent.getBroadcast(context, 10, intent, flags);
    }

    private static PendingIntent refreshIntent(Context context) {
        Intent intent = new Intent(context, PlaceReceiver.class).setAction(ACTION_REFRESH);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getBroadcast(context, 11, intent, flags);
    }

    /**
     * Registers a geofence for each saved place (blocking; off the main
     * thread). force = register even when the places look unchanged, as after
     * a restart, an update or location being switched off and on.
     */
    static boolean register(Context context, boolean force) {
        PlaceStore store = new PlaceStore(context);
        if (!store.on() || !hasLocation(context)) return false;
        String snapshot = store.snapshot();
        if (snapshot == null) return false;
        try {
            JSONArray places = new JSONObject(snapshot).getJSONArray("places");
            List<Geofence> fences = new ArrayList<>();
            StringBuilder print = new StringBuilder();
            for (int i = 0; i < places.length() && i < 100; i++) {
                JSONObject p = places.getJSONObject(i);
                String id = p.getString("id");
                double lat = p.getDouble("lat"), lng = p.getDouble("lng");
                float radius = (float) Math.max(100, p.getDouble("radius"));
                print.append(id).append('@').append(lat).append(',').append(lng).append('/').append(radius).append(';');
                fences.add(new Geofence.Builder()
                    .setRequestId(id)
                    .setCircularRegion(lat, lng, radius)
                    .setExpirationDuration(Geofence.NEVER_EXPIRE)
                    .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER | Geofence.GEOFENCE_TRANSITION_EXIT)
                    .setNotificationResponsiveness(60_000)
                    .build());
            }
            String fingerprint = print.toString();
            if (!force && fingerprint.equals(store.registered())) return true;
            GeofencingClient client = LocationServices.getGeofencingClient(context);
            PendingIntent intent = geofenceIntent(context);
            Tasks.await(client.removeGeofences(intent), 15, TimeUnit.SECONDS);
            if (!fences.isEmpty()) {
                GeofencingRequest request = new GeofencingRequest.Builder()
                    .setInitialTrigger(0) // no ring just for switching on inside a place
                    .addGeofences(fences)
                    .build();
                Tasks.await(client.addGeofences(request, intent), 15, TimeUnit.SECONDS);
            }
            store.saveRegistered(fingerprint);
            return true;
        } catch (SecurityException e) {
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    static void stop(Context context) {
        new PlaceStore(context).setOn(false);
        try {
            LocationServices.getGeofencingClient(context).removeGeofences(geofenceIntent(context));
        } catch (Exception ignored) {
            // Nothing registered.
        }
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms != null) alarms.cancel(refreshIntent(context));
    }

    /** About once an hour: pick up new places and tasks, and re-register. */
    static void scheduleRefresh(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        alarms.setInexactRepeating(AlarmManager.ELAPSED_REALTIME,
            SystemClock.elapsedRealtime() + REFRESH_MS, REFRESH_MS, refreshIntent(context));
    }

    /** Whether an Adelaide clock time falls in quiet hours (overnight wraps). */
    static boolean inQuietHours(JSONObject quiet, long nowMs) {
        if (quiet == null || !quiet.optBoolean("on", false)) return false;
        int from = minutes(quiet.optString("from", "")), to = minutes(quiet.optString("to", ""));
        if (from < 0 || to < 0 || from == to) return false;
        Calendar c = Calendar.getInstance(TimeZone.getTimeZone("Australia/Adelaide"));
        c.setTimeInMillis(nowMs);
        int m = c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE);
        return from < to ? m >= from && m < to : m >= from || m < to;
    }

    private static int minutes(String hhmm) {
        if (!hhmm.matches("\\d{2}:\\d{2}")) return -1;
        return Integer.parseInt(hhmm.substring(0, 2)) * 60 + Integer.parseInt(hhmm.substring(3));
    }

    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Place reminders", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("When you arrive at or leave a saved place that has tasks.");
        nm.createNotificationChannel(channel);
    }

    /** Arrived at or left a place: show its open tasks, once per visit. */
    static void ring(Context context, String placeId, boolean leaving, long nowMs) {
        PlaceStore store = new PlaceStore(context);
        String snapshot = store.snapshot();
        if (snapshot == null) return;
        try {
            JSONObject snap = new JSONObject(snapshot);
            JSONArray places = snap.getJSONArray("places");
            JSONObject place = null;
            for (int i = 0; i < places.length(); i++)
                if (places.getJSONObject(i).getString("id").equals(placeId)) place = places.getJSONObject(i);
            if (place == null) return;
            JSONObject kind = place.getJSONObject(leaving ? "leave" : "arrive");
            int count = kind.optInt("count", 0);
            if (count <= 0) return;
            long last = store.lastRang(placeId, leaving);
            if (last > 0 && nowMs - last < COOLDOWN_MS) return;
            store.markRang(placeId, leaving, nowMs);
            if (inQuietHours(snap.optJSONObject("quietHours"), nowMs)) return;

            String name = place.optString("name", "a saved place");
            JSONArray titles = kind.getJSONArray("titles");
            StringBuilder body = new StringBuilder();
            for (int i = 0; i < titles.length() && i < 3; i++) {
                if (i > 0) body.append(" · ");
                body.append(titles.getString(i));
            }
            if (count > 3) body.append(" · +").append(count - 3);
            StringBuilder all = new StringBuilder();
            for (int i = 0; i < titles.length(); i++) all.append(i == 0 ? "" : "\n").append("• ").append(titles.getString(i));
            if (count > titles.length()) all.append("\n+").append(count - titles.length()).append(" more");

            ensureChannel(context);
            Notification.Builder n = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(context, CHANNEL)
                : new Notification.Builder(context).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
            n.setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(leaving ? "Leaving " + name : "You're at " + name)
                .setContentText(body.toString())
                .setStyle(new Notification.BigTextStyle().bigText(all.toString()))
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setContentIntent(openIntent(context, kind.optString("firstTaskId", null)));
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(("place:" + placeId + (leaving ? ":leave" : ":arrive")).hashCode(), n.build());
        } catch (Exception ignored) {
            // A damaged list never crashes the phone; the next refresh replaces it.
        }
    }

    private static PendingIntent openIntent(Context context, String taskId) {
        String path = taskId != null && taskId.matches("[A-Za-z0-9:_-]{1,128}")
            ? "?open=task&id=" + android.net.Uri.encode(taskId) : "";
        Intent open = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(context.getString(R.string.launchUrl) + path))
            .setPackage(context.getPackageName())
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getActivity(context, (taskId == null ? "" : taskId).hashCode(), open, flags);
    }
}
