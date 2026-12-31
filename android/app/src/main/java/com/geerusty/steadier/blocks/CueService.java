package com.geerusty.steadier.blocks;

import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Runs one cue: posts its notification and, when the cue is spoken, says it
 * in the phone's own voice (no internet needed). An exact alarm may start a
 * short foreground service; that's how speech works with Steadier closed.
 * It stops itself as soon as the line has been said.
 */
public class CueService extends Service {
    static final String EXTRA_JOB = "job";
    static final String JOB_FIRE = "fire";
    static final String JOB_EARLY = "early";
    static final String JOB_REPLAY = "replay";
    static final String JOB_REPEAT = "repeat";
    static final String JOB_WAYBACK = "wayback";
    static final String JOB_STOPNOW = "stopnow";
    static final String JOB_DONE = "done";
    private static final long LATE_LIMIT_MS = 10 * 60_000L;

    private final Handler main = new Handler(Looper.getMainLooper());
    private TextToSpeech tts;
    private int running;

    static void start(Context context, String job, String cueId, String blockId, String date) {
        Intent i = new Intent(context, CueService.class).putExtra(EXTRA_JOB, job).putExtra("cue", cueId).putExtra("block", blockId).putExtra("date", date);
        try {
            if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(i);
            else context.startService(i);
        } catch (Exception e) {
            // Android refused a foreground start: the cue still shows, without speech.
            new Thread(() -> runSilently(context.getApplicationContext(), job, cueId, blockId, date)).start();
        }
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        running++;
        String job = intent == null ? null : intent.getStringExtra(EXTRA_JOB);
        String cueId = intent == null ? null : intent.getStringExtra("cue");
        String blockId = intent == null ? null : intent.getStringExtra("block");
        String date = intent == null ? null : intent.getStringExtra("date");
        Outcome out = decide(this, job, cueId, blockId, date, System.currentTimeMillis());
        // Foreground straight away, showing the cue itself.
        Notification shown = out == null ? CueNotify.builder(this, CueNotify.CH_QUIET).setContentTitle("Steadier").build() : out.notification;
        int id = out == null ? 7399 : out.id;
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(id, shown, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE);
            else startForeground(id, shown);
        } catch (Exception e) {
            if (out != null) CueNotify.notify(this, out.id, out.notification);
        }
        if (out == null || out.speech == null) {
            if (out != null && out.pushAfter) CueReceiver.pushAsync(getApplicationContext());
            finishOne(out == null, out == null ? 0 : out.id);
            return START_NOT_STICKY;
        }
        final Outcome o = out;
        new Thread(() -> {
            // A quick look for a running focus timer (its own spoken checks win) and a moved or deleted block.
            BlockSync.sync(getApplicationContext(), 2500);
            JSONObject snap = new BlockStore(this).snapshot();
            boolean focus = snap != null && snap.optBoolean("focusRunning");
            JSONObject fresh = o.cueId == null ? null : BlockStore.findCue(snap, o.cueId);
            boolean gone = o.checkMoved && (fresh == null || Math.abs(fresh.optLong("at") - o.cueAt) > 2 * 60_000L);
            main.post(() -> {
                if (gone) {
                    CueNotify.cancel(this, o.id);
                    finishOne(true, o.id);
                    CueReceiver.refreshAsync(getApplicationContext());
                } else if (focus || !maySpeak(o.tough)) {
                    finishOne(false, o.id);
                } else {
                    speak(o.speech, o.tough, o.id);
                }
            });
        }).start();
        return START_NOT_STICKY;
    }

    @Override
    public void onTimeout(int startId) {
        // Short services get about 3 minutes; a cue never needs that long.
        stopSelf();
    }

    private void finishOne(boolean remove, int id) {
        running--;
        if (running > 0) return;
        if (Build.VERSION.SDK_INT >= 24) stopForeground(remove ? STOP_FOREGROUND_REMOVE : STOP_FOREGROUND_DETACH);
        else stopForeground(remove);
        if (tts != null) {
            tts.shutdown();
            tts = null;
        }
        stopSelf();
    }

    /** Follow the ringer: silent or vibrate means no speech, unless the block uses Tough. */
    private boolean mayspeakRinger() {
        AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
        return am == null || am.getRingerMode() == AudioManager.RINGER_MODE_NORMAL;
    }
    private boolean maySpeak(boolean tough) { return tough || mayspeakRinger(); }

    private void speak(String text, boolean tough, int id) {
        final String utterance = "cue" + System.nanoTime();
        tts = new TextToSpeech(getApplicationContext(), status -> {
            if (status != TextToSpeech.SUCCESS || tts == null) {
                main.post(() -> finishOne(false, id));
                return;
            }
            tts.setLanguage(new Locale("en", "AU"));
            tts.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(tough ? AudioAttributes.USAGE_ALARM : AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String u) {}
                @Override public void onDone(String u) { main.post(() -> finishOne(false, id)); }
                @Override public void onError(String u) { main.post(() -> finishOne(false, id)); }
            });
            // Let the notification sound finish first.
            main.postDelayed(() -> {
                if (tts != null) tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, utterance);
            }, 900);
        });
        // Never hang on: stop after 45 seconds whatever happens.
        main.postDelayed(() -> { if (running > 0) { running = 1; finishOne(false, id); } }, 45_000);
    }

    // ------------------------------------------------------------------

    /** What a job shows and says. Null = nothing to do (moved, deleted, already fired). */
    static final class Outcome {
        int id;
        Notification notification;
        String speech;
        boolean tough;
        String cueId;
        long cueAt;
        boolean checkMoved;
        /** Nothing to say, but something to send (Done). */
        boolean pushAfter;
    }

    private static void runSilently(Context c, String job, String cueId, String blockId, String date) {
        Outcome out = decide(c, job, cueId, blockId, date, System.currentTimeMillis());
        if (out != null) CueNotify.notify(c, out.id, out.notification);
        if (out != null && out.pushAfter) CueReceiver.pushAsync(c);
    }

    static Outcome decide(Context c, String job, String cueId, String blockId, String date, long now) {
        BlockStore store = new BlockStore(c);
        JSONObject snap = store.snapshot();
        if (JOB_STOPNOW.equals(job)) return stopNow(c, store, snap, blockId, date, now);
        if (JOB_DONE.equals(job)) return done(c, store, snap, blockId, date, now);
        if (cueId == null) return null;
        JSONObject cue = BlockStore.findCue(snap, cueId);
        if (cue == null && (JOB_REPEAT.equals(job) || JOB_WAYBACK.equals(job))) cue = store.awaitingCue(BlockStore.blockOfCue(cueId));
        if (cue == null) return null;
        String kind = cue.optString("kind");
        boolean tough = "tough".equals(cue.optString("strength"));
        boolean spoken = cue.optBoolean("spoken", true) && (cue.isNull("joined") || cue.optString("joined", "").isEmpty());
        Outcome o = new Outcome();
        o.cueId = cueId;
        o.cueAt = cue.optLong("at");
        o.tough = tough;
        String bid = cue.optString("blockId");

        if (JOB_REPLAY.equals(job)) {
            String text = startText(store, snap, cue);
            o.id = CueNotify.blockId(bid);
            o.notification = CueNotify.start(c, cue, text, false);
            o.speech = text;
            return o;
        }
        if (JOB_REPEAT.equals(job)) {
            if (!cueId.equals(store.awaitingStop(bid))) return null;
            o.id = CueNotify.blockId(bid);
            o.notification = CueNotify.stop(c, cue, true, true);
            o.speech = spoken ? cue.optString("text") : null;
            CueScheduler.at(c, now + CueReceiver.REPEAT_MS, CueScheduler.fireIntent(c, CueScheduler.ACTION_WAYBACK, cueId), false);
            return o;
        }
        if (JOB_WAYBACK.equals(job)) {
            if (!cueId.equals(store.awaitingStop(bid))) return null;
            store.cueEvent(cue, "way-back", now, "none");
            o.id = CueNotify.blockId(bid);
            o.notification = CueNotify.wayBack(c, cue);
            return o;
        }
        // FIRE or EARLY
        if (store.firedAlready(cueId)) return null;
        if (JOB_FIRE.equals(job) && Math.abs(now - o.cueAt) > LATE_LIMIT_MS) {
            store.markFired(cueId); // far too late (phone was off): drop it rather than cue at the wrong moment
            return null;
        }
        store.markFired(cueId);
        CueScheduler.cancel(c, CueScheduler.ACTION_FIRE, cueId);
        if ("five".equals(kind)) {
            // Not a block: no record is kept.
            o.id = CueNotify.FIVE_ID;
            o.notification = CueNotify.five(c, cue);
            return o;
        }
        store.cueEvent(cue, kind, now, "none");
        o.checkMoved = JOB_FIRE.equals(job);
        switch (kind) {
            case "start": {
                clearWaitingStops(c, store, snap);
                String text = startText(store, snap, cue);
                o.id = CueNotify.blockId(bid);
                o.notification = CueNotify.start(c, cue, text, true);
                if (tough) {
                    // Tough start: full screen until you tap I'm starting.
                    Notification.Builder b = CueNotify.builder(c, CueNotify.CH_TOUGH).setContentTitle(cue.optString("title")).setContentText(text).setOngoing(true);
                    CueNotify.addFullScreen(c, b, cue, "start");
                    CueNotify.notify(c, CueNotify.sideId(bid), b.build());
                }
                o.speech = spoken ? text : null;
                return o;
            }
            case "heads-up":
                o.id = CueNotify.sideId(bid);
                o.notification = CueNotify.headsUp(c, cue);
                o.speech = spoken ? cue.optString("text") : null;
                return o;
            case "time-left":
                o.id = CueNotify.sideId(bid);
                o.notification = CueNotify.timeLeft(c, cue);
                o.speech = spoken ? cue.optString("text") : null;
                return o;
            case "stop":
                CueNotify.cancel(c, CueNotify.sideId(bid));
                store.setAwaitingStop(bid, cueId, cue);
                CueScheduler.at(c, now + CueReceiver.REPEAT_MS, CueScheduler.fireIntent(c, CueScheduler.ACTION_REPEAT, cueId), false);
                o.id = CueNotify.blockId(bid);
                o.notification = CueNotify.stop(c, cue, false, true);
                o.speech = spoken ? cue.optString("text") : null;
                return o;
            default:
                return null;
        }
    }

    /** "Starting Work. Last time: finished the first coat." The last note saved for that block. */
    static String startText(BlockStore store, JSONObject snap, JSONObject cue) {
        String name = BlockStore.blockName(snap, cue.optString("blockId"));
        String note = store.lastNote(snap, cue.optString("blockId"));
        return note == null || note.trim().isEmpty() ? "Starting " + name + "." : "Starting " + name + ". Last time: " + note.trim();
    }

    /** A Start clears every Stop still waiting (its repeat, its way back). */
    static void clearWaitingStops(Context c, BlockStore store, JSONObject snap) {
        JSONArray blocks = snap == null ? null : snap.optJSONArray("blocks");
        if (blocks == null) return;
        for (int i = 0; i < blocks.length(); i++) {
            JSONObject b = blocks.optJSONObject(i);
            if (b == null) continue;
            String bid = b.optString("id");
            String waiting = store.awaitingStop(bid);
            if (waiting == null) continue;
            store.setAwaitingStop(bid, null, null);
            CueScheduler.cancel(c, CueScheduler.ACTION_REPEAT, waiting);
            CueScheduler.cancel(c, CueScheduler.ACTION_WAYBACK, waiting);
            CueNotify.cancel(c, CueNotify.blockId(bid));
        }
    }

    /**
     * Done, tapped by you (Stop, way back or the day card): a running block
     * ends now, any waiting Stop is answered, and you hear the chime, what you
     * did and your reward. Then it asks where you're up to.
     */
    private static Outcome done(Context c, BlockStore store, JSONObject snap, String blockId, String date, long now) {
        if (blockId == null || date == null) return null;
        String key = "done:" + blockId + ":" + date;
        if (store.firedAlready(key)) return null;
        store.markFired(key);
        DayCard.Slot slot = null;
        for (DayCard.Slot s : DayCard.today(snap, now)) if (blockId.equals(s.blockId) && date.equals(s.date)) slot = s;
        int minutes = slot == null ? 1 : (int) Math.max(1, Math.round((Math.min(now, slot.end) - slot.start) / 60_000.0));
        store.action("done", date, blockId, null, BlockStore.adelaideMinute(now));
        if (slot != null && now < slot.end) CueScheduler.endLocal(c, blockId, date, now);
        String waitingId = store.awaitingStop(blockId);
        JSONObject waiting = store.awaitingCue(blockId);
        store.setAwaitingStop(blockId, null, null);
        if (waitingId != null) {
            CueScheduler.cancel(c, CueScheduler.ACTION_REPEAT, waitingId);
            CueScheduler.cancel(c, CueScheduler.ACTION_WAYBACK, waitingId);
        }
        if (waiting != null) store.cueEvent(waiting, "stop", 0, "answered");
        CueNotify.cancel(c, CueNotify.sideId(blockId));
        CueScheduler.reschedule(c);

        String name = BlockStore.blockName(snap, blockId);
        String reward = BlockStore.blockReward(snap, blockId);
        JSONObject cue;
        try {
            JSONObject stop = BlockStore.findCue(snap, blockId + ":" + date + ":stop");
            cue = waiting != null ? new JSONObject(waiting.toString()) : stop != null ? new JSONObject(stop.toString()) : new JSONObject()
                .put("id", blockId + ":" + date + ":stop").put("blockId", blockId).put("date", date).put("kind", "stop")
                .put("title", name + " · finished").put("strength", "normal").put("spoken", true).put("joined", JSONObject.NULL);
        } catch (Exception e) {
            return null;
        }
        Outcome o = new Outcome();
        o.cueId = null;
        o.id = CueNotify.blockId(blockId);
        o.notification = CueNotify.done(c, cue, name, minutes, reward);
        o.speech = BlockStore.blockSpoken(snap, blockId) ? BlockStore.doneText(name, minutes, reward) : null;
        o.tough = false;
        o.pushAfter = true;
        return o;
    }

    /** Stop now on the lock screen: the block ends now and the same think prompt shows. */
    private static Outcome stopNow(Context c, BlockStore store, JSONObject snap, String blockId, String date, long now) {
        if (blockId == null || date == null) return null;
        JSONObject stop = BlockStore.findCue(snap, blockId + ":" + date + ":stop");
        JSONObject cue;
        try {
            cue = stop != null ? new JSONObject(stop.toString()) : new JSONObject()
                .put("id", blockId + ":" + date + ":stop").put("blockId", blockId).put("date", date).put("kind", "stop")
                .put("title", BlockStore.blockName(snap, blockId) + " · finished")
                .put("text", BlockStore.blockName(snap, blockId) + "'s finished. Where are you up to?")
                .put("strength", "normal").put("spoken", true).put("joined", JSONObject.NULL);
            cue.put("at", now);
        } catch (Exception e) {
            return null;
        }
        store.action("end", date, blockId, null, BlockStore.adelaideMinute(now));
        CueScheduler.endLocal(c, blockId, date, now);
        // Keep a copy of this stop in the list so the prompt's buttons can find it.
        try {
            JSONObject s = store.snapshot();
            if (s != null) {
                s.getJSONArray("cues").put(cue);
                store.saveSnapshot(s);
            }
        } catch (Exception ignored) {
            // The buttons fall back to the block id.
        }
        CueScheduler.reschedule(c);
        CueNotify.cancel(c, CueNotify.sideId(blockId));
        store.setAwaitingStop(blockId, cue.optString("id"), cue);
        store.cueEvent(cue, "stop", now, "none");
        CueScheduler.at(c, now + CueReceiver.REPEAT_MS, CueScheduler.fireIntent(c, CueScheduler.ACTION_REPEAT, cue.optString("id")), false);
        Outcome o = new Outcome();
        o.cueId = cue.optString("id");
        o.id = CueNotify.blockId(blockId);
        o.notification = CueNotify.stop(c, cue, false, true);
        o.speech = cue.optBoolean("spoken", true) ? cue.optString("text") : null;
        o.tough = false;
        return o;
    }
}
