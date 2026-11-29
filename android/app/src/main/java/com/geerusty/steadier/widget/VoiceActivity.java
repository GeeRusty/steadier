package com.geerusty.steadier.widget;

import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;
import com.geerusty.steadier.R;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;
import org.json.JSONObject;

/**
 * The widget's mic: a small panel over the home screen. It listens to one
 * sentence, sends it through Steadier's voice assistant (/api/voice/interpret)
 * with the mic's voice-only key, reads back what it understood, and saves only
 * after a spoken or tapped yes (/api/voice/confirm). Silence never saves,
 * never creates a task and never counts as done.
 */
public class VoiceActivity extends Activity {
    private static final int ASK_MIC = 7;
    private static final Pattern YES = Pattern.compile(
        "^(yes|yeah|yep|yup|sure|ok|okay|save|save it|do it|go ahead|correct|that's right)\\b.*", Pattern.CASE_INSENSITIVE);
    private static final Pattern NO = Pattern.compile(
        "^(no|nope|cancel|stop|don't|do not|never mind|forget it)\\b.*", Pattern.CASE_INSENSITIVE);

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService net = Executors.newSingleThreadExecutor();
    private TextView status, heard;
    private Button yes, no, again;
    private SpeechRecognizer recognizer;
    private TextToSpeech tts;
    private boolean ttsReady;
    private String voiceKey;
    /** The proposal waiting for a yes, or null. */
    private JSONObject proposal;
    private boolean closing;

