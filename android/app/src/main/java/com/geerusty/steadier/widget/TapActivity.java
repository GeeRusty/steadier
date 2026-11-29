package com.geerusty.steadier.widget;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import com.geerusty.steadier.R;

/**
 * Tapping the widget: a task opens that task in the app (/?open=task&id=…);
 * anywhere else opens Calendar › Board. Then the widget refreshes soon after.
 */
public class TapActivity extends Activity {
    static final String EXTRA_TASK = "taskId";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        String taskId = getIntent() == null ? null : getIntent().getStringExtra(EXTRA_TASK);
        String path = taskId != null && taskId.matches("[A-Za-z0-9:_-]{1,128}")
            ? "?open=task&id=" + Uri.encode(taskId)
            : "?open=board";
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(getString(R.string.launchUrl) + path));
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

    private static int flags() {
        return PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
    }

    static PendingIntent boardIntent(Context context) {
        Intent intent = new Intent(context, TapActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 1, intent, flags());
    }

    /** One per task: the data URI keeps each task's intent separate. */
    static PendingIntent taskIntent(Context context, String taskId) {
        Intent intent = new Intent(context, TapActivity.class)
            .setData(Uri.parse("steadier-widget://task/" + Uri.encode(taskId)))
            .putExtra(EXTRA_TASK, taskId)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 3, intent, flags());
    }
}
