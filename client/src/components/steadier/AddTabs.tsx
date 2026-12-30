import React from "react";
import type { AddKind } from "../../domain/calendarAdd";

const KINDS: { kind: AddKind; label: string }[] = [
  { kind: "task", label: "Task" },
  { kind: "event", label: "Event" },
  { kind: "block", label: "Block" },
];

/** Task · Event · Block, at the top of the + button's box. */
export default function AddTabs({ kind, onPick }: { kind: AddKind; onPick: (kind: AddKind) => void }) {
  return (
    <div className="add-tabs" role="radiogroup" aria-label="What to add">
      {KINDS.map(k => (
        <button key={k.kind} type="button" role="radio" aria-checked={kind === k.kind} className={`ts-chip${kind === k.kind ? " on" : ""}`} onClick={() => k.kind !== kind && onPick(k.kind)}>
          {k.label}
        </button>
      ))}
    </div>
  );
}
