/**
 * What opens when something is shared into Steadier: the + capture sheet's
 * look with Task · Idea · Note. Nothing is saved until Save (no autosave).
 * Several things in the text offer Split, as Paste anything does. A shared
 * photo first asks: Task photo or Scan bill.
 */
import React, { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import PasteSplitPanel from "./PasteSplitPanel";
import { looksLikeSeveralThings } from "../../domain/pasteSplit";
import { linkHost, type ItemLink } from "../../domain/links";
import { shareExtra, type PendingShare, type ShareKind } from "../../domain/shareIn";
import type { Task, Workspace } from "../../domain/types";

export interface ShareSheetProps {
  share: PendingShare;
  /** The shared photo, once read from the share inbox. */
  photo: File | null;
  tasks: Task[];
  /** "Capturing to Kingston", when a session is on. */
  captureProject: string | null;
  canSave: boolean;
  onSave: (kind: ShareKind, wording: string, link: ItemLink | null, extra: string) => boolean;
  onApplyMany: (change: (w: Workspace) => Workspace) => boolean | void;
  onPhotoTask: (file: File, wording: string) => void;
  onScanBill: (file: File) => void;
  onClose: () => void;
}

const SAVE_LABEL: Record<ShareKind, string> = { task: "Save task", idea: "Save to Front of Mind", note: "Save note" };

export default function ShareSheet(p: ShareSheetProps) {
  const [wording, setWording] = useState(p.share.wording);
  const [kind, setKind] = useState<ShareKind>("task");
  const [link, setLink] = useState<ItemLink | null>(p.share.link);
  const extra = useMemo(() => shareExtra(p.share), [p.share]);
  const several = !p.share.photo && looksLikeSeveralThings(extra || p.share.text);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!p.photo) return;
    const url = URL.createObjectURL(p.photo);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [p.photo]);

  const save = () => {
    if (!p.canSave || !wording.trim()) return;
    if (p.onSave(kind, wording, link, extra)) p.onClose();
  };

  return (
    <Dialog open onOpenChange={open => !open && p.onClose()}>
      <DialogContent className="capture-dialog share-sheet">
        <div className="eyebrow">SHARED INTO STEADIER</div>
        <DialogTitle className="dialog-heading">Keep it for later.</DialogTitle>
        <DialogDescription>Nothing is saved until you tap Save.</DialogDescription>

        {p.share.photo ? (
          <div className="share-photo">
            {photoUrl ? <img src={photoUrl} alt="The shared photo" className="share-photo-img" /> : <p className="small muted">Getting the photo…</p>}
            <label className="field">
              Words for the task (optional)
              <input type="text" value={wording} maxLength={300} onChange={e => setWording(e.target.value)} placeholder="Photo job" />
            </label>
            <p className="small muted">What is this photo for?</p>
            <div className="share-actions">
              <button type="button" className="tp-big" disabled={!p.canSave || !p.photo} onClick={() => p.photo && p.onPhotoTask(p.photo, wording)}>
                Task photo
              </button>
              <button type="button" className="tp-big tp-big--second" disabled={!p.canSave || !p.photo} onClick={() => p.photo && p.onScanBill(p.photo)}>
                Scan bill
              </button>
            </div>
            <p className="small muted">Task photo starts a new task, not ready yet, with the location removed. Scan bill reads it once and never keeps the photo.</p>
          </div>
        ) : (
          <>
            {kind === "task" && p.captureProject && <p className="capture-session-line small muted">Capturing to {p.captureProject}</p>}
            <label className="field">
              Wording
              <textarea rows={2} value={wording} maxLength={300} onChange={e => setWording(e.target.value)} />
            </label>
            {link && (
              <div className="share-link">
                <span className="share-link-label">Link</span>
                <a href={link.url} target="_blank" rel="noopener noreferrer" className="share-link-open">
                  {linkHost(link.url)}
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
                <button type="button" className="tp-link share-link-remove" onClick={() => setLink(null)}>
                  Remove link
                </button>
              </div>
            )}
            {extra && (
              <p className="small muted share-extra">
                Also shared: “{extra.length > 140 ? `${extra.slice(0, 137)}…` : extra}” {kind === "note" ? "(goes in the note)" : "(goes in the notes)"}
              </p>
            )}
            <div className="capture-kind share-kind" role="radiogroup" aria-label="Save as">
              {(["task", "idea", "note"] as ShareKind[]).map(k => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  className={`card-btn card-btn--wide${kind === k ? " is-picked" : ""}`}
                  onClick={() => setKind(k)}
                >
                  {k === "task" ? "Task" : k === "idea" ? "Idea" : "Note"}
                </button>
              ))}
            </div>
            {several && <PasteSplitPanel text={extra || p.share.text} tasks={p.tasks} onApply={p.onApplyMany} onSaved={p.onClose} />}
            {!p.canSave && <p className="small muted">Getting your latest copy before saving…</p>}
            <div className="share-actions">
              <button type="button" className="tp-big" disabled={!p.canSave || !wording.trim()} onClick={save}>
                {SAVE_LABEL[kind]}
              </button>
              <button type="button" className="tp-big tp-big--second" onClick={p.onClose}>
                Cancel
              </button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
