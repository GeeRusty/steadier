package com.geerusty.steadier.widget;

import android.app.Activity;
import android.app.AlertDialog;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

/**
 * Opened by Steadier's "Send to the widget" link. Stores the widget's
 * read-only key, and the mic's voice-only key, privately on this phone, after a yes.
 */
public class PairActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Uri data = getIntent() == null ? null : getIntent().getData();
        final String key = data == null ? null : data.getQueryParameter("key");
        String voice = data == null ? null : data.getQueryParameter("voice");
        final String voiceKey = voice != null && voice.matches("stdr_[A-Za-z0-9_-]{40,}") ? voice : null;
        if (key == null || !key.matches("stdr_[A-Za-z0-9_-]{40,}")) {
            Toast.makeText(this, "That widget link didn't work. Make a new one in Backups & trial.", Toast.LENGTH_LONG).show();
            finish();
            return;
        }
        new AlertDialog.Builder(this)
            .setTitle("Connect the home screen widget")
            .setMessage(voiceKey == null
                ? "The widget will show your bookings from your Steadier account. It can read only, not change anything."
                : "The widget will show your bookings from your Steadier account. Its mic can add or change things only after you say or tap yes.")
            .setPositiveButton("Connect", (d, w) -> {
                new WidgetStore(this).saveKeys(key, voiceKey);
                DayWidgetProvider.redraw(getApplicationContext(), System.currentTimeMillis());
                DayWidgetProvider.fetchSoon(getApplicationContext(), 1_000L);
                // Blocks: start picking up cues with this key.
                com.geerusty.steadier.blocks.CueReceiver.refreshAsync(getApplicationContext());
                Toast.makeText(this, "Widget connected", Toast.LENGTH_SHORT).show();
                finish();
            })
            .setNegativeButton("Cancel", (d, w) -> finish())
            .setOnCancelListener(d -> finish())
            .show();
    }
}
