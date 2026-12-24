package com.geerusty.steadier.widget;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.StyleSpan;
import android.view.View;
import android.widget.RemoteViews;
import com.geerusty.steadier.R;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Draws the widget from the last picture, offline. The only sums done here are
 * the clock and "minutes left until a fixed minute"; every rule lives on the
 * server, in the same code as the Today page.
 *
 * Layout: the day line (top), the barrel (five slots; the centre one is full
 * strength and outlined on the day line), and the glance row (bottom).
 */
final class WidgetRenderer {
    static final TimeZone ADELAIDE = TimeZone.getTimeZone("Australia/Adelaide");
    private static final long STALE_NOTE_MS = 20 * 60_000L;
    private static final long STALE_HIDE_MS = 60 * 60_000L;
    private static final long WEATHER_HIDE_MS = 90 * 60_000L;
    static final int[] SLOTS = {R.id.slot0, R.id.slot1, R.id.slot2, R.id.slot3, R.id.slot4};
    static final int[] SLOT_TIMES = {R.id.slot0_time, R.id.slot1_time, R.id.slot2_time, R.id.slot3_time, R.id.slot4_time};
    static final int[] SLOT_TITLES = {R.id.slot0_title, R.id.slot1_title, R.id.slot2_title, R.id.slot3_title, R.id.slot4_title};
    /** Strength by distance from the centre slot. */
    private static final int[] SLOT_ALPHA = {90, 150, 255, 150, 90};

    private WidgetRenderer() {}

    static String today(long nowMs) {
        Calendar c = Calendar.getInstance(ADELAIDE);
        c.setTimeInMillis(nowMs);
        return String.format(Locale.ROOT, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
    }

    static int minuteOfDay(long nowMs) {
        Calendar c = Calendar.getInstance(ADELAIDE);
        c.setTimeInMillis(nowMs);
        return c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE);
    }

    /** "9am", "2:05pm". */
    static String clock(int minute) {
        int h = (minute / 60) % 24, m = minute % 60;
        int hour = h % 12 == 0 ? 12 : h % 12;
        String ampm = h < 12 ? "am" : "pm";
        return m == 0 ? hour + ampm : String.format(Locale.ROOT, "%d:%02d%s", hour, m, ampm);
    }

    /** "2h 25m", "45m". */
    static String length(int minutes) {
        int h = minutes / 60, m = minutes % 60;
        if (h == 0) return m + "m";
        return m == 0 ? h + "h" : h + "h " + m + "m";
    }

    /** "Sun 29 Nov". */
    static String dayTitle(long nowMs) {
        Calendar c = Calendar.getInstance(ADELAIDE);
        c.setTimeInMillis(nowMs);
        String[] days = {"Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"};
        String[] months = {"Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"};
        return days[c.get(Calendar.DAY_OF_WEEK) - 1] + " " + c.get(Calendar.DAY_OF_MONTH) + " " + months[c.get(Calendar.MONTH)];
    }

    /** A string field, or "" when missing or JSON null (optString would say "null"). */
    static String str(JSONObject o, String key) {
        return o == null || o.isNull(key) ? "" : o.optString(key, "");
    }

    /** The picture if it is today's and fresh enough to show bookings (an hour at most). */
    static JSONObject usableSnapshot(Context context, long nowMs) {
        WidgetStore store = new WidgetStore(context);
        if (store.key() == null || store.needsReconnect()) return null;
        try {
            String raw = store.snapshot();
            if (raw == null) return null;
            JSONObject snap = new JSONObject(raw);
            if (!today(nowMs).equals(snap.optString("day"))) return null;
            if (nowMs - store.fetchedAt() > STALE_HIDE_MS) return null;
            return snap;
        } catch (Exception e) {
            return null;
        }
    }

    // ------------------------------------------------------------------
    // The barrel

    /** One line in the barrel. */
    static final class Entry {
        static final int HEADING = 0, ITEM = 1, NOW = 2;
        int kind = ITEM;
        int day;
        CharSequence title = "";
        String time = "", meta = "", leave = "", taskId = "";
        boolean leaveRed, faded;
        JSONObject chip;
        /** The block to outline on the day line, or -1. */
        int start = -1, end = -1;
    }

