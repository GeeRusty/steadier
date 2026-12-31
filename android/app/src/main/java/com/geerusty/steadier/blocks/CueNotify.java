package com.geerusty.steadier.blocks;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.geerusty.steadier.R;
import org.json.JSONObject;

/**
 * Block cue notifications. Each cue has its own buzz (its own channel), so
 * you can tell them apart without looking: Start, heads-up, Stop, time left,
 * Gentle (buzz only), an alternate buzz when cues vary, and a quiet channel
 * for the countdown and the way back.
 */
final class CueNotify {
    private CueNotify() {}

    // Android fixes a channel's sound for good, so the soft chimes (v14) are new channels.
    static final String CH_START = "blocks_start_chime";
    static final String CH_FIVE = "five_minutes";
    static final String CH_HEADSUP = "blocks_headsup";
    static final String CH_STOP = "blocks_end_chime";
    static final String CH_TIMELEFT = "blocks_timeleft";
    static final String CH_GENTLE = "blocks_gentle";
    static final String CH_ALT = "blocks_alt";
    static final String CH_QUIET = "blocks_quiet";
    static final String CH_TOUGH = "blocks_tough";
    static final String CH_DAY = "blocks_day";
    static final String CH_DONE = "blocks_done_chime";
    static final String KEY_TYPED = "typed";

    static final String ACT_OK = "com.geerusty.steadier.blocks.OK";
    static final String ACT_MORE = "com.geerusty.steadier.blocks.MORE";
    static final String ACT_SKIP = "com.geerusty.steadier.blocks.SKIP";
    static final String ACT_TYPED = "com.geerusty.steadier.blocks.TYPED";
    static final String ACT_KEEP = "com.geerusty.steadier.blocks.KEEP";
    static final String ACT_FINISHED = "com.geerusty.steadier.blocks.FINISHED";
    static final String ACT_STOPNOW = "com.geerusty.steadier.blocks.STOPNOW";
    static final String ACT_REPLAY = "com.geerusty.steadier.blocks.REPLAY";
    static final String ACT_UNDO_SLIDE = "com.geerusty.steadier.blocks.UNDO_SLIDE";
    static final String ACT_DONE = "com.geerusty.steadier.blocks.DONE";
    static final String ACT_FIVE_STOP = "com.geerusty.steadier.blocks.FIVE_STOP";

    static int blockId(String blockId) { return ("block:" + blockId).hashCode(); }
    static int sideId(String blockId) { return ("side:" + blockId).hashCode(); }
    static final int CUES_OFF_ID = 7301;
    static final int SLIDE_ID = 7302;
    static final int FIVE_ID = 7303;

