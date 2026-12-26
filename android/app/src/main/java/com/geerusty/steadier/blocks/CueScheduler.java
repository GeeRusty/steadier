package com.geerusty.steadier.blocks;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.SystemClock;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Turns the cue list into exact alarms on the phone, 48 hours ahead, so cues
 * fire with no signal and with the server down. Run after: sync, a block
 * change, a slide, boot, a clock or time zone change, an app update, and the
 * alarm permission being granted. Also changes this phone's copy straight
 * away for taps made here (Slide the rest, 10 more, Stop now), before they sync.
 */
final class CueScheduler {
    private CueScheduler() {}

    static final String ACTION_FIRE = "com.geerusty.steadier.blocks.FIRE";
    static final String ACTION_REFRESH = "com.geerusty.steadier.blocks.REFRESH";
    static final String ACTION_REPEAT = "com.geerusty.steadier.blocks.REPEAT";
    static final String ACTION_WAYBACK = "com.geerusty.steadier.blocks.WAYBACK";
    static final long REFRESH_MS = 15 * 60_000L;

    static int code(String key) { return key.hashCode() & 0x3fffffff | 0x40000000; }

    static PendingIntent fireIntent(Context context, String action, String cueId) {
        Intent intent = new Intent(context, CueReceiver.class).setAction(action).putExtra("cue", cueId);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getBroadcast(context, code(action + "|" + cueId), intent, flags);
    }

    static boolean canExact(AlarmManager alarms) {
        return Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms();
    }

