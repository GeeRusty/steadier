package com.geerusty.steadier.places;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;

/**
 * Background place reminders' private storage on the phone: whether they're
 * on, the last list of places from Steadier, and when each place last rang.
 * The phone's position is never stored or sent anywhere.
 */
final class PlaceStore {
    private static final String PREFS = "steadier_places";
    private final SharedPreferences prefs;

    PlaceStore(Context context) {
        prefs = context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    boolean on() { return prefs.getBoolean("on", false); }
    void setOn(boolean on) {
        SharedPreferences.Editor e = prefs.edit().putBoolean("on", on);
        if (!on) e.remove("snapshot").remove("registered");
        e.commit();
    }
    String snapshot() { return prefs.getString("snapshot", null); }
    void saveSnapshot(String json) { prefs.edit().putString("snapshot", json).commit(); }
    /** A fingerprint of the watched places, so unchanged places aren't re-registered. */
    String registered() { return prefs.getString("registered", ""); }
    void saveRegistered(String fingerprint) { prefs.edit().putString("registered", fingerprint).commit(); }

    long lastRang(String placeId, boolean leaving) {
        return prefs.getLong((leaving ? "left:" : "rang:") + placeId, 0L);
    }
    void markRang(String placeId, boolean leaving, long at) {
        prefs.edit().putLong((leaving ? "left:" : "rang:") + placeId, at).commit();
    }

    /** Keys of once-only notes that already rang here (newest last, at most 300). */
    private static final int MAX_NOTE_KEYS = 300;

    private JSONArray noteKeyList() {
        try {
            return new JSONArray(prefs.getString("noteKeys", "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    Set<String> rangNoteKeys() {
        JSONArray list = noteKeyList();
        Set<String> keys = new HashSet<>();
        for (int i = 0; i < list.length(); i++) keys.add(list.optString(i, ""));
        return keys;
    }

    void rememberNoteKeys(List<String> keys) {
        if (keys.isEmpty()) return;
        JSONArray old = noteKeyList();
        JSONArray kept = new JSONArray();
        for (int i = 0; i < old.length(); i++) {
            String k = old.optString(i, "");
            if (!k.isEmpty() && !keys.contains(k)) kept.put(k);
        }
        for (String k : keys) kept.put(k);
        JSONArray bounded = new JSONArray();
        for (int i = Math.max(0, kept.length() - MAX_NOTE_KEYS); i < kept.length(); i++) bounded.put(kept.optString(i));
        prefs.edit().putString("noteKeys", bounded.toString()).commit();
    }
}
