package com.geerusty.steadier.widget;

import android.app.Activity;
import android.app.AlertDialog;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

/**
 * Opened by Steadier's "Send to the widget" link. Stores the widget's
 * read-only key privately on this phone, after a yes.
 */
public class PairActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Uri data = getIntent() == null ? null : getIntent().getData();
        final String key = data == null ? null : data.getQueryParameter("key");
        if (key == null || !key.matches("stdr_[A-Za-z0-9_-]{40,}")) {
            Toast.makeText(this, "That widget link didn't work. Make a new one in Backups & trial.", Toast.LENGTH_LONG).show();
            finish();
            return;
        }
        new AlertDialog.Builder(this)
            .setTitle("Connect the home screen widget")
            .setMessage("The widget will show today's bookings from your Steadier account. It can read only, not change anything.")
            .setPositiveButton("Connect", (d, w) -> {
                new WidgetStore(this).saveKey(key);
                DayWidgetProvider.redraw(getApplicationContext(), System.currentTimeMillis());
                DayWidgetProvider.fetchSoon(getApplicationContext(), 1_000L);
                Toast.makeText(this, "Widget connected", Toast.LENGTH_SHORT).show();
                finish();
            })
            .setNegativeButton("Cancel", (d, w) -> finish())
            .setOnCancelListener(d -> finish())
            .show();
    }
}
