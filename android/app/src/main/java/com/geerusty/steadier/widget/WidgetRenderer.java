package com.geerusty.steadier.widget;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.view.View;
import android.widget.RemoteViews;
import com.geerusty.steadier.R;
import java.util.Calendar;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Draws the widget from the last picture, offline. The only sums done here are
 * the clock and "minutes left until a fixed minute"; every rule lives on the
 * server, in the same code as the Today page.
 */
final class WidgetRenderer {
    static final TimeZone ADELAIDE = TimeZone.getTimeZone("Australia/Adelaide");
    private static final long STALE_NOTE_MS = 20 * 60_000L;
    private static final long STALE_HIDE_MS = 60 * 60_000L;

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

    /** Whether the picture is fresh enough to list now / next (an hour at most, today's). */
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

    /** "Sun 29 Nov". */
    static String dayTitle(long nowMs) {
        Calendar c = Calendar.getInstance(ADELAIDE);
        c.setTimeInMillis(nowMs);
        String[] days = {"Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"};
        String[] months = {"Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"};
        return days[c.get(Calendar.DAY_OF_WEEK) - 1] + " " + c.get(Calendar.DAY_OF_MONTH) + " " + months[c.get(Calendar.MONTH)];
    }

    static RemoteViews render(Context context, long nowMs) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_day);
        views.setOnClickPendingIntent(R.id.widget_root, TapActivity.pendingIntent(context));
        views.setTextViewText(R.id.header, "Today · " + dayTitle(nowMs));
        android.content.Intent service = new android.content.Intent(context, WidgetListService.class);
        service.setData(android.net.Uri.parse("steadier-widget://list"));
        views.setRemoteAdapter(R.id.list, service);
        views.setEmptyView(R.id.list, R.id.empty);
        views.setPendingIntentTemplate(R.id.list, TapActivity.templateIntent(context));

        WidgetStore store = new WidgetStore(context);
        int minute = minuteOfDay(nowMs);
        boolean night = (context.getResources().getConfiguration().uiMode
            & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES;

        if (store.key() == null || store.needsReconnect()) {
            onCard(views, null);
            empty(views, store.key() == null
                ? "Connect in Steadier: Backups & trial, Home screen widget"
                : "Reconnect in Steadier: Backups & trial, Home screen widget");
            views.setViewVisibility(R.id.status, View.GONE);
            views.setImageViewBitmap(R.id.strip, strip(context, null, minute, night));
            return views;
        }
        JSONObject snap = null;
        try {
            String raw = store.snapshot();
            if (raw != null) snap = new JSONObject(raw);
        } catch (Exception ignored) {
            snap = null;
        }
        if (snap == null || !today(nowMs).equals(snap.optString("day"))) {
            onCard(views, null);
            empty(views, snap == null ? "Waiting for the first update" : "Open Steadier to update today");
            views.setViewVisibility(R.id.status, View.GONE);
            views.setImageViewBitmap(R.id.strip, strip(context, null, minute, night));
            return views;
        }
        views.setImageViewBitmap(R.id.strip, strip(context, snap, minute, night));
        long age = nowMs - store.fetchedAt();
        int fetchedMinute = minuteOfDay(store.fetchedAt());
        if (age > STALE_HIDE_MS) {
            onCard(views, null);
            empty(views, "Open Steadier to update");
            status(views, "As of " + clock(fetchedMinute));
            return views;
        }
        JSONObject frame = frameAt(snap, minute);
        onCard(views, frame == null ? null : frame.optJSONObject("on"));
        empty(views, "Nothing else booked today");
        if (age > STALE_NOTE_MS) status(views, "As of " + clock(fetchedMinute));
        else views.setViewVisibility(R.id.status, View.GONE);
        return views;
    }

    private static void onCard(RemoteViews views, JSONObject on) {
        if (on == null || on.optString("text").isEmpty()) {
            views.setViewVisibility(R.id.on_row, View.GONE);
            return;
        }
        views.setViewVisibility(R.id.on_row, View.VISIBLE);
        views.setTextViewText(R.id.on_text, on.optString("text"));
        chip(views, R.id.on_chip, on.optJSONObject("chip"));
    }

    private static void empty(RemoteViews views, String text) {
        views.setTextViewText(R.id.empty, text);
    }

    static void chip(RemoteViews views, int chipId, JSONObject chip) {
        if (chip == null || chip.optString("text").isEmpty()) {
            views.setViewVisibility(chipId, View.GONE);
            return;
        }
        views.setViewVisibility(chipId, View.VISIBLE);
        views.setTextViewText(chipId, chip.optString("text"));
        views.setInt(chipId, "setBackgroundResource", chip.optBoolean("red") ? R.drawable.widget_chip_red : R.drawable.widget_chip);
    }

    /** One row of the rest-of-day list: a gap, or a booking. */
    static final class Row {
        boolean gap;
        String time = "", length = "", title = "", meta = "", text = "";
        JSONObject chip;
    }

    /**
     * Gaps and bookings from now to the end of the day. The first gap is the
     * server's cushion (never confident when the finish is unknown); later ones
     * run from a booking's likely finish to the next leave by (or start).
     */
    static java.util.List<Row> rows(JSONObject snap, int minute) {
        java.util.List<Row> out = new java.util.ArrayList<>();
        if (snap == null) return out;
        JSONArray rest = snap.optJSONArray("rest");
        if (rest == null) return out;
        JSONObject frame = frameAt(snap, minute);
        JSONObject first = frame == null ? null : cushion(frame.optJSONObject("cushion"), minute);
        Integer prevEnd = null;
        boolean firstDone = false;
        for (int i = 0; i < rest.length(); i++) {
            JSONObject item = rest.optJSONObject(i);
            if (item == null || item.optInt("start") <= minute) continue;
            int start = item.optInt("start");
            boolean hasLeave = !item.isNull("leaveBy");
            int target = hasLeave ? item.optInt("leaveBy") : start;
            if (!firstDone) {
                firstDone = true;
                if (first != null && !first.optString("text").isEmpty()) {
                    Row g = new Row();
                    g.gap = true;
                    g.text = first.optString("text");
                    g.chip = first.optJSONObject("chip");
                    out.add(g);
                }
            } else if (prevEnd != null) {
                int left = target - Math.max(prevEnd, minute);
                if (left != 0) {
                    Row g = new Row();
                    g.gap = true;
                    String word = hasLeave ? "Cushion" : "Free";
                    if (left > 0) {
                        g.text = word + " " + length(left);
                    } else {
                        g.text = hasLeave ? "No cushion left" : "No free time left";
                        try {
                            g.chip = new JSONObject().put("text", "over by " + length(-left)).put("red", false);
                        } catch (Exception ignored) {
                            g.chip = null;
                        }
                    }
                    out.add(g);
                }
            }
            Row r = new Row();
            r.time = clock(start);
            r.length = length(Math.max(1, item.optInt("end") - start));
            r.title = item.optString("title");
            java.util.List<String> meta = new java.util.ArrayList<>();
            meta.add("till " + clock(item.optInt("end")));
            if (!item.isNull("place")) meta.add(item.optString("place"));
            if (hasLeave) meta.add("leave by " + clock(item.optInt("leaveBy")));
            String detail = item.optString("detail");
            if (!detail.isEmpty()) meta.add(detail);
            r.meta = android.text.TextUtils.join(" · ", meta);
            JSONArray chips = item.optJSONArray("chips");
            r.chip = chips == null || chips.length() == 0 ? null : chips.optJSONObject(0);
            out.add(r);
            prevEnd = item.optInt("likelyEnd", item.optInt("end"));
        }
        return out;
    }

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
                line.put("text", c.optString("text"));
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

    private static void status(RemoteViews views, String text) {
        views.setViewVisibility(R.id.status, View.VISIBLE);
        views.setTextViewText(R.id.status, text);
    }

    /** The day strip: bookings as grey blocks, past faded, slips never faded, a red now line. */
    static Bitmap strip(Context context, JSONObject snap, int minute, boolean night) {
        int w = 1000, h = 100;
        Bitmap bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        int text = context.getResources().getColor(R.color.widgetText);
        int muted = context.getResources().getColor(R.color.widgetMuted);
        int red = context.getResources().getColor(R.color.widgetRed);
        int from = snap == null ? 7 * 60 : snap.optInt("stripFrom", 7 * 60);
        int to = snap == null ? 21 * 60 : snap.optInt("stripTo", 21 * 60);
        if (to <= from) to = from + 60;
        float scale = (float) w / (to - from);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

        // The track and hour ticks.
        paint.setColor(muted);
        paint.setAlpha(70);
        canvas.drawRect(0, 54, w, 58, paint);
        for (int m = (from + 59) / 60 * 60; m <= to; m += 60) {
            float x = (m - from) * scale;
            canvas.drawRect(x - 1, 48, x + 1, 64, paint);
        }

        JSONArray blocks = snap == null ? null : snap.optJSONArray("blocks");
        if (blocks != null) {
            for (int i = 0; i < blocks.length(); i++) {
                JSONObject b = blocks.optJSONObject(i);
                if (b == null) continue;
                int s = b.optInt("start"), e = Math.max(b.optInt("end"), s + 5);
                float x1 = Math.max(0, (s - from) * scale), x2 = Math.min(w, (e - from) * scale);
                RectF rect = new RectF(x1, 28, Math.max(x1 + 4, x2), 84);
                boolean slipped = b.optBoolean("slipped"), clash = b.optBoolean("clash"), done = b.optBoolean("done");
                paint.setStyle(Paint.Style.FILL);
                if (clash && !done) {
                    paint.setColor(red);
                    paint.setAlpha(200);
                    canvas.drawRoundRect(rect, 8, 8, paint);
                } else if (slipped) {
                    paint.setColor(muted);
                    paint.setAlpha(150);
                    canvas.drawRoundRect(rect, 8, 8, paint);
                    paint.setStyle(Paint.Style.STROKE);
                    paint.setStrokeWidth(4);
                    paint.setColor(text);
                    canvas.drawRoundRect(rect, 8, 8, paint);
                } else {
                    paint.setColor(muted);
                    paint.setAlpha(done || e <= minute ? 55 : 150);
                    canvas.drawRoundRect(rect, 8, 8, paint);
                    if (!done && s < minute && e > minute) {
                        // The part of a running block already gone, faded.
                        paint.setColor(night ? 0xFF1B1F1C : 0xFFF7F8F3);
                        paint.setAlpha(140);
                        canvas.drawRect(x1, 28, (minute - from) * scale, 84, paint);
                    }
                }
            }
        }
        // You are here.
        if (minute >= from && minute <= to) {
            float x = (minute - from) * scale;
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(red);
            paint.setAlpha(255);
            canvas.drawRect(x - 3, 4, x + 3, 100, paint);
        }
        return bitmap;
    }
}
