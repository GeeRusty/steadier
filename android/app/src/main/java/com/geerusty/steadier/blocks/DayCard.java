package com.geerusty.steadier.blocks;

import android.app.Notification;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The day card: one quiet card on the lock screen with the block you're in
 * (and its countdown), the next one, and the rest of today. Never makes a
 * sound; the cues do that. Redrawn whenever the cues are set again and at
 * each block's start and end. Gone after the last block of the day.
 */
final class DayCard {
    private DayCard() {}

    static final int ID = 7320;
    static final String ACTION_TICK = "com.geerusty.steadier.blocks.DAYCARD";
    static final int REST_LINES = 5;

    static final class Slot {
        String blockId, name, date;
        long start, end;
    }

    /** Today's blocks on this phone's copy, earliest first. */
    static List<Slot> today(JSONObject snap, long now) {
        List<Slot> out = new ArrayList<>();
        JSONArray days = snap == null ? null : snap.optJSONArray("days");
        if (days == null) return out;
        String today = BlockStore.adelaideDate(now);
        for (int i = 0; i < days.length(); i++) {
            JSONObject d = days.optJSONObject(i);
            if (d == null || !today.equals(d.optString("date"))) continue;
            Slot s = new Slot();
            s.blockId = d.optString("blockId");
            s.name = d.optString("name");
            s.date = d.optString("date");
            s.start = d.optLong("startAt");
            s.end = d.optLong("endAt");
            if (s.end > s.start) out.add(s);
        }
        Collections.sort(out, (a, b) -> Long.compare(a.start, b.start));
        return out;
    }

    /** The block you're in: the one that started last, as on the Blocks screen. */
    static Slot current(List<Slot> slots, long now) {
        Slot cur = null;
        for (Slot s : slots) if (s.start <= now && now < s.end && (cur == null || s.start >= cur.start)) cur = s;
        return cur;
    }

    static List<Slot> upcoming(List<Slot> slots, long now) {
        List<Slot> out = new ArrayList<>();
        for (Slot s : slots) if (s.start > now) out.add(s);
        return out;
    }

    static void update(Context context) {
        Context c = context.getApplicationContext();
        long now = System.currentTimeMillis();
        JSONObject snap = new BlockStore(c).snapshot();
        List<Slot> slots = today(snap, now);
        Slot cur = current(slots, now);
        List<Slot> next = upcoming(slots, now);
        scheduleTick(c, slots, now);
        if ((cur == null && next.isEmpty()) || !CueNotify.notificationsAllowed(c)) {
            CueNotify.cancel(c, ID);
            return;
        }
        CueNotify.notify(c, ID, build(c, cur, next, now));
    }

    static Notification build(Context c, Slot cur, List<Slot> next, long now) {
        Slot first = next.isEmpty() ? null : next.get(0);
        String title = cur != null
            ? cur.name + " · till " + BlockStore.clock(cur.end)
            : "Free till " + BlockStore.clock(first.start);
        String folded = first == null
            ? "Last block today"
            : "Next: " + first.name + " " + BlockStore.clock(first.start);

        Notification.InboxStyle style = new Notification.InboxStyle().setBigContentTitle(title);
        if (first != null) style.addLine("Next: " + first.name + " " + BlockStore.clock(first.start) + " – " + BlockStore.clock(first.end));
        else style.addLine("Last block today");
        for (int i = 1; i < next.size() && i <= REST_LINES; i++) {
            Slot s = next.get(i);
            style.addLine(BlockStore.clock(s.start) + "   " + s.name);
        }
        if (next.size() > REST_LINES + 1) style.setSummaryText((next.size() - REST_LINES - 1) + " more today");

        Notification.Builder b = CueNotify.builder(c, CueNotify.CH_DAY)
            .setContentTitle(title)
            .setContentText(folded)
            .setStyle(style)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_STATUS)
            .setContentIntent(CueNotify.openBlocks(c));
        Slot ref = cur != null ? cur : first;
        JSONObject cue = refCue(ref);
        if (cur != null) b.addAction(CueNotify.act("Done ✓", CueNotify.action(c, CueNotify.ACT_DONE, cue)));
        if (first != null) b.addAction(CueNotify.act("Slide the rest", CueNotify.activity(c, SlideActivity.class, "slide", cue)));
        if (cur != null) b.addAction(CueNotify.act("Stop now", CueNotify.action(c, CueNotify.ACT_STOPNOW, cue)));
        if (cur != null) {
            b.setWhen(cur.end).setShowWhen(true).setUsesChronometer(true);
            if (Build.VERSION.SDK_INT >= 24) b.setChronometerCountDown(true);
        } else {
            b.setShowWhen(false);
        }
        return b.build();
    }

    /** Enough of a cue for the buttons: which block, which day. */
    static JSONObject refCue(Slot s) {
        JSONObject cue = new JSONObject();
        try {
            cue.put("id", s.blockId + ":" + s.date + ":start").put("blockId", s.blockId).put("date", s.date);
        } catch (Exception ignored) {
            // Buttons fall back to nothing.
        }
        return cue;
    }

    /** Redraw at the next block start or end today, so Now and Next move on by themselves. */
    static void scheduleTick(Context c, List<Slot> slots, long now) {
        long at = 0;
        for (Slot s : slots) {
            if (s.start > now && (at == 0 || s.start < at)) at = s.start;
            if (s.end > now && (at == 0 || s.end < at)) at = s.end;
        }
        Intent intent = new Intent(c, CueReceiver.class).setAction(ACTION_TICK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getBroadcast(c, 7321, intent, flags);
        android.app.AlarmManager alarms = (android.app.AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        alarms.cancel(pi);
        if (at > 0) CueScheduler.at(c, at + 1000, pi, false);
    }
}
