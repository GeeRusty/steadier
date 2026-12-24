package com.geerusty.steadier.blocks;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;

/**
 * Slide the rest, from a cue or the lock screen: every block today that
 * hasn't started moves by 10, 15 or 30 minutes, or to start from now. Only
 * blocks move; booked tasks stay put and any clash is named. Undo is offered.
 */
public class SlideActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= 27) setShowWhenLocked(true);
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED);
        final String[] labels = {"10 minutes", "15 minutes", "30 minutes", "Start from now"};
        final Integer[] values = {10, 15, 30, null};
        new AlertDialog.Builder(this)
            .setTitle("Slide the rest")
            .setItems(labels, (d, which) -> slide(values[which]))
            .setNegativeButton("Cancel", (d, w) -> finish())
            .setOnCancelListener(d -> finish())
            .show();
    }

    private void slide(Integer minutes) {
        long now = System.currentTimeMillis();
        BlockStore store = new BlockStore(this);
        int shift = CueScheduler.slideLocal(this, minutes, now);
        if (shift == 0) {
            CueNotify.plain(this, CueNotify.SLIDE_ID, "Nothing to slide", "No more blocks today.", null);
            finish();
            return;
        }
        store.action("slide", BlockStore.adelaideDate(now), null, minutes == null ? 0 : minutes, BlockStore.adelaideMinute(now));
        // Way back answered: you chose a way back.
        String blockId = getIntent().getStringExtra("block");
        if (blockId != null && store.awaitingStop(blockId) != null) CueReceiver.stopAnswered(getApplicationContext(), blockId, getIntent().getStringExtra("date"), "answered");
        CueScheduler.reschedule(this);
        String clash = CueScheduler.clash(store.snapshot(), now);
        String text = (minutes == null ? "The rest starts from now." : "Slid the rest " + minutes + " minutes.") + (clash == null ? "" : " " + clash);
        CueNotify.plain(this, CueNotify.SLIDE_ID, "Blocks moved", text, CueNotify.undoSlide(this, shift));
        CueReceiver.pushAsync(getApplicationContext());
        finish();
    }
}
