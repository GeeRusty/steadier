package com.geerusty.steadier.places;

import java.io.UnsupportedEncodingException;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Pure logic for one place notice (no Android calls): which lines it lists,
 * its title, text and big text, and where tapping it goes.
 *
 * Lines are the tasks' titles first (already each task's "Remind me to…"
 * line), then the notes' texts. A note marked once is left out when its key
 * already rang on this phone; editing the note changes its key and re-arms it.
 */
final class PlaceText {
    private PlaceText() {}

    static final String ID_PATTERN = "[A-Za-z0-9][A-Za-z0-9._:-]{0,127}";

    static final class Note {
        final String id, text, onceKey; // onceKey null = rings every visit
        Note(String id, String text, String onceKey) { this.id = id; this.text = text; this.onceKey = onceKey; }
    }

    /** One arrive/leave side of a place, with once-notes already filtered. */
    static final class Ring {
        final int taskCount;
        final List<String> taskTitles = new ArrayList<>();
        final String firstTaskId;
        final List<Note> notes = new ArrayList<>();

        Ring(JSONObject kind, Set<String> rangKeys) {
            taskCount = Math.max(0, kind.optInt("count", 0));
            JSONArray titles = kind.optJSONArray("titles");
            if (titles != null)
                for (int i = 0; i < titles.length(); i++) {
                    String t = titles.optString(i, "").trim();
                    if (!t.isEmpty()) taskTitles.add(t);
                }
            String first = kind.isNull("firstTaskId") ? null : kind.optString("firstTaskId", null);
            firstTaskId = first;
            JSONArray list = kind.optJSONArray("notes"); // older lists have none
            if (list != null)
                for (int i = 0; i < list.length(); i++) {
                    JSONObject n = list.optJSONObject(i);
                    if (n == null) continue;
                    String text = n.optString("text", "").trim();
                    if (text.isEmpty()) continue;
                    String id = n.optString("id", "");
                    String onceKey = null;
                    if (n.optBoolean("once", false)) {
                        onceKey = n.optString("key", "");
                        if (onceKey.isEmpty()) onceKey = "id:" + id;
                        if (rangKeys.contains(onceKey)) continue;
                    }
                    notes.add(new Note(id, text, onceKey));
                }
        }

        /** Whether anything is left to ring about. */
        boolean any() { return taskCount > 0 || !notes.isEmpty(); }

        /** Tasks and notes together. */
        int total() { return taskCount + notes.size(); }

        List<String> lines() {
            List<String> lines = new ArrayList<>(taskTitles);
            for (Note n : notes) lines.add(n.text);
            return lines;
        }

        List<String> onceKeys() {
            List<String> keys = new ArrayList<>();
            for (Note n : notes) if (n.onceKey != null) keys.add(n.onceKey);
            return keys;
        }

        /** "You're at X" / "Leaving X", plus " · N things" when more than one. */
        String title(String placeName, boolean leaving) {
            String t = (leaving ? "Leaving " : "You're at ") + placeName;
            int total = total();
            return total > 1 ? t + " · " + total + " things" : t;
        }

        /** The first three lines joined " · ", then "+N" for the rest. */
        String text() {
            List<String> lines = lines();
            StringBuilder b = new StringBuilder();
            int shown = Math.min(3, lines.size());
            for (int i = 0; i < shown; i++) b.append(i == 0 ? "" : " · ").append(lines.get(i));
            int rest = total() - shown;
            if (rest > 0) b.append(b.length() == 0 ? "+" : " · +").append(rest);
            return b.toString();
        }

        /** Every line as a bullet; "+N more" when the count exceeds the titles sent. */
        String bigText() {
            StringBuilder b = new StringBuilder();
            for (String line : lines()) b.append(b.length() == 0 ? "" : "\n").append("• ").append(line);
            int unsent = taskCount - taskTitles.size();
            if (unsent > 0) b.append(b.length() == 0 ? "" : "\n").append("+").append(unsent).append(" more");
            return b.toString();
        }

        /**
         * The query to open: one task alone opens it, one note alone opens
         * it, several things open Near me at this place. "" = just the app.
         */
        String target(String placeId) {
            if (taskCount == 1 && notes.isEmpty())
                return valid(firstTaskId) ? "?open=task&id=" + encode(firstTaskId) : "";
            if (taskCount == 0 && notes.size() == 1)
                return valid(notes.get(0).id) ? "?open=note&id=" + encode(notes.get(0).id) : "";
            return valid(placeId) ? "?open=near&place=" + encode(placeId) : "";
        }
    }

    static boolean valid(String id) { return id != null && id.matches(ID_PATTERN); }

    static String encode(String s) {
        try {
            return URLEncoder.encode(s, "UTF-8").replace("+", "%20");
        } catch (UnsupportedEncodingException e) {
            return "";
        }
    }
}
