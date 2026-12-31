package com.geerusty.steadier.blocks;

import android.content.Context;
import android.content.SharedPreferences;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Blocks' private storage on the phone: the last list of cues from Steadier
 * (so cues fire with no signal and the server down), what's waiting to sync
 * (notes, cue answers, Slide / 10 more / Stop now taps), and which cues have
 * fired. Nothing here leaves the phone except through BlockSync.
 */
final class BlockStore {
    private static final String PREFS = "steadier_blocks";
    static final TimeZone ADELAIDE = TimeZone.getTimeZone("Australia/Adelaide");
    private final SharedPreferences prefs;

    BlockStore(Context context) {
        prefs = context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // ---- the snapshot from Steadier ----
    JSONObject snapshot() {
        try {
            String raw = prefs.getString("snapshot", null);
            return raw == null ? null : new JSONObject(raw);
        } catch (Exception e) {
            return null;
        }
    }
    void saveSnapshot(JSONObject snap) { prefs.edit().putString("snapshot", snap.toString()).commit(); }

    static JSONObject findCue(JSONObject snap, String cueId) {
        if (snap == null) return null;
        JSONArray cues = snap.optJSONArray("cues");
        if (cues == null) return null;
        for (int i = 0; i < cues.length(); i++) {
            JSONObject c = cues.optJSONObject(i);
            if (c != null && cueId.equals(c.optString("id"))) return c;
        }
        return null;
    }

    static String blockName(JSONObject snap, String blockId) {
        JSONArray blocks = snap == null ? null : snap.optJSONArray("blocks");
        if (blocks != null)
            for (int i = 0; i < blocks.length(); i++) {
                JSONObject b = blocks.optJSONObject(i);
                if (b != null && blockId.equals(b.optString("id"))) return b.optString("name", "Block");
            }
        return "Block";
    }

    /** The block's reward ("coffee"), or null. */
    static String blockReward(JSONObject snap, String blockId) {
        JSONArray blocks = snap == null ? null : snap.optJSONArray("blocks");
        if (blocks != null)
            for (int i = 0; i < blocks.length(); i++) {
                JSONObject b = blocks.optJSONObject(i);
                if (b != null && blockId.equals(b.optString("id"))) {
                    String r = b.isNull("reward") ? "" : b.optString("reward", "").trim();
                    return r.isEmpty() ? null : r;
                }
            }
        return null;
    }

    static boolean blockSpoken(JSONObject snap, String blockId) {
        JSONArray blocks = snap == null ? null : snap.optJSONArray("blocks");
        if (blocks != null)
            for (int i = 0; i < blocks.length(); i++) {
                JSONObject b = blocks.optJSONObject(i);
                if (b != null && blockId.equals(b.optString("id"))) return b.optBoolean("spoken", true);
            }
        return true;
    }

    /** "Drive done. 65 minutes on it. Your reward: coffee." Same words as on the web. */
    static String doneText(String name, int minutes, String reward) {
        String time = minutes >= 60 && minutes % 60 == 0 ? (minutes / 60) + (minutes == 60 ? " hour" : " hours") : minutes + " minutes";
        return name + " done. " + time + " on it." + (reward == null ? "" : " Your reward: " + reward + ".");
    }

    // ---- the outbox: sent with the mic's key, removed once Steadier has it ----
    JSONArray list(String key) {
        try {
            return new JSONArray(prefs.getString(key, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }
    private void putList(String key, JSONArray list) { prefs.edit().putString(key, list.toString()).commit(); }

    boolean outboxEmpty() {
        return list("outNotes").length() == 0 && list("outEvents").length() == 0 && list("outActions").length() == 0;
    }

    /** Saves a "where I was" note; it plays at that block's next Start even before it syncs. */
    synchronized String addNote(String blockId, String text, boolean voice, long nowMs) {
        String id = "note-" + UUID.randomUUID();
        try {
            JSONObject n = new JSONObject()
                .put("id", id)
                .put("blockId", blockId)
                .put("date", adelaideDate(nowMs))
                .put("text", text.length() > 300 ? text.substring(0, 300) : text)
                .put("source", voice ? "voice" : "typed")
                .put("createdAt", stamp(nowMs))
                .put("clearedAt", JSONObject.NULL);
            JSONArray out = list("outNotes");
            out.put(n);
            putList("outNotes", out);
            prefs.edit().putString("local:" + blockId, n.getString("text")).putString("localId:" + blockId, id).commit();
        } catch (Exception ignored) {
            // A note that can't be written is simply not kept.
        }
        return id;
    }

    /** The note to play at Start: one saved here and not yet synced wins, else Steadier's. */
    String lastNote(JSONObject snap, String blockId) {
        String localId = prefs.getString("localId:" + blockId, null);
        if (localId != null) {
            JSONArray out = list("outNotes");
            for (int i = 0; i < out.length(); i++) {
                JSONObject n = out.optJSONObject(i);
                if (n != null && localId.equals(n.optString("id"))) return n.optString("text", null);
            }
        }
        JSONObject notes = snap == null ? null : snap.optJSONObject("lastNotes");
        JSONObject n = notes == null ? null : notes.optJSONObject(blockId);
        if (n != null) return n.optString("text", null);
        return null;
    }

    /** What a cue did: one record per cue; a later answer replaces "none". */
    synchronized void cueEvent(JSONObject cue, String kind, long firedMs, String response) {
        try {
            String id = cue.optString("id") + (kind.equals(cue.optString("kind")) ? "" : ":" + kind);
            JSONArray out = list("outEvents");
            JSONArray kept = new JSONArray();
            JSONObject old = null;
            for (int i = 0; i < out.length(); i++) {
                JSONObject e = out.optJSONObject(i);
                if (e == null) continue;
                if (id.equals(e.optString("id"))) old = e;
                else kept.put(e);
            }
            JSONObject e = old != null ? old : new JSONObject()
                .put("id", id.length() > 128 ? id.substring(0, 128) : id)
                .put("blockId", cue.optString("blockId"))
                .put("date", cue.optString("date"))
                .put("kind", kind)
                .put("dueAt", stamp(cue.optLong("at", firedMs)))
                .put("firedAt", firedMs > 0 ? stamp(firedMs) : JSONObject.NULL)
                .put("response", "none");
            if (!"none".equals(response)) e.put("response", response);
            kept.put(e);
            // Bounded: at most 300 waiting.
            JSONArray bounded = new JSONArray();
            for (int i = Math.max(0, kept.length() - 300); i < kept.length(); i++) bounded.put(kept.get(i));
            putList("outEvents", bounded);
        } catch (Exception ignored) {
            // Cue records are a nice-to-have.
        }
    }

    synchronized void action(String kind, String date, String blockId, Integer minutes, int minute) {
        try {
            JSONObject a = new JSONObject().put("kind", kind).put("date", date).put("minute", minute);
            if (blockId != null) a.put("blockId", blockId);
            if (minutes != null) a.put("minutes", minutes);
            JSONArray out = list("outActions");
            out.put(a);
            putList("outActions", out);
        } catch (Exception ignored) {
            // The cue change still happens on this phone.
        }
    }

    synchronized JSONObject outboxBody(JSONObject status) {
        try {
            JSONObject body = new JSONObject()
                .put("notes", list("outNotes"))
                .put("events", list("outEvents"))
                .put("actions", list("outActions"));
            if (status != null) body.put("status", status);
            return body;
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    /** After Steadier took them: drop exactly what was sent (more may have arrived since). */
    synchronized void sent(JSONObject body) {
        for (String[] pair : new String[][] {{"notes", "outNotes"}, {"events", "outEvents"}, {"actions", "outActions"}}) {
            JSONArray sentList = body.optJSONArray(pair[0]);
            if (sentList == null) continue;
            java.util.Set<String> sentKeys = new java.util.HashSet<>();
            for (int i = 0; i < sentList.length(); i++) sentKeys.add(String.valueOf(sentList.opt(i)));
            JSONArray now = list(pair[1]);
            JSONArray kept = new JSONArray();
            for (int i = 0; i < now.length(); i++) if (!sentKeys.contains(String.valueOf(now.opt(i)))) kept.put(now.opt(i));
            putList(pair[1], kept);
        }
    }

    // ---- cue status (shown in Steadier as "Cues are on, next at 10:50") ----
    void saveStatus(boolean on, String reason, long nextMs) {
        prefs.edit().putBoolean("cuesOn", on).putString("reason", reason).putLong("nextAt", nextMs).commit();
    }
    JSONObject status() {
        try {
            long next = prefs.getLong("nextAt", 0L);
            String reason = prefs.getString("reason", null);
            return new JSONObject()
                .put("cuesOn", prefs.getBoolean("cuesOn", false))
                // This version plays the chimes and rings for Just 5 min.
                .put("chimes", true)
                .put("reason", reason == null ? JSONObject.NULL : reason)
                .put("nextCueAt", next > 0 ? stamp(next) : JSONObject.NULL);
        } catch (Exception e) {
            return null;
        }
    }
    String lastSentStatus() { return prefs.getString("sentStatus", ""); }
    void markStatusSent(String s) { prefs.edit().putString("sentStatus", s).commit(); }

    // ---- scheduled alarms and fired cues ----
    JSONArray scheduled() { return list("scheduled"); }
    void saveScheduled(JSONArray ids) { putList("scheduled", ids); }

    synchronized boolean firedAlready(String cueId) {
        JSONArray f = list("fired");
        for (int i = 0; i < f.length(); i++) if (cueId.equals(f.optString(i))) return true;
        return false;
    }
    synchronized void markFired(String cueId) {
        JSONArray f = list("fired");
        f.put(cueId);
        JSONArray bounded = new JSONArray();
        for (int i = Math.max(0, f.length() - 400); i < f.length(); i++) bounded.put(f.optString(i));
        putList("fired", bounded);
    }

    /** The Stop waiting for an answer, per block (cue id), or null. */
    String awaitingStop(String blockId) { return prefs.getString("await:" + blockId, null); }
    /** The waiting Stop itself, kept here: Steadier's list drops a cue once it's past. */
    JSONObject awaitingCue(String blockId) {
        try {
            String raw = prefs.getString("awaitCue:" + blockId, null);
            return raw == null ? null : new JSONObject(raw);
        } catch (Exception e) {
            return null;
        }
    }
    void setAwaitingStop(String blockId, String cueId, JSONObject cue) {
        SharedPreferences.Editor e = prefs.edit();
        if (cueId == null) e.remove("await:" + blockId).remove("awaitCue:" + blockId);
        else e.putString("await:" + blockId, cueId).putString("awaitCue:" + blockId, cue == null ? "{}" : cue.toString());
        e.commit();
    }
    /** Cue ids are "blockId:date:kind". */
    static String blockOfCue(String cueId) {
        int i = cueId.indexOf(':');
        return i > 0 ? cueId.substring(0, i) : cueId;
    }

    // ---- time helpers ----
    static String adelaideDate(long ms) {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        f.setTimeZone(ADELAIDE);
        return f.format(new Date(ms));
    }
    static int adelaideMinute(long ms) {
        Calendar c = Calendar.getInstance(ADELAIDE);
        c.setTimeInMillis(ms);
        return c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE);
    }
    static String stamp(long ms) {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date(ms));
    }
    /** "9:05am" in Adelaide. */
    static String clock(long ms) {
        int m = adelaideMinute(ms);
        int h = m / 60, mm = m % 60;
        String ap = h < 12 ? "am" : "pm";
        int h12 = h % 12 == 0 ? 12 : h % 12;
        return h12 + (mm == 0 ? "" : ":" + (mm < 10 ? "0" : "") + mm) + ap;
    }
}