    static void at(Context context, long ms, PendingIntent intent, boolean alarmClock) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        try {
            if (!canExact(alarms)) {
                alarms.set(AlarmManager.RTC_WAKEUP, ms, intent);
            } else if (alarmClock) {
                alarms.setAlarmClock(new AlarmManager.AlarmClockInfo(ms, intent), intent);
            } else if (Build.VERSION.SDK_INT >= 23) {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, ms, intent);
            } else {
                alarms.setExact(AlarmManager.RTC_WAKEUP, ms, intent);
            }
        } catch (SecurityException e) {
            alarms.set(AlarmManager.RTC_WAKEUP, ms, intent);
        }
    }

    static void cancel(Context context, String action, String cueId) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms != null) alarms.cancel(fireIntent(context, action, cueId));
    }

    /** Cancels every cue set before and sets the current ones. Returns the next cue time, or 0. */
    static long reschedule(Context context) {
        try {
            return setAlarms(context);
        } finally {
            DayCard.update(context);
        }
    }

    private static long setAlarms(Context context) {
        BlockStore store = new BlockStore(context);
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return 0;
        JSONArray old = store.scheduled();
        for (int i = 0; i < old.length(); i++) alarms.cancel(fireIntent(context, ACTION_FIRE, old.optString(i)));
        scheduleRefresh(context);

        JSONObject snap = store.snapshot();
        if (!canExact(alarms)) {
            store.saveScheduled(new JSONArray());
            store.saveStatus(false, "allow Alarms & reminders for Steadier in the phone's settings", 0);
            CueNotify.cuesOff(context);
            return 0;
        }
        CueNotify.clearCuesOff(context);
        if (!CueNotify.notificationsAllowed(context)) {
            store.saveScheduled(new JSONArray());
            store.saveStatus(false, "allow notifications for Steadier in the phone's settings", 0);
            return 0;
        }
        JSONArray ids = new JSONArray();
        long now = System.currentTimeMillis();
        long next = 0;
        JSONArray cues = snap == null ? null : snap.optJSONArray("cues");
        if (cues != null) {
            for (int i = 0; i < cues.length(); i++) {
                JSONObject c = cues.optJSONObject(i);
                if (c == null) continue;
                String id = c.optString("id");
                long ms = c.optLong("at");
                if (ms < now - 30_000 || ms > now + 48 * 3_600_000L || store.firedAlready(id)) continue;
                boolean tough = "tough".equals(c.optString("strength"));
                at(context, Math.max(ms, now + 1000), fireIntent(context, ACTION_FIRE, id), tough);
                ids.put(id);
                if (next == 0 || ms < next) next = ms;
            }
        }
        store.saveScheduled(ids);
        store.saveStatus(true, null, next);
        return next;
    }

    /** About every 15 minutes: pick up block changes made elsewhere. */
    static void scheduleRefresh(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        Intent intent = new Intent(context, CueReceiver.class).setAction(ACTION_REFRESH);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getBroadcast(context, 31, intent, flags);
        alarms.setInexactRepeating(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + REFRESH_MS, REFRESH_MS, pi);
    }

    // ---- this phone's copy, changed straight away for taps made here ----

    /** Slide the rest: blocks today that haven't started move by `minutes` (null = start from now). Returns the shift. */
    static int slideLocal(Context context, Integer minutes, long nowMs) {
        BlockStore store = new BlockStore(context);
        JSONObject snap = store.snapshot();
        if (snap == null) return 0;
        String today = BlockStore.adelaideDate(nowMs);
        try {
            JSONArray days = snap.optJSONArray("days");
            long firstStart = Long.MAX_VALUE;
            java.util.Set<String> waiting = new java.util.HashSet<>();
            if (days != null)
                for (int i = 0; i < days.length(); i++) {
                    JSONObject d = days.getJSONObject(i);
                    if (today.equals(d.optString("date")) && d.optLong("startAt") > nowMs) {
                        waiting.add(d.optString("blockId"));
                        firstStart = Math.min(firstStart, d.optLong("startAt"));
                    }
                }
            if (waiting.isEmpty()) return 0;
            long shiftMs = minutes == null ? nowMs - firstStart : minutes * 60_000L;
            if (days != null)
                for (int i = 0; i < days.length(); i++) {
                    JSONObject d = days.getJSONObject(i);
                    if (today.equals(d.optString("date")) && waiting.contains(d.optString("blockId"))) {
                        d.put("startAt", d.optLong("startAt") + shiftMs);
                        d.put("endAt", d.optLong("endAt") + shiftMs);
                    }
                }
            JSONArray cues = snap.optJSONArray("cues");
            if (cues != null)
                for (int i = 0; i < cues.length(); i++) {
                    JSONObject c = cues.getJSONObject(i);
                    if (!today.equals(c.optString("date")) || !waiting.contains(c.optString("blockId"))) continue;
                    c.put("at", c.optLong("at") + shiftMs);
                    if (c.has("startAt")) c.put("startAt", c.optLong("startAt") + shiftMs);
                    if (c.has("endAt")) c.put("endAt", c.optLong("endAt") + shiftMs);
                }
            store.saveSnapshot(snap);
            return (int) Math.round(shiftMs / 60_000.0);
        } catch (Exception e) {
            return 0;
        }
    }

    /** 10 more / Keep going: this block's end (and its heads-up and time-left) move out. */
    static void extendLocal(Context context, String blockId, String date, int extraMin) {
        BlockStore store = new BlockStore(context);
        JSONObject snap = store.snapshot();
        if (snap == null) return;
        long shift = extraMin * 60_000L;
        try {
            JSONArray days = snap.optJSONArray("days");
            if (days != null)
                for (int i = 0; i < days.length(); i++) {
                    JSONObject d = days.getJSONObject(i);
                    if (blockId.equals(d.optString("blockId")) && date.equals(d.optString("date"))) d.put("endAt", d.optLong("endAt") + shift);
                }
            JSONArray cues = snap.optJSONArray("cues");
            if (cues != null)
                for (int i = 0; i < cues.length(); i++) {
                    JSONObject c = cues.getJSONObject(i);
                    if (!blockId.equals(c.optString("blockId")) || !date.equals(c.optString("date"))) continue;
                    String kind = c.optString("kind");
                    if (c.has("endAt")) c.put("endAt", c.optLong("endAt") + shift);
                    if ("stop".equals(kind) || "heads-up".equals(kind) || "time-left".equals(kind)) c.put("at", c.optLong("at") + shift);
                }
            store.saveSnapshot(snap);
        } catch (Exception ignored) {
            // The server's version arrives with the next sync.
        }
    }

    /** Stop now / Finished: the block's remaining cues go; the end is now. */
    static void endLocal(Context context, String blockId, String date, long nowMs) {
        BlockStore store = new BlockStore(context);
        JSONObject snap = store.snapshot();
        if (snap == null) return;
        try {
            JSONArray days = snap.optJSONArray("days");
            if (days != null)
                for (int i = 0; i < days.length(); i++) {
                    JSONObject d = days.getJSONObject(i);
                    if (blockId.equals(d.optString("blockId")) && date.equals(d.optString("date"))) d.put("endAt", nowMs);
                }
            JSONArray cues = snap.optJSONArray("cues");
            JSONArray kept = new JSONArray();
            if (cues != null)
                for (int i = 0; i < cues.length(); i++) {
                    JSONObject c = cues.getJSONObject(i);
                    String kind = c.optString("kind");
                    boolean thisBlock = blockId.equals(c.optString("blockId")) && date.equals(c.optString("date"));
                    if (thisBlock && !"start".equals(kind)) {
                        store.markFired(c.optString("id"));
                        continue;
                    }
                    kept.put(c);
                }
            snap.put("cues", kept);
            store.saveSnapshot(snap);
        } catch (Exception ignored) {
            // The server's version arrives with the next sync.
        }
    }

    /** "Rest now runs into Dentist at 1:20pm." for slid blocks, from this phone's copy. */
    static String clash(JSONObject snap, long nowMs) {
        if (snap == null) return null;
        JSONArray days = snap.optJSONArray("days"), booked = snap.optJSONArray("booked");
        if (days == null || booked == null) return null;
        String today = BlockStore.adelaideDate(nowMs);
        for (int i = 0; i < days.length(); i++) {
            JSONObject d = days.optJSONObject(i);
            if (d == null || !today.equals(d.optString("date")) || d.optLong("startAt") <= nowMs) continue;
            for (int j = 0; j < booked.length(); j++) {
                JSONObject t = booked.optJSONObject(j);
                if (t == null) continue;
                if (t.optLong("startAt") < d.optLong("endAt") && d.optLong("startAt") < t.optLong("endAt"))
                    return d.optString("name") + " now runs into " + t.optString("title") + " at " + BlockStore.clock(t.optLong("startAt")) + ". The task stays where it is.";
            }
        }
        return null;
    }
}