    /** Today's done jobs, then now, then what's ahead, then the next days. */
    static List<Entry> entries(JSONObject snap, int minute) {
        List<Entry> out = new ArrayList<>();
        JSONObject frame = snap == null ? null : frameAt(snap, minute);
        JSONObject on = frame == null ? null : frame.optJSONObject("on");
        String onId = str(on, "taskId");
        JSONArray days = snap == null ? null : snap.optJSONArray("days");
        JSONObject todayDay = days != null && days.length() > 0 ? days.optJSONObject(0) : null;
        JSONArray todayItems = todayDay == null ? null : todayDay.optJSONArray("items");
        if (todayItems == null) todayItems = new JSONArray();

        Entry now = new Entry();
        now.kind = Entry.NOW;
        now.time = "Now";
        String onText = str(on, "text");
        now.title = onText.isEmpty() ? "Nothing on now" : onText;
        now.chip = on == null ? null : on.optJSONObject("chip");
        now.taskId = onId;
        JSONObject cushion = frame == null ? null : cushion(frame.optJSONObject("cushion"), minute);
        if (cushion != null) {
            String extra = cushion.optJSONObject("chip") == null ? "" : " · " + str(cushion.optJSONObject("chip"), "text");
            now.meta = str(cushion, "text") + extra;
        }

        List<Entry> past = new ArrayList<>(), ahead = new ArrayList<>();
        for (int i = 0; i < todayItems.length(); i++) {
            JSONObject it = todayItems.optJSONObject(i);
            if (it == null) continue;
            int start = it.optInt("start"), end = it.optInt("end");
            boolean done = it.optBoolean("done");
            String id = str(it, "taskId");
            if (!done && !onId.isEmpty() && onId.equals(id)) {
                now.start = start;
                now.end = Math.max(end, it.optInt("likelyEnd", end));
                continue; // the Now line already speaks for it
            }
            Entry e = new Entry();
            e.day = 0;
            e.taskId = id;
            e.start = start;
            e.end = end;
            e.time = clock(start);
            if (done || start <= minute) {
                e.title = (done ? "✓ " : "") + str(it, "title");
                e.faded = done; // a slip never fades
                e.meta = done ? "done" : end <= minute ? "slipped · not marked" : "till " + clock(end);
                past.add(e);
                continue;
            }
            e.title = str(it, "title");
            List<String> meta = new ArrayList<>();
            meta.add("till " + clock(end));
            if (!str(it, "place").isEmpty()) meta.add(str(it, "place"));
            e.meta = android.text.TextUtils.join(" · ", meta);
            JSONArray chips = it.optJSONArray("chips");
            e.chip = chips == null || chips.length() == 0 ? null : chips.optJSONObject(0);
            if (!it.isNull("leaveBy")) {
                int leaveBy = it.optInt("leaveBy");
                int leaveIn = leaveBy - minute;
                // Cushion: from the latest likely finish of anything still open before it.
                int ready = minute;
                for (int j = 0; j < todayItems.length(); j++) {
                    JSONObject p = todayItems.optJSONObject(j);
                    if (p == null || p.optBoolean("done") || p.optInt("start") >= start) continue;
                    ready = Math.max(ready, p.optInt("likelyEnd", p.optInt("end")));
                }
                e.leave = leaveIn > 0 ? "leave in " + length(leaveIn) : "time to leave";
                e.leaveRed = leaveBy - ready <= 0;
            }
            ahead.add(e);
        }
        out.addAll(past);
        out.add(now);
        out.addAll(ahead);

        for (int d = 1; days != null && d < days.length(); d++) {
            JSONObject day = days.optJSONObject(d);
            if (day == null) continue;
            Entry h = new Entry();
            h.kind = Entry.HEADING;
            h.day = d;
            String label = str(day, "label");
            SpannableString bold = new SpannableString(label);
            bold.setSpan(new StyleSpan(Typeface.BOLD), 0, label.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            h.title = bold;
            out.add(h);
            JSONArray items = day.optJSONArray("items");
            if (items == null || items.length() == 0) {
                Entry none = new Entry();
                none.day = d;
                none.title = "Nothing booked";
                none.faded = true;
                out.add(none);
                continue;
            }
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.optJSONObject(i);
                if (it == null) continue;
                Entry e = new Entry();
                e.day = d;
                e.taskId = str(it, "taskId");
                e.start = it.optInt("start");
                e.end = it.optInt("end");
                e.time = clock(e.start);
                e.title = str(it, "title");
                e.meta = str(it, "place");
                out.add(e);
            }
        }
        return out;
    }

    static int nowIndex(List<Entry> list) {
        for (int i = 0; i < list.size(); i++) if (list.get(i).kind == Entry.NOW) return i;
        return 0;
    }

