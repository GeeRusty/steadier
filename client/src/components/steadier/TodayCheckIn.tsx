import React, { useEffect, useMemo, useState } from "react";
import { Info } from "lucide-react";
import type { Workspace } from "../../domain/types";
import {
  commandCentreSnapshot,
  commandCentreWorkspaceKey,
  type CommandCentreMode,
  type CommandCentreQuestion,
} from "../../domain/commandCentre";
import { useNow } from "../../hooks/useNow";

/** Answer handlers keep the existing safety checks: refresh first, refuse if the item changed. */
type Answer = (id: string, expectedUpdatedAt: string, expectedRevision: number) => Promise<boolean> | boolean;

interface Props {
  workspace: Workspace;
  revision: number;
  readOnly: boolean;
  onOpenTask: Answer;
  onCompleteTask: Answer;
  onOpenProject: Answer;
  onOpenImperative: Answer;
  /** Told which task the shown question is about (null when none), so Today doesn't list it twice. */
  onAsking?: (taskId: string | null) => void;
  /** For tests: a fixed time. */
  now?: Date;
}

/** Same key the Command Centre used, so answers already given today still count. */
const ANSWERS_KEY = "steadier.commandCentre.answers.v1";
const LATER_KEY = "steadier.checkIn.later.v2";

function readIds(key: string): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && Array.isArray(parsed.ids)
      ? parsed.ids.filter((id: unknown): id is string => typeof id === "string").slice(-100)
      : [];
  } catch {
    return [];
  }
}

export const CHECKIN_INFO =
  "One plain question about something on your day, with the answers right there. Later hides it until the next check-in.";

const TITLE: Partial<Record<CommandCentreMode, string>> = {
  "weekday-morning": "Morning check-in",
  "weekday-evening": "Evening check-in",
};


/**
 * The weekday check-in: one line at the top of Today, only when a question is set.
 * Tap to answer. Answered or "Later", it folds away until the next check-in
 * (morning 08:00, evening 17:00, Adelaide). It is a question, never a count.
 */
export default function TodayCheckIn(p: Props) {
  const liveNow = useNow(60_000);
  const now = p.now ?? liveNow;
  const snapshot = useMemo(() => commandCentreSnapshot(p.workspace, now), [p.workspace, now]);
  const wsKey = commandCentreWorkspaceKey(p.workspace);
  const answersKey = `${ANSWERS_KEY}:${snapshot.today}:${wsKey}`;
  // "Later" hides one question until the next check-in (morning or evening).
  const laterKey = `${LATER_KEY}:${snapshot.today}:${snapshot.mode}:${wsKey}`;
  const [answered, setAnswered] = useState(() => readIds(answersKey));
  const [later, setLater] = useState(() => readIds(laterKey));
  const [info, setInfo] = useState(false);
  const [working, setWorking] = useState<string | null>(null);

  // A new day or a new check-in window starts fresh.
  useEffect(() => setAnswered(readIds(answersKey)), [answersKey]);
  useEffect(() => setLater(readIds(laterKey)), [laterKey]);

  const questions = snapshot.questions.filter(q => !answered.includes(q.id) && !later.includes(q.id));
  const title = TITLE[snapshot.mode];
  const askingTaskId = title && questions[0]?.itemKind === "task" ? questions[0].itemId : null;
  const onAsking = p.onAsking;
  useEffect(() => onAsking?.(askingTaskId), [onAsking, askingTaskId]);
  useEffect(() => () => onAsking?.(null), [onAsking]);
  if (!title || questions.length === 0) return null;
  const q = questions[0];

  const remember = (key: string, id: string, set: (ids: string[]) => void) => {
    const next = [...new Set([...readIds(key), id])].slice(-100);
    try {
      globalThis.localStorage?.setItem(key, JSON.stringify({ ids: next }));
    } catch {
      /* A convenience only; the item itself is unchanged. */
    }
    set(next);
  };
  const acknowledge = (id: string) => remember(answersKey, id, setAnswered);
  const putOff = (id: string) => remember(laterKey, id, setLater);
  const act = async (question: CommandCentreQuestion, run: () => Promise<boolean> | boolean) => {
    if (working) return;
    setWorking(question.id);
    try {
      if (await run()) acknowledge(question.id);
    } finally {
      setWorking(null);
    }
  };
  const openItem = (item: CommandCentreQuestion) =>
    item.itemKind === "task"
      ? p.onOpenTask(item.itemId, item.updatedAt, p.revision)
      : item.itemKind === "project"
        ? p.onOpenProject(item.itemId, item.updatedAt, p.revision)
        : p.onOpenImperative(item.itemId, item.updatedAt, p.revision);
  const busy = working !== null;

  return (
    <section id="today-checkin" className="tp-checkin tp-checkin-plain" aria-label={`${title}: ${q.question}`}>
      <div className="tp-head">
        <h2 className="tp-label">Check-in · one question</h2>
        <button
          type="button"
          className="tp-info-button"
          aria-label="What Check-in is"
          aria-expanded={info}
          onClick={() => setInfo(v => !v)}
        >
          <Info size={18} aria-hidden="true" />
        </button>
      </div>
      {info && (
        <p className="tp-info" role="note">
          {CHECKIN_INFO}
        </p>
      )}
      <div className="tp-checkin-card">
        <p className="tp-checkin-q">{q.question}</p>
        <div className="tp-checkin-answers">
          {q.kind === "commitment" ? (
            <>
              <button
                type="button"
                className="tp-btn tp-btn-primary"
                disabled={p.readOnly || busy}
                onClick={() => void act(q, () => p.onCompleteTask(q.itemId, q.updatedAt, p.revision))}
              >
                Done
              </button>
              <button type="button" className="tp-btn" disabled={p.readOnly || busy} onClick={() => void act(q, () => openItem(q))}>
                Move
              </button>
            </>
          ) : q.kind === "placement" ? (
            <button type="button" className="tp-btn tp-btn-primary" disabled={p.readOnly || busy} onClick={() => void act(q, () => openItem(q))}>
              Link it
            </button>
          ) : (
            <>
              <button type="button" className="tp-btn tp-btn-primary" disabled={busy} onClick={() => acknowledge(q.id)}>
                Yes
              </button>
              <button type="button" className="tp-btn" disabled={busy} onClick={() => void act(q, () => openItem(q))}>
                Open
              </button>
            </>
          )}
          <button type="button" className="tp-btn" disabled={busy} onClick={() => putOff(q.id)}>
            Later
          </button>
        </div>
        {questions.length > 1 && <p className="tp-meta">{questions.length - 1} more after this</p>}
      </div>
    </section>
  );
}
