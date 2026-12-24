package com.geerusty.steadier.blocks;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;

/**
 * Opened by Steadier's Blocks page after a change on this phone
 * (steadier-widget://blocks?sync=1): picks up the new cues straight away,
 * and asks once for what cues need (notifications; Alarms & reminders on
 * Android 12). No screen of its own.
 */
public class BlockSyncActivity extends Activity {
    private static final int ASK_NOTIFY = 12;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        CueReceiver.refreshAsync(getApplicationContext());
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            && !getSharedPreferences("steadier_blocks", MODE_PRIVATE).getBoolean("askedNotify", false)) {
            getSharedPreferences("steadier_blocks", MODE_PRIVATE).edit().putBoolean("askedNotify", true).apply();
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, ASK_NOTIFY);
            return;
        }
        askAlarms();
        finish();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        CueReceiver.refreshAsync(getApplicationContext());
        askAlarms();
        finish();
    }

    private void askAlarms() {
        if (Build.VERSION.SDK_INT < 31) return;
        AlarmManager alarms = getSystemService(AlarmManager.class);
        if (alarms == null || alarms.canScheduleExactAlarms()) return;
        try {
            startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getPackageName())));
        } catch (Exception ignored) {
            // The Blocks page shows "Cues are off" with the reason.
        }
    }
}
