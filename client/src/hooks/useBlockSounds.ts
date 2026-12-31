import { useEffect, useRef } from "react";
import { blocksOf, cuesFor } from "../domain/blocks";
import type { Workspace } from "../domain/types";
import { playTone } from "../lib/tones";

const CHECK_MS = 5_000;
/** Older than this (the computer slept) stays silent. */
const LATE_MS = 60_000;

/** On the owner's phone the Android app rings, with Steadier open or closed. */
export function phoneRings(workspace: Workspace): boolean {
  return typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent) && blocksOf(workspace).phone?.cuesOn === true;
}

type Speaker = { read: (text: string) => void; speechSupported: boolean };

/**
 * Start and end chimes, and the spoken heads-up, while Steadier is open where
 * the Android app isn't doing it (a computer, say). The same cue list as the
 * phone's, so quiet hours, quiet bookings and the switches agree.
 */
export function useBlockSounds(workspace: Workspace, voice: Speaker): void {
  const latest = useRef({ workspace, voice });
  latest.current = { workspace, voice };
  useEffect(() => {
    let last = Date.now();
    const id = window.setInterval(() => {
      const { workspace: w, voice: v } = latest.current;
      const now = Date.now();
      const from = Math.max(last, now - LATE_MS);
      last = now;
      if (!blocksOf(w).blocks.length || phoneRings(w)) return;
      for (const cue of cuesFor(w, from, 1)) {
        if (cue.at <= from || cue.at > now || cue.silent) continue;
        if ((cue.kind === "start" || cue.kind === "stop") && cue.sound && cue.strength !== "gentle") playTone(cue.kind === "start" ? "blockStart" : "blockEnd");
        else if (cue.kind === "heads-up" && cue.spoken && v.speechSupported && !w.focus?.running) v.read(cue.text);
      }
    }, CHECK_MS);
    return () => window.clearInterval(id);
  }, []);
}
