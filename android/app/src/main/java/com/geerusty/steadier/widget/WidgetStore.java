package com.geerusty.steadier.widget;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * The widget's private storage on the phone: its read-only key, the mic's
 * voice-only key, the last picture, and where the barrel was rolled to.
 */
final class WidgetStore {
    private static final String PREFS = "steadier_widget";
    /** The barrel rolls back to now this long after the last arrow tap. */
    static final long SNAP_BACK_MS = 4000L;
    private final SharedPreferences prefs;

    WidgetStore(Context context) {
        prefs = context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    String key() { return prefs.getString("key", null); }
    String voiceKey() { return prefs.getString("voiceKey", null); }
    String snapshot() { return prefs.getString("snapshot", null); }
    long fetchedAt() { return prefs.getLong("fetchedAt", 0L); }
    long lastTry() { return prefs.getLong("lastTry", 0L); }
    boolean needsReconnect() { return prefs.getBoolean("reconnect", false); }

    void saveKeys(String key, String voiceKey) {
        SharedPreferences.Editor e = prefs.edit().putString("key", key).putBoolean("reconnect", false)
            .remove("snapshot").putLong("fetchedAt", 0L);
        if (voiceKey != null) e.putString("voiceKey", voiceKey);
        else e.remove("voiceKey");
        e.apply();
    }
    void saveSnapshot(String json, long at) {
        prefs.edit().putString("snapshot", json).putLong("fetchedAt", at).putBoolean("reconnect", false).apply();
    }
    void markTried(long at) { prefs.edit().putLong("lastTry", at).apply(); }
    void markReconnect() { prefs.edit().putBoolean("reconnect", true).remove("snapshot").apply(); }

    /** Steps from now the barrel is rolled, or 0 once it has snapped back. */
    int barrelOffset(long nowMs) {
        long moved = prefs.getLong("barrelMovedAt", 0L);
        if (nowMs - moved > SNAP_BACK_MS + 500) return 0;
        return prefs.getInt("barrelOffset", 0);
    }
    long barrelMovedAt() { return prefs.getLong("barrelMovedAt", 0L); }
    void saveBarrel(int offset, long at) {
        prefs.edit().putInt("barrelOffset", offset).putLong("barrelMovedAt", at).commit();
    }
}
