package com.geerusty.steadier.widget;

import android.content.Context;
import com.geerusty.steadier.R;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Reads today's picture from the server with the widget's key. Read only. */
final class WidgetFetcher {
    private WidgetFetcher() {}

    /** Returns true when the picture was updated. Runs off the main thread. */
    static boolean fetch(Context context) {
        WidgetStore store = new WidgetStore(context);
        String key = store.key();
        if (key == null) return false;
        long now = System.currentTimeMillis();
        store.markTried(now);
        HttpURLConnection connection = null;
        try {
            URL url = new URL(context.getString(R.string.launchUrl) + "api/widget/today");
            connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(8000);
            connection.setRequestProperty("Authorization", "Bearer " + key);
            connection.setRequestProperty("Accept", "application/json");
            int status = connection.getResponseCode();
            if (status == 401) {
                store.markReconnect();
                return false;
            }
            if (status != 200) return false;
            InputStream in = connection.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int n;
            while ((n = in.read(buffer)) > 0) {
                out.write(buffer, 0, n);
                if (out.size() > 512 * 1024) return false;
            }
            String body = out.toString("UTF-8");
            new org.json.JSONObject(body); // must parse before it replaces the last good one
            store.saveSnapshot(body, now);
            return true;
        } catch (Exception e) {
            return false;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
