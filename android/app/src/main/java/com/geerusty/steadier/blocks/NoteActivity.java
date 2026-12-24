package com.geerusty.steadier.blocks;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.text.InputType;
import android.util.TypedValue;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.Locale;
import org.json.JSONObject;

/**
 * Stop and think: "Where are you up to?" Say it listens at once (one tap
 * from the cue), reads the line back, and saves it on its own after 5
 * seconds unless you tap Redo. Type it and Skip sit beside it; Skip asks
 * nothing further. The note waits on the phone until it can sync.
 */
public class NoteActivity extends Activity {
    private static final int ASK_MIC = 9;
    private static final long AUTO_SAVE_MS = 5000L;
    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private TextToSpeech tts;
    private TextView status, heard;
    private Button redo, save, typeIt, skip;
    private EditText input;
    private String blockId, date, text = "";
    private boolean done;
    private final Runnable autoSave = () -> saveNote(true);

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        blockId = getIntent().getStringExtra("block");
        date = getIntent().getStringExtra("date");
        if (blockId == null) {
            finish();
            return;
        }
        String name = BlockStore.blockName(new BlockStore(this).snapshot(), blockId);
        buildUi(name);
        tts = new TextToSpeech(getApplicationContext(), s -> {
            if (s == TextToSpeech.SUCCESS && tts != null) tts.setLanguage(new Locale("en", "AU"));
        });
        if ("type".equals(getIntent().getStringExtra("mode"))) showTyping();
        else if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, ASK_MIC);
        else listen();
    }

    private int dp(int v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()); }

    private Button button(String label, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setMinHeight(dp(48));
        b.setOnClickListener(l);
        return b;
    }

    private void buildUi(String name) {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(20), dp(18), dp(20), dp(12));
        root.setBackgroundColor(0xFFFFFFFF);
        TextView title = new TextView(this);
        title.setText(name + "'s finished");
        title.setTextSize(20);
        title.setTypeface(Typeface.SERIF, Typeface.BOLD);
        title.setTextColor(0xFF1C1C1A);
        status = new TextView(this);
        status.setText("Where are you up to?");
        status.setTextSize(16);
        status.setTextColor(0xFF4A4A45);
        status.setPadding(0, dp(6), 0, dp(6));
        heard = new TextView(this);
        heard.setTextSize(18);
        heard.setTextColor(0xFF1C1C1A);
        heard.setPadding(0, dp(6), 0, dp(10));
        input = new EditText(this);
        input.setHint("One line for next time");
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        input.setVisibility(View.GONE);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        redo = button("Redo", v -> { main.removeCallbacks(autoSave); listen(); });
        save = button("Save", v -> saveNote(false));
        typeIt = button("Type it", v -> showTyping());
        skip = button("Skip", v -> skip());
        redo.setVisibility(View.GONE);
        save.setVisibility(View.GONE);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        row.addView(redo, lp);
        row.addView(save, new LinearLayout.LayoutParams(lp));
        row.addView(typeIt, new LinearLayout.LayoutParams(lp));
        row.addView(skip, new LinearLayout.LayoutParams(lp));
        root.addView(title);
        root.addView(status);
        root.addView(heard);
        root.addView(input);
        root.addView(row);
        setContentView(root);
        setFinishOnTouchOutside(false);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        if (code != ASK_MIC) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) listen();
        else {
            status.setText("No microphone. Type it instead.");
            showTyping();
        }
    }

    private void listen() {
        if (done) return;
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            status.setText("Speech isn't available on this phone. Type it instead.");
            showTyping();
            return;
        }
        if (recognizer == null) {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this);
            recognizer.setRecognitionListener(listener);
        }
        input.setVisibility(View.GONE);
        redo.setVisibility(View.GONE);
        save.setVisibility(View.GONE);
        typeIt.setVisibility(View.VISIBLE);
        heard.setText("");
        status.setText("Listening… say one line");
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-AU")
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            // Works with no signal where the phone has offline speech.
            .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        try {
            recognizer.startListening(intent);
        } catch (Exception e) {
            status.setText("The microphone didn't start. Type it instead.");
            showTyping();
        }
    }

    private final RecognitionListener listener = new RecognitionListener() {
        @Override public void onReadyForSpeech(Bundle p) {}
        @Override public void onBeginningOfSpeech() {}
        @Override public void onRmsChanged(float r) {}
        @Override public void onBufferReceived(byte[] b) {}
        @Override public void onEndOfSpeech() { status.setText("Got it…"); }
        @Override public void onEvent(int t, Bundle p) {}
        @Override public void onPartialResults(Bundle partial) {
            ArrayList<String> r = partial.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (r != null && !r.isEmpty()) heard.setText(r.get(0));
        }
        @Override public void onError(int error) {
            status.setText(error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                ? "I didn't catch that. Redo, type it, or skip."
                : "Speech didn't work here (it may need signal). Type it, or skip.");
            redo.setVisibility(View.VISIBLE);
        }
        @Override public void onResults(Bundle results) {
            ArrayList<String> r = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            text = r == null || r.isEmpty() ? "" : r.get(0).trim();
            if (text.isEmpty()) {
                onError(SpeechRecognizer.ERROR_NO_MATCH);
                return;
            }
            heard.setText("“" + text + "”");
            status.setText("Saving in 5 seconds…");
            redo.setVisibility(View.VISIBLE);
            save.setVisibility(View.VISIBLE);
            if (tts != null) tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "readback");
            main.postDelayed(autoSave, AUTO_SAVE_MS);
        }
    };

    private void showTyping() {
        main.removeCallbacks(autoSave);
        if (recognizer != null) recognizer.cancel();
        input.setVisibility(View.VISIBLE);
        input.requestFocus();
        if (!text.isEmpty()) input.setText(text);
        typeIt.setVisibility(View.GONE);
        redo.setVisibility(View.GONE);
        save.setVisibility(View.VISIBLE);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE);
    }

    private void saveNote(boolean spoken) {
        if (done) return;
        String line = input.getVisibility() == View.VISIBLE ? input.getText().toString().trim() : text;
        if (line.isEmpty()) {
            status.setText("Nothing to save yet.");
            return;
        }
        done = true;
        main.removeCallbacks(autoSave);
        BlockStore store = new BlockStore(this);
        store.addNote(blockId, line, input.getVisibility() != View.VISIBLE, System.currentTimeMillis());
        CueReceiver.stopAnswered(getApplicationContext(), blockId, date, "answered");
        finish();
    }

    private void skip() {
        if (done) return;
        done = true;
        main.removeCallbacks(autoSave);
        CueReceiver.stopAnswered(getApplicationContext(), blockId, date, "skipped");
        finish();
    }

    @Override
    protected void onDestroy() {
        main.removeCallbacks(autoSave);
        if (recognizer != null) recognizer.destroy();
        if (tts != null) {
            tts.shutdown();
            tts = null;
        }
        super.onDestroy();
    }
}
