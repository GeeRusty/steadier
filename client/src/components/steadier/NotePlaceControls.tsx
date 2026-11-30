import React from "react";
import { MapPin } from "lucide-react";
import type { DailyLogEntry, Place } from "../../domain/types";
import {
  placeWhenOf,
  setNotePlace,
  setNotePlaceRepeat,
  setNotePlaceWhen,
  type PlaceWhen,
} from "../../domain/places";

/** The place fields a note carries (2026-11-30). */
export type NotePlaceFields = Pick<DailyLogEntry, "placeId" | "placeWhen" | "placeRepeat">;

const WHEN: { value: PlaceWhen; label: string; short: string }[] = [
  { value: "arrive", label: "When I arrive", short: "on arrival" },
  { value: "leave", label: "As I leave", short: "as I leave" },
  { value: "both", label: "Both", short: "arriving and leaving" },
];

/** Only the place fields of a note, dropping any that need a place it lacks. */
export function notePlaceFields(note: NotePlaceFields): NotePlaceFields {
  if (!note.placeId) return {};
  return {
    placeId: note.placeId,
    ...(note.placeWhen ? { placeWhen: note.placeWhen } : {}),
    ...(note.placeRepeat ? { placeRepeat: note.placeRepeat } : {}),
  };
}

/** "Bunnings · as I leave · every visit"; null when the note has no (known) place. */
export function notePlaceLabel(note: NotePlaceFields, places: Place[]): string | null {
  const place = note.placeId ? places.find(p => p.id === note.placeId) : undefined;
  if (!place) return null;
  const when = placeWhenOf(note);
  return [
    place.name,
    ...(when === "arrive" ? [] : [WHEN.find(w => w.value === when)!.short]),
    ...(note.placeRepeat === "every" ? ["every visit"] : []),
  ].join(" · ");
}

/** Quiet grey marker on a note that has a place. */
export function NotePlaceMarker({ note, places }: { note: NotePlaceFields; places: Place[] }) {
  const label = notePlaceLabel(note, places);
  if (!label) return null;
  return (
    <span className="note-place-marker small">
      <MapPin size={13} aria-hidden /> {label}
    </span>
  );
}

// The helpers work on whole notes; the editor only holds the place fields.
const SHELL: DailyLogEntry = { id: "draft", date: "", text: "", createdAt: "", updatedAt: "" };

/**
 * Place for a note, folded so it stays out of the way: a place select, then
 * when it rings and how often. A note with a place stays a note.
 */
export default function NotePlaceControls({
  value,
  places,
  onChange,
  disabled,
}: {
  value: NotePlaceFields;
  places: Place[];
  onChange: (next: NotePlaceFields) => void;
  disabled?: boolean;
}) {
  const current = notePlaceFields(value);
  const placed = !!current.placeId && places.some(p => p.id === current.placeId);
  const note: DailyLogEntry = { ...SHELL, ...current };
  const apply = (next: DailyLogEntry) => onChange(notePlaceFields(next));
  const when = placeWhenOf(current);
  const every = current.placeRepeat === "every";
  if (!places.length && !placed) return null;
  return (
    <details className="note-place" open={placed || undefined}>
      <summary>
        <MapPin size={14} aria-hidden /> Place
        <span className="small muted">{notePlaceLabel(current, places) ?? "No place"}</span>
      </summary>
      <label className="field">
        <select
          aria-label="Place"
          value={placed ? current.placeId : ""}
          disabled={disabled}
          onChange={e => apply(setNotePlace(note, e.target.value || null, places))}
        >
          <option value="">No place</option>
          {places.map(p => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {placed && (
        <>
          <div className="segmented" role="group" aria-label="When it rings">
            {WHEN.map(w => (
              <button
                key={w.value}
                type="button"
                className={when === w.value ? "on" : ""}
                aria-pressed={when === w.value}
                disabled={disabled}
                onClick={() => apply(setNotePlaceWhen(note, w.value))}
              >
                {w.label}
              </button>
            ))}
          </div>
          <div className="segmented" role="group" aria-label="How often">
            {(["once", "every"] as const).map(r => (
              <button
                key={r}
                type="button"
                className={(r === "every") === every ? "on" : ""}
                aria-pressed={(r === "every") === every}
                disabled={disabled}
                onClick={() => apply(setNotePlaceRepeat(note, r))}
              >
                {r === "once" ? "Once" : "Every visit"}
              </button>
            ))}
          </div>
          {!every && <p className="small muted">Once: rings at the next visit, then stays quiet.</p>}
        </>
      )}
    </details>
  );
}
