package com.geerusty.steadier.widget;

import android.content.Context;
import android.content.SharedPreferences;

/** The widget's private storage on the phone: its key and the last picture. */
final class WidgetStore {
    private static final String PREFS = "steadier_widget";
    private final SharedPreferences prefs;

    WidgetStore(Context context) {
        prefs = context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    String key() { return prefs.getString("key", null); }
    String snapshot() { return prefs.getString("snapshot", null); }
    long fetchedAt() { return prefs.getLong("fetchedAt", 0L); }
    long lastTry() { return prefs.getLong("lastTry", 0L); }
    boolean needsReconnect() { return prefs.getBoolean("reconnect", false); }

    void saveKey(String key) {
        prefs.edit().putString("key", key).putBoolean("reconnect", false)
            .remove("snapshot").putLong("fetchedAt", 0L).apply();
    }
    void saveSnapshot(String json, long at) {
        prefs.edit().putString("snapshot", json).putLong("fetchedAt", at).putBoolean("reconnect", false).apply();
    }
    void markTried(long at) { prefs.edit().putLong("lastTry", at).apply(); }
    void markReconnect() { prefs.edit().putBoolean("reconnect", true).remove("snapshot").apply(); }
}