    static boolean notificationsAllowed(Context c) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        return nm == null || Build.VERSION.SDK_INT < 24 || nm.areNotificationsEnabled();
    }

    static void ensureChannels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        if (nm.getNotificationChannel(CH_DAY) == null) {
            // Default importance so it shows on the lock screen, but no sound and no buzz.
            nm.createNotificationChannel(channel(CH_DAY, "Block day card", "Now, next and the rest of today on the lock screen. Silent.", NotificationManager.IMPORTANCE_DEFAULT, null, null, null));
        }
        if (nm.getNotificationChannel(CH_DONE) == null) {
            Uri chime = raw(c, "done_chime");
            AudioAttributes event = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
            nm.createNotificationChannel(channel(CH_DONE, "Block done", "The chime and your reward when you tap Done.", NotificationManager.IMPORTANCE_HIGH, chime, event, new long[] {0, 60, 90, 60}));
        }
        if (nm.getNotificationChannel(CH_START) == null) {
            AudioAttributes event = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
            nm.createNotificationChannel(channel(CH_START, "Block start", "A soft rising chime, with the note from last time.", NotificationManager.IMPORTANCE_HIGH, raw(c, "block_start"), event, new long[] {0, 400, 150, 400}));
            nm.createNotificationChannel(channel(CH_STOP, "Block end", "A soft falling chime: where are you up to?", NotificationManager.IMPORTANCE_HIGH, raw(c, "block_end"), event, new long[] {0, 700, 200, 700}));
            nm.createNotificationChannel(channel(CH_FIVE, "Just 5 min", "One gentle sound when the 5 minutes are up.", NotificationManager.IMPORTANCE_HIGH, raw(c, "five_end"), event, new long[] {0, 120}));
            // The ones with the phone's own notification sound.
            nm.deleteNotificationChannel("blocks_start");
            nm.deleteNotificationChannel("blocks_stop");
            nm.deleteNotificationChannel("blocks_done");
        }
        if (nm.getNotificationChannel(CH_TOUGH) != null) return;
        Uri sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        AudioAttributes attrs = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
        nm.createNotificationChannel(channel(CH_HEADSUP, "Block heads-up", "Minutes left before a block ends.", NotificationManager.IMPORTANCE_HIGH, sound, attrs, new long[] {0, 150, 100, 150, 100, 150}));
        nm.createNotificationChannel(channel(CH_TIMELEFT, "Block time left", "Time left in a block, when you've switched it on.", NotificationManager.IMPORTANCE_DEFAULT, null, null, new long[] {0, 120}));
        nm.createNotificationChannel(channel(CH_GENTLE, "Block cues (gentle)", "A buzz and a notification, no sound.", NotificationManager.IMPORTANCE_HIGH, null, null, new long[] {0, 250, 150, 250}));
        nm.createNotificationChannel(channel(CH_ALT, "Block cues (varied)", "The alternate buzz when a block varies its cues.", NotificationManager.IMPORTANCE_HIGH, sound, attrs, new long[] {0, 100, 80, 100, 80, 400}));
        nm.createNotificationChannel(channel(CH_QUIET, "Block countdown", "The lock-screen countdown and the way back. Silent.", NotificationManager.IMPORTANCE_LOW, null, null, null));
        AudioAttributes alarm = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
        nm.createNotificationChannel(channel(CH_TOUGH, "Block alarms (tough)", "Full-screen block alarms that keep going until you do the job.", NotificationManager.IMPORTANCE_HIGH, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), alarm, new long[] {0, 800, 300, 800}));
    }

    /** By name: the numbers change when a sound is added, and a channel keeps its address for good. */
    private static Uri raw(Context c, String name) {
        return Uri.parse("android.resource://" + c.getPackageName() + "/raw/" + name);
    }

    private static NotificationChannel channel(String id, String name, String desc, int importance, Uri sound, AudioAttributes attrs, long[] vibration) {
        NotificationChannel ch = new NotificationChannel(id, name, importance);
        ch.setDescription(desc);
        ch.setSound(sound, attrs);
        if (vibration != null) {
            ch.enableVibration(true);
            ch.setVibrationPattern(vibration);
        } else {
            ch.enableVibration(false);
        }
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        return ch;
    }

    /** The channel for a cue: its kind, unless Gentle, varied, or joined to a task's own reminder. */
    static String channelFor(JSONObject cue, String kind) {
        if (cue.optString("joined", "").length() > 0 && !cue.isNull("joined")) return CH_QUIET;
        // A booking marked quiet is on: it shows, with no sound and no buzz.
        if (cue.optBoolean("silent")) return CH_QUIET;
        String strength = cue.optString("strength", "normal");
        if ("tough".equals(strength) && ("start".equals(kind) || "stop".equals(kind))) return CH_TOUGH;
        if ("gentle".equals(strength)) return "time-left".equals(kind) ? CH_TIMELEFT : CH_GENTLE;
        // Its chime is switched off in Steadier: a buzz, no sound.
        if (!cue.optBoolean("sound", true)) return CH_GENTLE;
        if (cue.optBoolean("alt") && "heads-up".equals(kind)) return CH_ALT;
        switch (kind) {
            case "start": return CH_START;
            case "heads-up": return CH_HEADSUP;
            case "stop": return CH_STOP;
            case "five": return CH_FIVE;
            default: return CH_TIMELEFT;
        }
    }

    static Notification.Builder builder(Context c, String channel) {
        ensureChannels(c);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, channel) : new Notification.Builder(c);
        if (Build.VERSION.SDK_INT < 26) {
            if (CH_QUIET.equals(channel)) b.setPriority(Notification.PRIORITY_LOW);
            else if (CH_DAY.equals(channel)) b.setPriority(Notification.PRIORITY_DEFAULT);
            else b.setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        }
        return b.setSmallIcon(R.drawable.ic_block).setCategory(Notification.CATEGORY_REMINDER).setVisibility(Notification.VISIBILITY_PUBLIC);
    }

    static PendingIntent openBlocks(Context c) {
        String url = c.getString(R.string.launchUrl) + "?open=blocks";
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(c.getPackageName()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getActivity(c, 7310, open, flags);
    }

    static PendingIntent action(Context c, String action, JSONObject cue) {
        Intent i = new Intent(c, CueReceiver.class).setAction(action)
            .putExtra("cue", cue.optString("id")).putExtra("block", cue.optString("blockId")).putExtra("date", cue.optString("date"));
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getBroadcast(c, CueScheduler.code(action + "|" + cue.optString("id")), i, flags);
    }

    static PendingIntent activity(Context c, Class<?> cls, String mode, JSONObject cue) {
        Intent i = new Intent(c, cls).putExtra("mode", mode)
            .putExtra("cue", cue.optString("id")).putExtra("block", cue.optString("blockId")).putExtra("date", cue.optString("date"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getActivity(c, CueScheduler.code(cls.getSimpleName() + mode + "|" + cue.optString("id")), i, flags);
    }

    static Notification.Action act(String label, PendingIntent pi) {
        return new Notification.Action.Builder(null, label, pi).build();
    }

    private static String withJoined(JSONObject cue, String text) {
        String joined = cue.isNull("joined") ? "" : cue.optString("joined", "");
        return joined.isEmpty() ? text : text + " Also now: " + joined + ".";
    }

    /** Start: the cue, with last time's note. Gone at the block's end. */
    static Notification start(Context c, JSONObject cue, String text, boolean alert) {
        String name = cue.optString("title");
        long end = cue.optLong("endAt");
        Notification.Builder b = builder(c, alert ? channelFor(cue, "start") : CH_QUIET)
            .setContentTitle(name + " · till " + BlockStore.clock(end))
            .setContentText(withJoined(cue, text))
            .setStyle(new Notification.BigTextStyle().bigText(withJoined(cue, text)))
            .setOnlyAlertOnce(!alert)
            .setContentIntent(openBlocks(c))
            .addAction(act("Play again", action(c, ACT_REPLAY, cue)))
            .addAction(act("Slide the rest", activity(c, SlideActivity.class, "slide", cue)))
            .addAction(act("Stop now", action(c, ACT_STOPNOW, cue)));
        // The day card carries the countdown; this card is the cue and last time's note.
        if (end > System.currentTimeMillis() && Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(Math.max(60_000L, end - System.currentTimeMillis() + 60_000L));
        return b.build();
    }

    static Notification headsUp(Context c, JSONObject cue) {
        Notification.Builder b = builder(c, channelFor(cue, "heads-up"))
            .setContentTitle(cue.optString("title"))
            .setContentText(withJoined(cue, cue.optString("text")))
            .setStyle(new Notification.BigTextStyle().bigText(withJoined(cue, cue.optString("text"))))
            .setAutoCancel(true)
            .setContentIntent(openBlocks(c))
            .addAction(act("OK", action(c, ACT_OK, cue)))
            .addAction(act("10 more", action(c, ACT_MORE, cue)));
        if (Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(12 * 60_000L);
        return b.build();
    }

    /** Just 5 min is up: Continue (opens Steadier and starts the focus timer) or Stop. Nothing else. */
    static Notification five(Context c, JSONObject cue) {
        Intent go = new Intent(Intent.ACTION_VIEW, Uri.parse(c.getString(R.string.launchUrl) + "?open=five")).setPackage(c.getPackageName()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(c.getString(R.string.launchUrl))).setPackage(c.getPackageName()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return builder(c, channelFor(cue, "five"))
            .setContentTitle(cue.optString("title"))
            .setContentText(cue.optString("text"))
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(c, 7313, open, flags))
            .addAction(act("Continue", PendingIntent.getActivity(c, 7314, go, flags)))
            .addAction(act("Stop", action(c, ACT_FIVE_STOP, cue)))
            .build();
    }

    static Notification timeLeft(Context c, JSONObject cue) {
        Notification.Builder b = builder(c, channelFor(cue, "time-left"))
            .setContentTitle(cue.optString("title"))
            .setContentText(cue.optString("text"))
            .setAutoCancel(true)
            .setContentIntent(openBlocks(c));
        if (Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(10 * 60_000L);
        return b.build();
    }

    /** Stop and think: Say it (one tap), Type it (right in the notification), Skip (asks nothing further). */
    static Notification.Action typeIt(Context c, JSONObject cue) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
        Intent typed = new Intent(c, CueReceiver.class).setAction(ACT_TYPED)
            .putExtra("cue", cue.optString("id")).putExtra("block", cue.optString("blockId")).putExtra("date", cue.optString("date"));
        PendingIntent typedPi = PendingIntent.getBroadcast(c, CueScheduler.code("typed|" + cue.optString("id")), typed, flags);
        return new Notification.Action.Builder(null, "Type it", typedPi)
            .addRemoteInput(new RemoteInput.Builder(KEY_TYPED).setLabel("Where are you up to?").build())
            .build();
    }

    /** Stop and think: Done (chime and reward, then the note), Say it (one tap), Skip (asks nothing further). Type it is on the Done card and the Say it screen. */
    static Notification stop(Context c, JSONObject cue, boolean again, boolean alert) {
        String text = withJoined(cue, cue.optString("text"));
        Notification.Builder b = builder(c, alert ? channelFor(cue, "stop") : CH_QUIET)
            .setContentTitle(again ? cue.optString("title") + " · still there?" : cue.optString("title"))
            .setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setAutoCancel(false)
            .setOnlyAlertOnce(!alert)
            .setContentIntent(activity(c, NoteActivity.class, "say", cue))
            .addAction(act("Done ✓", action(c, ACT_DONE, cue)))
            .addAction(act("Say it", activity(c, NoteActivity.class, "say", cue)))
            .addAction(act("Skip", action(c, ACT_SKIP, cue)));
        if ("tough".equals(cue.optString("strength")) && alert) addFullScreen(c, b, cue, "stop");
        return b.build();
    }

    /** After the one repeat: silent, on the lock screen, until the next block starts. */
    static Notification wayBack(Context c, JSONObject cue) {
        String name = cue.optString("title").replace(" · finished", "");
        return builder(c, CH_QUIET)
            .setContentTitle("Way back · " + name)
            .setContentText("Slide the rest, keep going, or call it finished.")
            .setOngoing(false)
            .setAutoCancel(false)
            .setContentIntent(openBlocks(c))
            .addAction(act("Slide the rest", activity(c, SlideActivity.class, "slide", cue)))
            .addAction(act("Keep going", action(c, ACT_KEEP, cue)))
            .addAction(act("Done ✓", action(c, ACT_DONE, cue)))
            .build();
    }

    /** Done: the chime, what you did, your reward; then where you're up to. */
    static Notification done(Context c, JSONObject cue, String name, int minutes, String reward) {
        String time = BlockStore.doneText(name, minutes, null).replace(name + " done. ", "");
        StringBuilder big = new StringBuilder(time);
        if (reward != null) big.append("\nYour reward: ").append(reward);
        big.append("\nWhere are you up to?");
        return builder(c, CH_DONE)
            .setContentTitle("✓ " + name + " done")
            .setContentText(reward != null ? "Your reward: " + reward : time)
            .setStyle(new Notification.BigTextStyle().bigText(big.toString()))
            .setAutoCancel(false)
            .setOnlyAlertOnce(true)
            .setContentIntent(activity(c, NoteActivity.class, "say", cue))
            .addAction(act("Say it", activity(c, NoteActivity.class, "say", cue)))
            .addAction(typeIt(c, cue))
            .addAction(act("Skip", action(c, ACT_SKIP, cue)))
            .build();
    }

    static void addFullScreen(Context c, Notification.Builder b, JSONObject cue, String job) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        // Android 14+: full screen needs its own permission; without it Tough is a normal alarm.
        if (Build.VERSION.SDK_INT >= 34 && (nm == null || !nm.canUseFullScreenIntent())) return;
        b.setFullScreenIntent(activity(c, ToughActivity.class, job, cue), true).setCategory(Notification.CATEGORY_ALARM);
    }

    static void notify(Context c, int id, Notification n) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm != null) {
            try {
                nm.notify(id, n);
            } catch (SecurityException ignored) {
                // Notifications switched off: the Blocks screen says so.
            }
        }
    }

    static void cancel(Context c, int id) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm != null) nm.cancel(id);
    }

    static void plain(Context c, int id, String title, String text, Notification.Action extra) {
        Notification.Builder b = builder(c, CH_QUIET).setContentTitle(title).setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text)).setAutoCancel(true).setContentIntent(openBlocks(c));
        if (extra != null) b.addAction(extra);
        if (Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(10 * 60_000L);
        notify(c, id, b.build());
    }

    static void cuesOff(Context c) {
        Intent settings = Build.VERSION.SDK_INT >= 31
            ? new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + c.getPackageName()))
            : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + c.getPackageName()));
        settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(c, 7311, settings, flags);
        notify(c, CUES_OFF_ID, builder(c, CH_QUIET)
            .setContentTitle("Block cues are off")
            .setContentText("Allow Alarms & reminders for Steadier to turn them back on.")
            .setContentIntent(pi).setAutoCancel(true).build());
    }

    static void clearCuesOff(Context c) { cancel(c, CUES_OFF_ID); }

    static Notification.Action undoSlide(Context c, int shift) {
        Intent i = new Intent(c, CueReceiver.class).setAction(ACT_UNDO_SLIDE).putExtra("shift", shift);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return act("Undo", PendingIntent.getBroadcast(c, 7312, i, flags));
    }
}
