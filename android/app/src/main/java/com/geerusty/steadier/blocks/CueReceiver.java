package com.geerusty.steadier.blocks;

import android.app.RemoteInput;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Block cue alarms, notification buttons, and setting the alarms again after
 * a restart, an app update, a clock or time zone change, or the alarm
 * permission being granted (Android forgets alarms in some of these).
 */
public class CueReceiver extends BroadcastReceiver {
    static final long REPEAT_MS = 5 * 60_000L;

    @Override
    public void onReceive(Context context, Intent intent) {
        final Context app = context.getApplicationContext();
        final String action = intent == null ? null : intent.getAction();
        if (action == null) return;
        final String cueId = intent.getStringExtra("cue");
        final String blockId = intent.getStringExtra("block");
        final String date = intent.getStringExtra("date");
        long now = System.currentTimeMillis();
        int minute = BlockStore.adelaideMinute(now);
        BlockStore store = new BlockStore(app);
        switch (action) {
            case CueScheduler.ACTION_FIRE:
                CueService.start(app, CueService.JOB_FIRE, cueId, null, null);
                return;
            case CueScheduler.ACTION_REPEAT:
                CueService.start(app, CueService.JOB_REPEAT, cueId, null, null);
                return;
            case CueScheduler.ACTION_WAYBACK:
                CueService.start(app, CueService.JOB_WAYBACK, cueId, null, null);
                return;
            case CueNotify.ACT_REPLAY:
                CueService.start(app, CueService.JOB_REPLAY, cueId, blockId, date);
                return;
            case CueNotify.ACT_STOPNOW:
                CueService.start(app, CueService.JOB_STOPNOW, cueId, blockId, date);
                return;
            case CueNotify.ACT_OK: {
                JSONObject cue = BlockStore.findCue(store.snapshot(), cueId);
                if (cue != null) store.cueEvent(cue, "heads-up", 0, "answered");
                CueNotify.cancel(app, CueNotify.sideId(blockId));
                pushAsync(app);
                return;
            }
            case CueNotify.ACT_MORE: {
                JSONObject cue = BlockStore.findCue(store.snapshot(), cueId);
                if (cue != null) store.cueEvent(cue, "heads-up", 0, "answered");
                store.action("extend", date, blockId, 10, minute);
                CueScheduler.extendLocal(app, blockId, date, 10);
                CueScheduler.reschedule(app);
                CueNotify.cancel(app, CueNotify.sideId(blockId));
                refreshBlockNotification(app, blockId, date);
                pushAsync(app);
                return;
            }
            case CueNotify.ACT_SKIP:
                stopAnswered(app, blockId, date, "skipped");
                return;
            case CueNotify.ACT_FINISHED:
                stopAnswered(app, blockId, date, "answered");
                return;
            case CueNotify.ACT_KEEP: {
                // Keep going: 15 more minutes on this block, and the stop comes again then.
                store.action("extend", date, blockId, 15, minute);
                JSONObject waiting = store.awaitingCue(blockId);
                store.setAwaitingStop(blockId, null, null);
                CueScheduler.cancel(app, CueScheduler.ACTION_REPEAT, cueId);
                CueScheduler.cancel(app, CueScheduler.ACTION_WAYBACK, cueId);
                CueNotify.cancel(app, CueNotify.blockId(blockId));
                if (waiting != null) {
                    store.cueEvent(waiting, "way-back", 0, "answered");
                    try {
                        JSONObject again = new JSONObject(waiting.toString());
                        String id = blockId + ":" + date + ":stop:keep" + now;
                        again.put("id", id.length() > 120 ? id.substring(0, 120) : id).put("at", now + 15 * 60_000L);
                        JSONObject snap = store.snapshot();
                        if (snap != null) {
                            snap.getJSONArray("cues").put(again);
                            store.saveSnapshot(snap);
                        }
                    } catch (Exception ignored) {
                        // The server's version arrives with the next sync.
                    }
                }
                CueScheduler.reschedule(app);
                pushAsync(app);
                return;
            }
            case CueNotify.ACT_TYPED: {
                Bundle results = RemoteInput.getResultsFromIntent(intent);
                CharSequence typed = results == null ? null : results.getCharSequence(CueNotify.KEY_TYPED);
                String text = typed == null ? "" : typed.toString().trim();
                if (text.isEmpty()) return;
                store.addNote(blockId, text, false, now);
                stopAnswered(app, blockId, date, "answered");
                CueNotify.plain(app, CueNotify.blockId(blockId), "Saved for next time", text, null);
                return;
            }
            case CueNotify.ACT_DONE:
                CueService.start(app, CueService.JOB_DONE, cueId, blockId, date);
                return;
            case CueNotify.ACT_FIVE_STOP:
                CueNotify.cancel(app, CueNotify.FIVE_ID);
                store.action("five-stop", date, null, null, minute);
                pushAsync(app);
                return;
            case DayCard.ACTION_TICK:
                DayCard.update(app);
                return;
            case CueNotify.ACT_UNDO_SLIDE: {
                int shift = intent.getIntExtra("shift", 0);
                if (shift == 0) return;
                CueScheduler.slideLocal(app, -shift, now);
                store.action("slide", BlockStore.adelaideDate(now), null, -shift, minute);
                CueScheduler.reschedule(app);
                CueNotify.cancel(app, CueNotify.SLIDE_ID);
                pushAsync(app);
                return;
            }
            default:
                // REFRESH, boot, update, clock or time zone change, alarm permission granted.
                refreshAsync(app);
        }
    }

