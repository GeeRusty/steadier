package com.geerusty.steadier.blocks;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.content.Intent;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;
import org.json.JSONObject;

/**
 * Tough: a full-screen alarm that keeps going until you do its job. Stop's
 * job is saying (or typing) where you're up to; Start's is tapping I'm
 * starting. Stop now is always there after 60 seconds.
 */
public class ToughActivity extends Activity {
    private static final long STOP_NOW_AFTER_MS = 60_000L;
    private final Handler main = new Handler(Looper.getMainLooper());
    private MediaPlayer player;
    private Vibrator vibrator;
    private SpeechRecognizer recognizer;
    private String blockId, date, job;
    private TextView status;
    private EditText input;
    private Button stopNow;
    private boolean done;

    private int dp(int v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()); }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        job = getIntent().getStringExtra("mode");
        blockId = getIntent().getStringExtra("block");
        date = getIntent().getStringExtra("date");
        if (blockId == null) {
            finish();
            return;
        }
        BlockStore store = new BlockStore(this);
        JSONObject snap = store.snapshot();
        String name = BlockStore.blockName(snap, blockId);
        boolean stop = "stop".equals(job);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setPadding(dp(24), dp(64), dp(24), dp(24));
        root.setBackgroundColor(0xFF1C1C1A);
        TextView title = new TextView(this);
        title.setText(stop ? name + "'s finished" : "Starting " + name);
        title.setTextSize(30);
        title.setTypeface(Typeface.SERIF, Typeface.BOLD);
        title.setTextColor(0xFFFFFFFF);
        title.setGravity(Gravity.CENTER);
        status = new TextView(this);
        String note = store.lastNote(snap, blockId);
        status.setText(stop ? "Where are you up to?" : note == null ? "Tap I'm starting to stop the alarm." : "Last time: " + note);
        status.setTextSize(18);
        status.setTextColor(0xFFCFCFC9);
        status.setGravity(Gravity.CENTER);
        status.setPadding(0, dp(16), 0, dp(24));
        root.addView(title);
        root.addView(status);
        LinearLayout.LayoutParams wide = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(64));
        wide.topMargin = dp(12);
        if (stop) {
            input = new EditText(this);
            input.setHint("Type one line");
            input.setTextColor(0xFFFFFFFF);
            input.setHintTextColor(0xFF8A8A84);
            root.addView(input, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
            root.addView(big("Say it", v -> listen()), wide);
            root.addView(big("Save what I typed", v -> saveTyped()), new LinearLayout.LayoutParams(wide));
        } else {
            root.addView(big("I'm starting", v -> started()), wide);
        }
        stopNow = big("Stop now", v -> stopNowTapped());
        stopNow.setVisibility(View.INVISIBLE);
        root.addView(stopNow, new LinearLayout.LayoutParams(wide));
        setContentView(root);
        main.postDelayed(() -> stopNow.setVisibility(View.VISIBLE), STOP_NOW_AFTER_MS);
        ring();
    }

    private Button big(String label, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(20);
        b.setOnClickListener(l);
        return b;
    }

    private void ring() {
        try {
            Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            player = new MediaPlayer();
            player.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            player.setDataSource(this, uri);
            player.setLooping(true);
            player.prepare();
            player.start();
        } catch (Exception ignored) {
            // The vibration still runs.
        }
        vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        long[] pattern = {0, 800, 400};
        if (vibrator != null) {
            if (Build.VERSION.SDK_INT >= 26) vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
            else vibrator.vibrate(pattern, 0);
        }
    }

    private void silence() {
        if (player != null) {
            try { player.stop(); } catch (Exception ignored) {}
            player.release();
            player = null;
        }
        if (vibrator != null) vibrator.cancel();
    }

    private void listen() {
        if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, 13);
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            status.setText("Speech isn't available. Type it instead.");
            return;
        }
        // Quiet while you speak; the alarm comes back if nothing is heard.
        if (player != null) player.pause();
        if (vibrator != null) vibrator.cancel();
        if (recognizer == null) {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this);
            recognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle p) { status.setText("Listening…"); }
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float r) {}
                @Override public void onBufferReceived(byte[] b) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onEvent(int t, Bundle p) {}
                @Override public void onPartialResults(Bundle p) {}
                @Override public void onError(int e) { status.setText("I didn't catch that. Try again or type it."); resume(); }
                @Override public void onResults(Bundle results) {
                    ArrayList<String> r = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String text = r == null || r.isEmpty() ? "" : r.get(0).trim();
                    if (text.isEmpty()) { onError(0); return; }
                    finishWithNote(text, true);
                }
            });
        }
        recognizer.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-AU")
            .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true));
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) listen();
        else status.setText("No microphone. Type it instead.");
    }

    private void resume() {
        if (done) return;
        if (player != null) player.start();
        if (vibrator != null) {
            long[] pattern = {0, 800, 400};
            if (Build.VERSION.SDK_INT >= 26) vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
            else vibrator.vibrate(pattern, 0);
        }
    }

    private void saveTyped() {
        String text = input == null ? "" : input.getText().toString().trim();
        if (text.isEmpty()) {
            status.setText("Type a line first, or say it.");
            return;
        }
        finishWithNote(text, false);
    }

    private void finishWithNote(String text, boolean voice) {
        if (done) return;
        done = true;
        silence();
        new BlockStore(this).addNote(blockId, text, voice, System.currentTimeMillis());
        CueReceiver.stopAnswered(getApplicationContext(), blockId, date, "answered");
        finish();
    }

    private void started() {
        if (done) return;
        done = true;
        silence();
        BlockStore store = new BlockStore(this);
        JSONObject cue = BlockStore.findCue(store.snapshot(), blockId + ":" + date + ":start");
        if (cue != null) store.cueEvent(cue, "start", 0, "answered");
        CueNotify.cancel(this, CueNotify.sideId(blockId));
        CueReceiver.pushAsync(getApplicationContext());
        finish();
    }

    private void stopNowTapped() {
        if (done) return;
        done = true;
        silence();
        if ("stop".equals(job)) CueReceiver.stopAnswered(getApplicationContext(), blockId, date, "skipped");
        else CueNotify.cancel(this, CueNotify.sideId(blockId));
        finish();
    }

    @Override
    public void onBackPressed() {
        // The job (or Stop now after 60 seconds) is the way out.
        if (stopNow != null && stopNow.getVisibility() == View.VISIBLE) stopNowTapped();
    }

    @Override
    protected void onDestroy() {
        silence();
        if (recognizer != null) recognizer.destroy();
        super.onDestroy();
    }
}
