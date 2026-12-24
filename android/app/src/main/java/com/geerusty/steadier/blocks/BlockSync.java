package com.geerusty.steadier.blocks;

import android.content.Context;
import com.geerusty.steadier.R;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/**
 * Talks to Steadier for Blocks. Reads the cues with the widget's read-only
 * key; sends notes, cue answers and taps with the mic's voice-only key (the
 * owner's own words). Always off the main thread. Offline, nothing is lost:
 * the outbox waits and the last cues keep firing.
 */
final class BlockSync {
    private BlockSync() {}

    static String widgetKey(Context c) {
        return c.getApplicationContext().getSharedPreferences("steadier_widget", Context.MODE_PRIVATE).getString("key", null);
    }
    static String voiceKey(Context c) {
        return c.getApplicationContext().getSharedPreferences("steadier_widget", Context.MODE_PRIVATE).getString("voiceKey", null);
    }

    /** Push what's waiting (if anything, or a changed status), then read fresh cues. True when the cues are fresh. */
    static boolean sync(Context context, int timeoutMs) {
        BlockStore store = new BlockStore(context);
        boolean fresh = false;
        String voice = voiceKey(context);
        JSONObject status = store.status();
        String statusText = status == null ? "" : status.toString();
        boolean statusChanged = !statusText.equals(store.lastSentStatus());
        if (voice != null && (!store.outboxEmpty() || statusChanged)) {
            JSONObject body = store.outboxBody(status);
            String reply = request(context, "api/widget/blocks/sync", voice, body.toString(), timeoutMs);
            if (reply != null) {
                try {
                    JSONObject parsed = new JSONObject(reply);
                    store.sent(body);
                    store.markStatusSent(statusText);
                    JSONObject snap = parsed.optJSONObject("snapshot");
                    if (snap != null && snap.optInt("version") == 1) {
                        store.saveSnapshot(snap);
                        fresh = true;
                    }
                } catch (Exception ignored) {
                    // Try again next time.
                }
            }
        }
        // A tap still waiting to sync means Steadier doesn't know it yet: keep this phone's cues.
        if (!fresh && store.outboxEmpty()) {
            String key = widgetKey(context);
            if (key == null) return false;
            String reply = request(context, "api/widget/blocks", key, null, timeoutMs);
            if (reply != null) {
                try {
                    JSONObject snap = new JSONObject(reply);
                    if (snap.optInt("version") == 1) {
                        store.saveSnapshot(snap);
                        fresh = true;
                    }
                } catch (Exception ignored) {
                    // Keep the last good list.
                }
            }
        }
        return fresh;
    }

    private static String request(Context context, String path, String key, String body, int timeoutMs) {
        HttpURLConnection connection = null;
        try {
            URL url = new URL(context.getString(R.string.launchUrl) + path);
            connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(timeoutMs);
            connection.setReadTimeout(timeoutMs);
            connection.setRequestProperty("Authorization", "Bearer " + key);
            connection.setRequestProperty("Accept", "application/json");
            if (body != null) {
                connection.setRequestMethod("POST");
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                byte[] bytes = body.getBytes("UTF-8");
                connection.setFixedLengthStreamingMode(bytes.length);
                OutputStream out = connection.getOutputStream();
                out.write(bytes);
                out.close();
            }
            int status = connection.getResponseCode();
            if (status != 200) return null;
            InputStream in = connection.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int n;
            while ((n = in.read(buffer)) > 0) {
                out.write(buffer, 0, n);
                if (out.size() > 1024 * 1024) return null;
            }
            return out.toString("UTF-8");
        } catch (Exception e) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
