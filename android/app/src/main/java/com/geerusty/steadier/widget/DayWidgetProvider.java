package com.geerusty.steadier.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import org.json.JSONObject;

/**
 * The home screen widget. A relaxed (non-waking) alarm ticks about every five
 * minutes, or at the next change point if sooner: each tick redraws from the
 * last picture, and fetches a new one when it is 15 minutes old. Non-waking
 * alarms wait while the phone sleeps and fire when it wakes, so the battery
 * cost is small and the picture catches up when you look.
 *
 * The up and down arrows roll the barrel one step and redraw (no fetch). Four
 * seconds after the last tap it rolls back to now.
 */
public class DayWidgetProvider extends AppWidgetProvider {
    static final String ACTION_TICK = "com.geerusty.steadier.widget.TICK";
    static final String ACTION_FETCH_NOW = "com.geerusty.steadier.widget.FETCH_NOW";
    static final String ACTION_UP = "com.geerusty.steadier.widget.UP";
    static final String ACTION_DOWN = "com.geerusty.steadier.widget.DOWN";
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
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        redraw(context.getApplicationContext(), System.currentTimeMillis());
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
        if (ACTION_UP.equals(action) || ACTION_DOWN.equals(action)) {
            roll(context, ACTION_UP.equals(action) ? -1 : 1);
            return;
        }
        super.onReceive(context, intent);
    }

    /** One step up (earlier) or down (later), then back to now after four quiet seconds. */
    private void roll(Context context, int step) {
        final Context app = context.getApplicationContext();
        final WidgetStore store = new WidgetStore(app);
        long now = System.currentTimeMillis();
        int[] bounds = WidgetRenderer.barrelBounds(app, now);
        int offset = Math.max(bounds[0], Math.min(bounds[1], store.barrelOffset(now) + step));
        store.saveBarrel(offset, now);
        redraw(app, now);
        final long movedAt = now;
        final PendingResult pending = goAsync();
        new Thread(() -> {
            try {
                Thread.sleep(WidgetStore.SNAP_BACK_MS);
                if (store.barrelMovedAt() == movedAt) {
                    store.saveBarrel(0, 0L);
                    redraw(app, System.currentTimeMillis());
                }
            } catch (InterruptedException ignored) {
                // The next tick snaps back anyway.
            } finally {
                pending.finish();
            }
        }).start();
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
        for (int id : ids) {
            Bundle options = manager.getAppWidgetOptions(id);
            int width = options == null ? 0 : options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
            manager.updateAppWidget(id, WidgetRenderer.render(context, now, width > 0 ? width : 320));
        }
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

    /** For the arrows. */
    static PendingIntent actionIntent(Context context, String action) {
        return tickIntent(context, action);
    }

    /** Ask for a fetch soon (after the app is opened, the widget connected, or a voice save). */
    static void fetchSoon(Context context, long delayMs) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        alarms.set(AlarmManager.ELAPSED_REALTIME, SystemClock.elapsedRealtime() + delayMs, tickIntent(context, ACTION_FETCH_NOW));
    }
}