    // ------------------------------------------------------------------
    // Drawing the whole widget

    static RemoteViews render(Context context, long nowMs, int widthDp) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_day);
        views.setOnClickPendingIntent(R.id.widget_root, TapActivity.boardIntent(context));
        views.setOnClickPendingIntent(R.id.header_row, TapActivity.boardIntent(context));
        views.setOnClickPendingIntent(R.id.up, DayWidgetProvider.actionIntent(context, DayWidgetProvider.ACTION_UP));
        views.setOnClickPendingIntent(R.id.down, DayWidgetProvider.actionIntent(context, DayWidgetProvider.ACTION_DOWN));
        views.setOnClickPendingIntent(R.id.mic, VoiceActivity.pendingIntent(context));
        views.setTextViewText(R.id.header, "Today · " + dayTitle(nowMs));

        WidgetStore store = new WidgetStore(context);
        int minute = minuteOfDay(nowMs);
        boolean night = (context.getResources().getConfiguration().uiMode
            & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES;
        int widthPx = Math.max(200, (int) ((widthDp - 24) * context.getResources().getDisplayMetrics().density));
        int heightPx = (int) (64 * context.getResources().getDisplayMetrics().density);

        String problem = null;
        JSONObject snap = null;
        if (store.key() == null) problem = "Connect in Steadier: Backups & trial, Home screen widget";
        else if (store.needsReconnect()) problem = "Reconnect in Steadier: Backups & trial, Home screen widget";
        else {
            try {
                String raw = store.snapshot();
                if (raw != null) snap = new JSONObject(raw);
            } catch (Exception ignored) {
                snap = null;
            }
            if (snap == null) problem = "Waiting for the first update";
            else if (!today(nowMs).equals(snap.optString("day"))) problem = "Open Steadier to update today";
            else if (nowMs - store.fetchedAt() > STALE_HIDE_MS) problem = "Open Steadier to update";
        }
        weather(views, snap, nowMs);

        if (problem != null) {
            List<Entry> one = new ArrayList<>();
            Entry e = new Entry();
            e.kind = Entry.NOW;
            e.title = problem;
            one.add(e);
            barrel(context, views, one, 0);
            views.setImageViewBitmap(R.id.dayline, dayLine(context, null, 0, minute, -1, -1, night, widthPx, heightPx, true));
            String asOf = store.fetchedAt() > 0 && snap != null ? "As of " + clock(minuteOfDay(store.fetchedAt())) : "";
            views.setTextViewText(R.id.glance, asOf);
            return views;
        }

        List<Entry> list = entries(snap, minute);
        int centre = clampCentre(list, nowIndex(list) + store.barrelOffset(nowMs));
        barrel(context, views, list, centre);
        Entry c = list.get(centre);
        JSONObject day = dayAt(snap, c.day);
        views.setImageViewBitmap(R.id.dayline,
            dayLine(context, snap, c.day, minute, c.start, c.end, night, widthPx, heightPx, false));
        views.setContentDescription(R.id.dayline, "Day line for " + (day == null ? "today" : str(day, "label")));

        // Glance (30 Nov 2026): the Today count, matching Today and reaching zero;
        // the review word; then a quiet Tidy-up count only if the row has room.
        List<String> glance = new ArrayList<>();
        long age = nowMs - store.fetchedAt();
        if (age > STALE_NOTE_MS) glance.add("As of " + clock(minuteOfDay(store.fetchedAt())));
        String blockLine = blockLine(snap, minuteOfDay(nowMs));
        if (blockLine != null) glance.add(blockLine);
        JSONObject g = snap.optJSONObject("glance");
        String tidy = null;
        if (g != null) {
            if (g.has("today")) {
                int today = g.optInt("today");
                glance.add(today > 0 ? "Today " + today + " to act on" : "Today · nothing to act on");
                int tidyUp = g.optInt("tidyUp");
                if (tidyUp > 0) tidy = "Tidy-up " + tidyUp;
            } else {
                int attention = g.optInt("attention");
                glance.add(attention > 0 ? "Needs attention " + attention : "Nothing needs attention");
            }
            glance.add("due".equals(str(g, "review")) ? "Weekly reset due" : "Weekly reset done");
        }
        String row = android.text.TextUtils.join(" · ", glance);
        if (tidy != null) {
            String withTidy = row + " · " + tidy;
            Paint measure = new Paint(Paint.ANTI_ALIAS_FLAG);
            measure.setTextSize(12 * context.getResources().getDisplayMetrics().scaledDensity);
            float room = widthPx - 8 * context.getResources().getDisplayMetrics().density;
            if (measure.measureText(withTidy) <= room) row = withTidy;
        }
        views.setTextViewText(R.id.glance, row);
        return views;
    }

    /** Blocks: "Work till 12pm" while one is on (the one that started last), else "Next: Rest 12pm". */
    static String blockLine(JSONObject snap, int minute) {
        JSONArray list = snap.optJSONArray("timeBlocks");
        if (list == null || list.length() == 0) return null;
        JSONObject current = null, next = null;
        for (int i = 0; i < list.length(); i++) {
            JSONObject b = list.optJSONObject(i);
            if (b == null) continue;
            int start = b.optInt("start"), end = b.optInt("end");
            if (start <= minute && minute < end && (current == null || start >= current.optInt("start"))) current = b;
            if (start > minute && (next == null || start < next.optInt("start"))) next = b;
        }
        if (current != null) return current.optString("name") + " till " + clock(current.optInt("end") % 1440);
        if (next != null) return "Next: " + next.optString("name") + " " + clock(next.optInt("start"));
        return null;
    }

    static int clampCentre(List<Entry> list, int index) {
        return Math.max(0, Math.min(list.size() - 1, index));
    }

    /** How far the arrows may roll from now: {earliest, latest}. */
    static int[] barrelBounds(Context context, long nowMs) {
        JSONObject snap = usableSnapshot(context, nowMs);
        if (snap == null) return new int[] {0, 0};
        List<Entry> list = entries(snap, minuteOfDay(nowMs));
        int now = nowIndex(list);
        return new int[] {-now, list.size() - 1 - now};
    }

    private static JSONObject dayAt(JSONObject snap, int index) {
        JSONArray days = snap == null ? null : snap.optJSONArray("days");
        return days == null || index >= days.length() ? null : days.optJSONObject(index);
    }

    private static void barrel(Context context, RemoteViews views, List<Entry> list, int centre) {
        int text = context.getResources().getColor(R.color.widgetText);
        int muted = context.getResources().getColor(R.color.widgetMuted);
        int red = context.getResources().getColor(R.color.widgetRed);
        for (int k = 0; k < 5; k++) {
            int index = centre + k - 2;
            if (index < 0 || index >= list.size()) {
                views.setViewVisibility(SLOTS[k], View.INVISIBLE);
                continue;
            }
            Entry e = list.get(index);
            views.setViewVisibility(SLOTS[k], View.VISIBLE);
            int alpha = SLOT_ALPHA[k];
            if (e.faded) alpha = alpha * 55 / 100;
            views.setTextViewText(SLOT_TIMES[k], e.time);
            views.setTextColor(SLOT_TIMES[k], withAlpha(e.kind == Entry.NOW ? text : muted, alpha));
            views.setTextViewText(SLOT_TITLES[k], e.title);
            views.setTextColor(SLOT_TITLES[k], withAlpha(e.kind == Entry.HEADING ? muted : text, alpha));
            // Tapping a task opens it in Steadier; anything else opens the Calendar Board.
            views.setOnClickPendingIntent(SLOTS[k], e.taskId.isEmpty()
                ? TapActivity.boardIntent(context)
                : TapActivity.taskIntent(context, e.taskId));
            if (k != 2) continue;
            if (e.meta.isEmpty()) views.setViewVisibility(R.id.slot2_meta, View.GONE);
            else {
                views.setViewVisibility(R.id.slot2_meta, View.VISIBLE);
                views.setTextViewText(R.id.slot2_meta, e.meta);
            }
            if (e.leave.isEmpty()) views.setViewVisibility(R.id.slot2_leave, View.GONE);
            else {
                views.setViewVisibility(R.id.slot2_leave, View.VISIBLE);
                views.setTextViewText(R.id.slot2_leave, e.leave);
                views.setTextColor(R.id.slot2_leave, e.leaveRed ? red : muted);
            }
            chip(views, R.id.slot2_chip, e.chip);
        }
    }

    static int withAlpha(int color, int alpha) {
        return (color & 0x00FFFFFF) | (Math.max(0, Math.min(255, alpha)) << 24);
    }

    static void chip(RemoteViews views, int chipId, JSONObject chip) {
        if (chip == null || str(chip, "text").isEmpty()) {
            views.setViewVisibility(chipId, View.GONE);
            return;
        }
        views.setViewVisibility(chipId, View.VISIBLE);
        views.setTextViewText(chipId, str(chip, "text"));
        views.setInt(chipId, "setBackgroundResource", chip.optBoolean("red") ? R.drawable.widget_chip_red : R.drawable.widget_chip);
    }

    /** "18° Light rain · 22°/14° · rain 80% · 5:10pm", from when the picture was read. */
    private static void weather(RemoteViews views, JSONObject snap, long nowMs) {
        JSONObject w = snap == null ? null : snap.optJSONObject("weather");
        long at = w == null ? 0 : parseIso(str(w, "at"));
        if (w == null || at == 0 || nowMs - at > WEATHER_HIDE_MS) {
            views.setViewVisibility(R.id.weather, View.GONE);
            return;
        }
        StringBuilder s = new StringBuilder();
        s.append(w.optInt("temp")).append("°");
        if (!str(w, "text").isEmpty()) s.append(" ").append(str(w, "text"));
        if (!w.isNull("high") && !w.isNull("low")) s.append(" · ").append(w.optInt("high")).append("°/").append(w.optInt("low")).append("°");
        if (!w.isNull("rain") && w.optInt("rain") >= 20) s.append(" · rain ").append(w.optInt("rain")).append("%");
        s.append(" · ").append(clock(minuteOfDay(at)));
        views.setViewVisibility(R.id.weather, View.VISIBLE);
        views.setTextViewText(R.id.weather, s.toString());
    }

    static long parseIso(String iso) {
        if (iso.isEmpty()) return 0;
        try {
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT);
            f.setTimeZone(TimeZone.getTimeZone("UTC"));
            return f.parse(iso).getTime();
        } catch (Exception e) {
            return 0;
        }
    }

    // ------------------------------------------------------------------
    // Frames (server-made lines at each change point)

    /** The latest frame that has started. */
    static JSONObject frameAt(JSONObject snap, int minute) {
        JSONArray frames = snap.optJSONArray("frames");
        if (frames == null || frames.length() == 0) return null;
        JSONObject pick = frames.optJSONObject(0);
        for (int i = 0; i < frames.length(); i++) {
            JSONObject f = frames.optJSONObject(i);
            if (f != null && f.optInt("at", Integer.MAX_VALUE) <= minute) pick = f;
        }
        return pick;
    }

    /** The minute the next frame starts, or -1. Used to schedule a redraw. */
    static int nextFrameMinute(JSONObject snap, int minute) {
        JSONArray frames = snap == null ? null : snap.optJSONArray("frames");
        if (frames == null) return -1;
        for (int i = 0; i < frames.length(); i++) {
            JSONObject f = frames.optJSONObject(i);
            if (f != null && f.optInt("at", -1) > minute) return f.optInt("at");
        }
        return -1;
    }

    /** Cushion line, counted from the clock. Never confident when the finish is unknown. */
    static JSONObject cushion(JSONObject c, int minute) {
        if (c == null) return null;
        try {
            JSONObject line = new JSONObject();
            String kind = c.optString("kind");
            if ("unknown".equals(kind)) {
                line.put("text", str(c, "text"));
                return line;
            }
            int from = c.isNull("from") ? minute : Math.max(minute, c.optInt("from"));
            int left = c.optInt("to") - from;
            String word = "cushion".equals(kind) ? "Cushion" : "Free";
            if (left > 0) {
                line.put("text", word + " " + length(left));
            } else {
                line.put("text", "cushion".equals(kind) ? "No cushion left" : "No free time left");
                JSONObject chip = new JSONObject();
                chip.put("text", left < 0 ? "over by " + length(-left) : "none");
                chip.put("red", false);
                line.put("chip", chip);
            }
            return line;
        } catch (Exception e) {
            return null;
        }
    }

    // ------------------------------------------------------------------
    // The day line

    /**
     * Full-width timeline: hour labels, booking blocks, visible gaps, the past
     * faded and the red now marker (today only), and an outline round the
     * booking in the barrel's centre slot.
     */
    static Bitmap dayLine(Context context, JSONObject snap, int dayIndex, int minute, int selStart, int selEnd,
                          boolean night, int w, int h, boolean empty) {
        Bitmap bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        float density = context.getResources().getDisplayMetrics().density;
        int text = context.getResources().getColor(R.color.widgetText);
        int muted = context.getResources().getColor(R.color.widgetMuted);
        int red = context.getResources().getColor(R.color.widgetRed);
        int bg = context.getResources().getColor(R.color.widgetBg);
        boolean today = dayIndex == 0;

        JSONObject day = empty ? null : dayAt(snap, dayIndex);
        JSONArray items = day == null ? null : day.optJSONArray("items");
        int from = 7 * 60, to = 21 * 60;
        if (today && snap != null) {
            from = snap.optInt("stripFrom", from);
            to = snap.optInt("stripTo", to);
        } else if (items != null && items.length() > 0) {
            int first = items.optJSONObject(0).optInt("start");
            int last = first;
            for (int i = 0; i < items.length(); i++) last = Math.max(last, items.optJSONObject(i).optInt("end"));
            from = Math.min(from, first / 60 * 60);
            to = Math.min(24 * 60, Math.max(to, (last + 59) / 60 * 60));
        }
        if (to <= from) to = from + 60;
        float pad = 2 * density;
        float scale = (w - 2 * pad) / (float) (to - from);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        float labelSize = 11 * density;
        float top = labelSize + 6 * density;
        float blockTop = top + 2 * density, blockBottom = h - 3 * density;

        // Hour labels and ticks: every 2 hours, every 3 on a long day.
        int step = (to - from) > 15 * 60 ? 180 : 120;
        paint.setTextSize(labelSize);
        paint.setColor(muted);
        for (int m = (from + 59) / 60 * 60; m <= to; m += 60) {
            float x = pad + (m - from) * scale;
            paint.setAlpha(60);
            canvas.drawRect(x - density * 0.5f, top, x + density * 0.5f, blockBottom, paint);
            if (m % step != 0) continue;
            String label = clock(m);
            float tw = paint.measureText(label);
            float lx = Math.max(0, Math.min(w - tw, x - tw / 2));
            paint.setAlpha(255);
            canvas.drawText(label, lx, labelSize, paint);
        }
        // The track, so gaps read as gaps.
        paint.setAlpha(50);
        float mid = (blockTop + blockBottom) / 2;
        canvas.drawRect(pad, mid - density, w - pad, mid + density, paint);

        float radius = 4 * density;
        for (int i = 0; items != null && i < items.length(); i++) {
            JSONObject b = items.optJSONObject(i);
            if (b == null) continue;
            int s = b.optInt("start");
            int e = Math.max(b.optInt("likelyEnd", b.optInt("end")), s + 5);
            float x1 = Math.max(pad, pad + (s - from) * scale), x2 = Math.min(w - pad, pad + (e - from) * scale);
            RectF rect = new RectF(x1, blockTop, Math.max(x1 + 3 * density, x2), blockBottom);
            boolean done = b.optBoolean("done"), slipped = b.optBoolean("slipped"), clash = b.optBoolean("clash");
            paint.setStyle(Paint.Style.FILL);
            if (clash && !done) {
                paint.setColor(red);
                paint.setAlpha(200);
            } else {
                paint.setColor(muted);
                paint.setAlpha(done ? 60 : 150);
            }
            canvas.drawRoundRect(rect, radius, radius, paint);
            if (slipped && !done) {
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(1.5f * density);
                paint.setColor(text);
                paint.setAlpha(200);
                canvas.drawRoundRect(rect, radius, radius, paint);
            }
        }
        // The past, faded (today only). Slips keep their outline above.
        if (today && !empty && minute > from) {
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(bg);
            paint.setAlpha(130);
            canvas.drawRect(0, top, Math.min(w, pad + (minute - from) * scale), h, paint);
        }
        // The booking in the barrel's centre slot.
        if (selStart >= 0 && selEnd > selStart) {
            float x1 = Math.max(pad, pad + (selStart - from) * scale), x2 = Math.min(w - pad, pad + (selEnd - from) * scale);
            RectF rect = new RectF(x1 - 1.5f * density, blockTop - 1.5f * density,
                Math.max(x1 + 3 * density, x2) + 1.5f * density, blockBottom + 1.5f * density);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(2.5f * density);
            paint.setColor(text);
            paint.setAlpha(255);
            canvas.drawRoundRect(rect, radius, radius, paint);
        }
        // You are here, at the real time.
        if (today && minute >= from && minute <= to) {
            float x = pad + (minute - from) * scale;
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(red);
            paint.setAlpha(255);
            canvas.drawRect(x - 1.5f * density, top - 2 * density, x + 1.5f * density, h, paint);
        }
        return bitmap;
    }
}