    static PendingIntent pendingIntent(Context context) {
        Intent intent = new Intent(context, VoiceActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getActivity(context, 4, intent, flags);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        voiceKey = new WidgetStore(this).voiceKey();
        if (voiceKey == null) {
            // Connected before the mic existed: talk in the app instead.
            Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(getString(R.string.launchUrl) + "voice"));
            open.setPackage(getPackageName());
            open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                startActivity(open);
            } catch (Exception e) {
                startActivity(new Intent(Intent.ACTION_VIEW, open.getData()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            }
            finish();
            return;
        }
        setContentView(R.layout.activity_voice);
        setFinishOnTouchOutside(true);
        status = findViewById(R.id.voice_status);
        heard = findViewById(R.id.voice_heard);
        yes = findViewById(R.id.voice_yes);
        no = findViewById(R.id.voice_no);
        again = findViewById(R.id.voice_again);
        yes.setOnClickListener(v -> confirm());
        no.setOnClickListener(v -> nothingSaved());
        again.setOnClickListener(v -> listen());
        findViewById(R.id.voice_close).setOnClickListener(v -> finish());
        tts = new TextToSpeech(this, code -> {
            ttsReady = code == TextToSpeech.SUCCESS;
            if (ttsReady) tts.setLanguage(new Locale("en", "AU"));
        });
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) {}
            @Override public void onError(String id) { main.post(() -> afterSpeaking(id)); }
            @Override public void onDone(String id) { main.post(() -> afterSpeaking(id)); }
        });
        if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, ASK_MIC);
        } else {
            listen();
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        if (code != ASK_MIC) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) listen();
        else show("Steadier needs the microphone to hear you. Nothing was saved.", false);
    }

    // ------------------------------------------------------------------

    private void listen() {
        if (closing) return;
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            show("Speech recognition isn't available on this phone.", false);
            return;
        }
        if (recognizer == null) {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this);
            recognizer.setRecognitionListener(listener);
        }
        again.setVisibility(View.GONE);
        status.setText(proposal == null ? "Listening…" : "Say yes to save, or say what to change");
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-AU")
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        try {
            recognizer.startListening(intent);
        } catch (Exception e) {
            show("The microphone didn't start. Nothing was saved.", false);
        }
    }

    private final RecognitionListener listener = new RecognitionListener() {
        @Override public void onReadyForSpeech(Bundle params) {}
        @Override public void onBeginningOfSpeech() {}
        @Override public void onRmsChanged(float rmsdB) {}
        @Override public void onBufferReceived(byte[] buffer) {}
        @Override public void onEndOfSpeech() { status.setText("Thinking…"); }
        @Override public void onEvent(int eventType, Bundle params) {}

        @Override
        public void onPartialResults(Bundle partial) {
            String text = first(partial);
            if (!text.isEmpty()) heard.setText(text);
        }

        @Override
        public void onResults(Bundle results) {
            handleSpeech(first(results));
        }

        @Override
        public void onError(int error) {
            // Silence or nothing caught: nothing is saved or confirmed.
            if (proposal != null) show("Nothing saved yet. Tap Yes to save, or No.", true);
            else show("I didn't catch that. Nothing was saved.", false);
        }
    };

    private static String first(Bundle bundle) {
        ArrayList<String> list = bundle == null ? null : bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return list == null || list.isEmpty() || list.get(0) == null ? "" : list.get(0).trim();
    }

    private void handleSpeech(String text) {
        if (text.isEmpty()) {
            listener.onError(SpeechRecognizer.ERROR_NO_MATCH);
            return;
        }
        heard.setText(text);
        if (proposal != null && YES.matcher(text).matches()) {
            confirm();
            return;
        }
        if (proposal != null && NO.matcher(text).matches()) {
            nothingSaved();
            return;
        }
        interpret(text);
    }

    /** Sends one sentence (a correction carries the draft). Changes nothing. */
    private void interpret(String text) {
        status.setText("Thinking…");
        hideButtons();
        final JSONObject draft = proposal;
        net.execute(() -> {
            try {
                JSONObject body = new JSONObject().put("text", text);
                if (draft != null) body.put("draft", draft);
                Reply r = post("api/voice/interpret", body);
                main.post(() -> {
                    if (closing) return;
                    String speech = r.body == null ? "" : r.body.optString("speech", "");
                    if (r.status == 401) {
                        proposal = null;
                        show("Reconnect the widget in Steadier: Backups & trial.", false);
                        return;
                    }
                    if (r.body == null || speech.isEmpty()) {
                        show("Steadier didn't answer. Nothing was saved.", false);
                        return;
                    }
                    if ("confirm".equals(r.body.optString("kind")) && r.body.optJSONObject("proposal") != null) {
                        proposal = r.body.optJSONObject("proposal");
                        status.setText(speech);
                        yes.setVisibility(View.VISIBLE);
                        no.setVisibility(View.VISIBLE);
                        speak(speech, "ask");
                    } else {
                        proposal = null;
                        show(speech, false);
                        speak(speech, "answer");
                    }
                });
            } catch (Exception e) {
                main.post(() -> show("No connection. Nothing was saved.", proposal != null));
            }
        });
    }

    /** Saves the proposal the owner said yes to. */
    private void confirm() {
        final JSONObject p = proposal;
        if (p == null) return;
        if (recognizer != null) recognizer.cancel();
        hideButtons();
        status.setText("Saving…");
        net.execute(() -> {
            try {
                Reply r = post("api/voice/confirm", new JSONObject().put("proposal", p));
                main.post(() -> {
                    String speech = r.body == null ? "" : r.body.optString("speech", "");
                    if (r.status == 200) {
                        proposal = null;
                        status.setText(speech.isEmpty() ? "Saved." : speech);
                        speak(speech.isEmpty() ? "Saved." : speech, "saved");
                        DayWidgetProvider.fetchSoon(getApplicationContext(), 1_000L);
                    } else {
                        proposal = null;
                        show(speech.isEmpty() ? "That didn't save." : speech, false);
                    }
                });
            } catch (Exception e) {
                main.post(() -> show("No connection, so it wasn't saved. Tap Yes to try again.", true));
            }
        });
    }

    private void nothingSaved() {
        proposal = null;
        if (recognizer != null) recognizer.cancel();
        status.setText("Nothing saved.");
        hideButtons();
        main.postDelayed(this::finish, 1200);
    }

    private void afterSpeaking(String id) {
        if (closing) return;
        if ("ask".equals(id) && proposal != null) listen();
        else if ("saved".equals(id)) main.postDelayed(this::finish, 900);
    }

    private void speak(String text, String id) {
        if (ttsReady) tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id);
        else afterSpeaking(id);
    }

    private void show(String text, boolean keepAsking) {
        status.setText(text);
        yes.setVisibility(keepAsking && proposal != null ? View.VISIBLE : View.GONE);
        no.setVisibility(keepAsking && proposal != null ? View.VISIBLE : View.GONE);
        again.setVisibility(View.VISIBLE);
    }

    private void hideButtons() {
        yes.setVisibility(View.GONE);
        no.setVisibility(View.GONE);
        again.setVisibility(View.GONE);
    }

    // ------------------------------------------------------------------

    private static final class Reply {
        int status;
        JSONObject body;
    }

    private Reply post(String path, JSONObject body) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(getString(R.string.launchUrl) + path).openConnection();
        try {
            c.setConnectTimeout(8000);
            c.setReadTimeout(20000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Authorization", "Bearer " + voiceKey);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("Accept", "application/json");
            try (OutputStream out = c.getOutputStream()) {
                out.write(body.toString().getBytes("UTF-8"));
            }
            Reply r = new Reply();
            r.status = c.getResponseCode();
            InputStream in = r.status >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in != null) {
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] chunk = new byte[8192];
                int n;
                while ((n = in.read(chunk)) > 0 && buf.size() < 256 * 1024) buf.write(chunk, 0, n);
                try {
                    r.body = new JSONObject(buf.toString("UTF-8"));
                } catch (Exception ignored) {
                    r.body = null;
                }
            }
            return r;
        } finally {
            c.disconnect();
        }
    }

    @Override
    protected void onDestroy() {
        closing = true;
        main.removeCallbacksAndMessages(null);
        if (recognizer != null) recognizer.destroy();
        if (tts != null) tts.shutdown();
        net.shutdownNow();
        super.onDestroy();
    }
}
