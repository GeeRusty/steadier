package com.geerusty.steadier.widget;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import com.geerusty.steadier.R;

/** Tapping the widget: open Calendar › Board in the app, and refresh soon after. */
public class TapActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(getString(R.string.launchUrl) + "?open=board"));
        open.setPackage(getPackageName());
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            startActivity(open);
        } catch (Exception e) {
            startActivity(new Intent(Intent.ACTION_VIEW, open.getData()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
        // Changes made in the app reach the widget within a couple of minutes.
        DayWidgetProvider.fetchSoon(this, 2 * 60_000L);
        finish();
    }

    /** For list rows: each row fills this in, so it must be mutable on Android 12+. */
    static PendingIntent templateIntent(Context context) {
        Intent intent = new Intent(context, TapActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
        return PendingIntent.getActivity(context, 2, intent, flags);
    }

    static PendingIntent pendingIntent(Context context) {
        Intent intent = new Intent(context, TapActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getActivity(context, 1, intent, flags);
    }
}
