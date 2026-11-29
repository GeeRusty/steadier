package com.geerusty.steadier.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.SystemClock;
import org.json.JSONObject;

/**
 * The home screen widget. A relaxed (non-waking) alarm ticks about every five
 * minutes, or at the next change point if sooner: each tick redraws from the
 * last picture, and fetches a new one when it is 15 minutes old. Non-waking
 * alarms wait while the phone sleeps and fire when it wakes, so the battery
 * cost is small and the picture catches up when you look.
 */
public class DayWidgetProvider extends AppWidgetProvider {
    static final String ACTION_TICK = "com.geerusty.steadier.widget.TICK";
    static final String ACTION_FETCH_NOW = "com.geerusty.steadier.widget.FETCH_NOW";
    private static final long FETCH_EVERY_MS = 15 * 60_000L;
    private static final long RETRY_AFTER_MS = 3 * 60_000L;
    private static final long TICK_MS = 5 * 60_000L;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        tick(context, false);
    }

    @Override
    public void onEnabled(Context context) {
        tick(context, true);
    }

    @Override
    public void onDisabled(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms != null) alarms.cancel(tickIntent(context, ACTION_TICK));
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (ACTION_TICK.equals(action) || ACTION_FETCH_NOW.equals(action)) {
            tick(context, ACTION_FETCH_NOW.equals(action));
            return;
        }
        super.onReceive(context, intent);
    }

    /** Redraw now; fetch in the background when due (or forced), then redraw again. */
    private void tick(Context context, boolean force) {
        final Context app = context.getApplicationContext();
        long now = System.currentTimeMillis();
        redraw(app, now);
        schedule(app, now);
        WidgetStore store = new WidgetStore(app);
        boolean due = store.key() != null && !store.needsReconnect()
            && (force || now - store.fetchedAt() >= FETCH_EVERY_MS)
            && (force || now - store.lastTry() >= RETRY_AFTER_MS);
        if (!due) return;
        final PendingResult pending = goAsync();
        new Thread(() -> {
            try {
                WidgetFetcher.fetch(app);
                long after = System.currentTimeMillis();
                redraw(app, after);
                schedule(app, after);
            } finally {
                pending.finish();
            }
        }).start();
    }

    static void redraw(Context context, long now) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, DayWidgetProvider.class));
        if (ids.length == 0) return;
        manager.updateAppWidget(ids, WidgetRenderer.render(context, now));
        manager.notifyAppWidgetViewDataChanged(ids, com.geerusty.steadier.R.id.list);
    }

    /** Next tick: five minutes, or the next change point if sooner. */
    static void schedule(Context context, long now) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        long delay = TICK_MS;
        try {
            String raw = new WidgetStore(context).snapshot();
            if (raw != null) {
                int minute = WidgetRenderer.minuteOfDay(now);
                int next = WidgetRenderer.nextFrameMinute(new JSONObject(raw), minute);
                if (next > minute) delay = Math.min(delay, Math.max(60_000L, (next - minute) * 60_000L - (now % 60_000L)));
            }
        } catch (Exception ignored) {
            delay = TICK_MS;
        }
        alarms.set(AlarmManager.ELAPSED_REALTIME, SystemClock.elapsedRealtime() + delay, tickIntent(context, ACTION_TICK));
    }

    static PendingIntent tickIntent(Context context, String action) {
        Intent intent = new Intent(context, DayWidgetProvider.class).setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getBroadcast(context, action.hashCode(), intent, flags);
    }

    /** Ask for a fetch soon (after the app is opened or the widget connected). */
    static void fetchSoon(Context context, long delayMs) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        alarms.set(AlarmManager.ELAPSED_REALTIME, SystemClock.elapsedRealtime() + delayMs, tickIntent(context, ACTION_FETCH_NOW));
    }
}
