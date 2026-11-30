package com.geerusty.steadier.places;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import com.geerusty.steadier.R;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;

/**
 * Opened from Near me › With Steadier closed (steadier-widget://location?on=1
 * or ?off=1). Asks for location all the time and notifications, starts or
 * stops watching places, then goes back to Steadier with the outcome.
 */
public class LocationSetupActivity extends Activity {
    private static final int ASK_FOREGROUND = 1;
    private static final int ASK_BACKGROUND = 2;
    private static final int ASK_NOTIFY = 3;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Uri data = getIntent() == null ? null : getIntent().getData();
        if (data != null && data.getQueryParameter("off") != null) {
            PlaceWatch.stop(getApplicationContext());
            back("off");
            return;
        }
        if (PlaceWatch.widgetKey(this) == null) {
            back("nokey");
            return;
        }
        if (GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(this) != ConnectionResult.SUCCESS) {
            back("noplay");
            return;
        }
        new AlertDialog.Builder(this)
            .setTitle("Place reminders with Steadier closed")
            .setMessage("Your phone will watch your saved places and show a notice when you arrive or leave, "
                + "even with Steadier closed.\n\nAndroid will ask for location. Choose \"Allow all the time\" "
                + "(and Precise). Your position stays on this phone; Steadier never receives it.")
            .setPositiveButton("Continue", (d, w) -> askForeground())
            .setNegativeButton("Not now", (d, w) -> back("denied"))
            .setOnCancelListener(d -> back("denied"))
            .show();
    }

    private boolean granted(String permission) {
        return Build.VERSION.SDK_INT < 23 || checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    private void askForeground() {
        if (granted(Manifest.permission.ACCESS_FINE_LOCATION)) {
            askBackground();
            return;
        }
        String[] ask = Build.VERSION.SDK_INT == 29
            ? new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_BACKGROUND_LOCATION}
            : new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION};
        requestPermissions(ask, ASK_FOREGROUND);
    }

    private void askBackground() {
        if (Build.VERSION.SDK_INT < 29 || granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION)) {
            askNotify();
            return;
        }
        if (Build.VERSION.SDK_INT == 29) {
            requestPermissions(new String[] {Manifest.permission.ACCESS_BACKGROUND_LOCATION}, ASK_BACKGROUND);
            return;
        }
        // Android 11+ shows this choice on its own settings page.
        new AlertDialog.Builder(this)
            .setTitle("One more step")
            .setMessage("On the next screen, choose \"Allow all the time\", then come back.")
            .setPositiveButton("Open", (d, w) ->
                requestPermissions(new String[] {Manifest.permission.ACCESS_BACKGROUND_LOCATION}, ASK_BACKGROUND))
            .setNegativeButton("Not now", (d, w) -> back("denied"))
            .setOnCancelListener(d -> back("denied"))
            .show();
    }

    private void askNotify() {
        if (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS)) {
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, ASK_NOTIFY);
            return;
        }
        start();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == ASK_FOREGROUND) {
            if (granted(Manifest.permission.ACCESS_FINE_LOCATION)) askBackground();
            else back("denied");
        } else if (code == ASK_BACKGROUND) {
            if (granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION)) askNotify();
            else back("denied");
        } else if (code == ASK_NOTIFY) {
            start(); // works without; the notice just won't show until allowed
        }
    }

    private void start() {
        final android.content.Context app = getApplicationContext();
        new PlaceStore(app).setOn(true);
        PlaceWatch.ensureChannel(app);
        new Thread(() -> {
            int got = PlaceWatch.fetch(app);
            if (got < 0) {
                PlaceWatch.stop(app);
                runOnUiThread(() -> back("nokey"));
                return;
            }
            PlaceWatch.register(app, true);
            PlaceWatch.scheduleRefresh(app);
            runOnUiThread(() -> back("on"));
        }).start();
    }

    private void back(String outcome) {
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(getString(R.string.launchUrl) + "?background=" + outcome));
        open.setPackage(getPackageName());
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            startActivity(open);
        } catch (Exception e) {
            // Steadier itself is missing; nothing more to do.
        }
        finish();
    }
}