    /** Sync (when there's signal), then set every alarm again. */
    public static void refreshAsync(Context app) {
        new Thread(() -> {
            BlockSync.sync(app, 8000);
            CueScheduler.reschedule(app);
            // Report the new "next cue" (and any off reason) straight away.
            BlockSync.sync(app, 8000);
        }).start();
    }

    static void pushAsync(Context app) {
        new Thread(() -> {
            if (BlockSync.sync(app, 8000)) CueScheduler.reschedule(app);
        }).start();
    }

    /**
     * Stop answered (note saved, typed, skipped or Finished): clear the repeat
     * and way back, and if another block starts back to back, start it now
     * rather than waiting out the 2 minutes.
     */
    static void stopAnswered(Context app, String blockId, String date, String response) {
        BlockStore store = new BlockStore(app);
        String waitingId = store.awaitingStop(blockId);
        JSONObject waiting = store.awaitingCue(blockId);
        store.setAwaitingStop(blockId, null, null);
        if (waitingId != null) {
            CueScheduler.cancel(app, CueScheduler.ACTION_REPEAT, waitingId);
            CueScheduler.cancel(app, CueScheduler.ACTION_WAYBACK, waitingId);
        }
        if (waiting != null) store.cueEvent(waiting, "stop", 0, response);
        CueNotify.cancel(app, CueNotify.blockId(blockId));
        JSONObject snap = store.snapshot();
        JSONArray cues = snap == null ? null : snap.optJSONArray("cues");
        long now = System.currentTimeMillis();
        if (cues != null)
            for (int i = 0; i < cues.length(); i++) {
                JSONObject c = cues.optJSONObject(i);
                if (c == null || !"start".equals(c.optString("kind")) || !blockId.equals(c.optString("afterStop"))) continue;
                if (date != null && !date.equals(c.optString("date"))) continue;
                long at = c.optLong("at");
                if (at < now - 60_000L || at > now + 3 * 60_000L || store.firedAlready(c.optString("id"))) continue;
                CueService.start(app, CueService.JOB_EARLY, c.optString("id"), null, null);
                break;
            }
        pushAsync(app);
    }

    /** After 10 more: the countdown shows the new end. */
    static void refreshBlockNotification(Context app, String blockId, String date) {
        BlockStore store = new BlockStore(app);
        JSONObject snap = store.snapshot();
        JSONObject start = BlockStore.findCue(snap, blockId + ":" + date + ":start");
        if (start == null) return;
        CueNotify.notify(app, CueNotify.blockId(blockId), CueNotify.start(app, start, CueService.startText(store, snap, start), false));
    }
}
