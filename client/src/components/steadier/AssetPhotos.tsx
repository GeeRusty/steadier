/**
 * Photo evidence on assets (owner-approved 2026-12-10): + Photo on every
 * entry form, a thumbnail strip per History entry, a full-size viewer you
 * swipe through, the asset's Photos view (filter by kind) and Compare (two
 * photos side by side). Quiet: grey words, no coloured icons.
 */
import React, { useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  apartText,
  assetPhotos,
  comparePair,
  photoFromUpload,
  photoKindLabel,
  photoKinds,
  removeEntryPhoto,
  setEntryPhotoDetails,
  withDetails,
  type AssetPhotoItem,
  type AssetPhotoKind,
} from "../../domain/assetPhotos";
import { MAX_LOG_PHOTOS } from "../../domain/assets";
import { MAX_PHOTO_CAPTION, type TaskPhoto } from "../../domain/photos";
import type { Asset, Workspace } from "../../domain/types";
import { originalUrl, PhotoOffline, uploadAssetPhoto } from "../../lib/photoUpload";
import { PhotoLayer } from "./PhotoMarkup";
import { PhotoThumb, SlotInputs } from "./PhotoPrompts";
import { PhotoImage } from "./TaskPhotos";

type Change = (update: (w: Workspace, at: string) => Workspace) => boolean;

export function dayText(day: string): string {
  const d = new Date(`${day.slice(0, 10)}T12:00:00`);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }) : day;
}

/** Left/right swipe on a touch screen (50 px, mostly sideways). */
export function useSwipe(onPrev: () => void, onNext: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: React.TouchEvent) => {
      const t = e.touches[0];
      start.current = { x: t.clientX, y: t.clientY };
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const s = start.current;
      start.current = null;
      const t = e.changedTouches[0];
      if (!s || !t) return;
      const dx = t.clientX - s.x;
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(t.clientY - s.y) * 1.5) return;
      if (dx > 0) onPrev();
      else onNext();
    },
  };
}

// ---- Form field ----

/**
 * + Photo (camera) or From gallery, up to 10. Each photo: optional caption
 * and date taken (read from the photo, editable). The original is kept on the
 * server; location is removed unless the owner keeps it.
 */
export function EntryPhotoField({
  photos,
  onChange,
  keepLocation,
  disabled,
  hint,
}: {
  photos: TaskPhoto[];
  onChange: (next: TaskPhoto[]) => void;
  keepLocation: boolean;
  disabled?: boolean;
  hint?: string;
}) {
  const [busy, setBusy] = useState(0);
  const [problem, setProblem] = useState("");
  const latest = useRef(photos);
  latest.current = photos;
  const pick = async (file: File) => {
    setBusy(n => n + 1);
    setProblem("");
    try {
      const up = await uploadAssetPhoto(file, keepLocation);
      const next = [...latest.current, photoFromUpload(up, new Date().toISOString())].slice(0, MAX_LOG_PHOTOS);
      latest.current = next;
      onChange(next);
    } catch (error) {
      setProblem(error instanceof PhotoOffline ? "The photo needs a connection. Save without it, or try again." : error instanceof Error ? error.message : "The photo couldn't be saved.");
    } finally {
      setBusy(n => n - 1);
    }
  };
  const update = (id: string, details: { caption?: string; takenAt?: string | null }) =>
    onChange(photos.map(p => (p.id === id ? withDetails(p, details) ?? p : p)));
  const full = photos.length >= MAX_LOG_PHOTOS;
  return (
    <div className="ap-field">
      <span className="lv-field">Photos{hint ? ` · ${hint}` : ""}</span>
      {photos.map((p, i) => (
        <div key={p.id} className="ap-row">
          <PhotoThumb photo={p} />
          <span className="ap-row-fields">
            <label className="ap-small" htmlFor={`ap-cap-${p.id}`}>Caption (optional)</label>
            <input id={`ap-cap-${p.id}`} maxLength={MAX_PHOTO_CAPTION} defaultValue={p.caption ?? ""} onBlur={e => update(p.id, { caption: e.target.value })} />
            <label className="ap-small" htmlFor={`ap-day-${p.id}`}>Taken</label>
            <input id={`ap-day-${p.id}`} type="date" value={(p.takenAt ?? "").slice(0, 10)} onChange={e => update(p.id, { takenAt: e.target.value || null })} />
            <button type="button" className="lv-link" disabled={disabled} onClick={() => onChange(photos.filter(x => x.id !== p.id))} aria-label={`Remove photo ${i + 1}`}>
              Remove
            </button>
          </span>
        </div>
      ))}
      <SlotInputs onPick={file => void pick(file)}>
        {open => (
          <span className="lv-row-actions">
            <button type="button" className="tp-btn" disabled={disabled || full} onClick={open.camera}>
              {busy ? "Saving photo…" : "+ Photo"}
            </button>
            <button type="button" className="lv-link" disabled={disabled || full} onClick={open.gallery}>
              From gallery
            </button>
            {full && <span className="lv-meta">{MAX_LOG_PHOTOS} is the most for one entry.</span>}
          </span>
        )}
      </SlotInputs>
      {problem && <span className="lv-meta" role="alert">{problem}</span>}
    </div>
  );
}

// ---- History strip ----

/** Small thumbnails under a History entry; each opens the viewer. */
export function PhotoStrip({ photos, onOpen }: { photos: TaskPhoto[]; onOpen: (photoId: string) => void }) {
  if (!photos.length) return null;
  return (
    <span className="ph-slots ph-history ap-strip">
      {photos.map((p, i) => (
        <button key={p.id} type="button" className="ap-thumb" aria-label={`Open photo ${i + 1} of ${photos.length}`} onClick={() => onOpen(p.id)}>
          <PhotoThumb photo={p} />
        </button>
      ))}
    </span>
  );
}

// ---- Viewer ----

function metaLine(item: AssetPhotoItem): string {
  const parts = [photoKindLabel(item.kind), item.photo.takenAt ? `taken ${dayText(item.day)}` : `logged ${dayText(item.day)}`];
  return parts.join(" · ");
}

/** Full size, swipe or ‹ › between photos; caption, date taken, original, remove. */
export function AssetPhotoViewer({
  asset,
  items,
  startId,
  readOnly,
  change,
  onClose,
}: {
  asset: Asset;
  items: AssetPhotoItem[];
  startId: string;
  readOnly: boolean;
  change: Change;
  onClose: () => void;
}) {
  const [currentId, setCurrentId] = useState(startId);
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState("");
  const index = Math.max(0, items.findIndex(i => i.photo.id === currentId));
  const item = items[index];
  const go = (to: number) => {
    if (to < 0 || to >= items.length) return;
    setEditing(false);
    setCurrentId(items[to].photo.id);
  };
  const swipe = useSwipe(() => go(index - 1), () => go(index + 1));
  if (!item) return null;
  const save = (form: HTMLFormElement) => {
    const data = new FormData(form);
    const ok = change((w, at) =>
      setEntryPhotoDetails(w, asset.id, item.source, item.entryId, item.photo.id, { caption: String(data.get("caption") ?? ""), takenAt: String(data.get("taken") ?? "") || null }, at)
    );
    if (ok) setEditing(false);
    else setProblem("Not saved. Check the date and sync, then try again.");
  };
  const remove = () => {
    if (!window.confirm("Remove this photo from the entry? It's kept in backups for 30 days, then removed.")) return;
    const next = items[index + 1] ?? items[index - 1];
    if (!change((w, at) => removeEntryPhoto(w, asset.id, item.source, item.entryId, item.photo.id, at))) return setProblem("Not removed. Check sync and try again.");
    if (next) setCurrentId(next.photo.id);
    else onClose();
  };
  return (
    <PhotoLayer label={`Photos of ${asset.name}`} onClose={onClose}>
      <div className="ph-vbar">
        <button type="button" className="ph-vbtn" aria-label="Close photos" onClick={onClose}>
          <X size={22} aria-hidden="true" />
        </button>
        <span className="ph-vtitle">{asset.name}</span>
      </div>
      <div className="ph-stage" {...swipe}>
        {items.length > 1 && (
          <button type="button" className="ph-vbtn ph-prev" aria-label="Previous photo" disabled={index === 0} onClick={() => go(index - 1)}>
            <ChevronLeft size={26} aria-hidden="true" />
          </button>
        )}
        <PhotoImage photo={item.photo} />
        {items.length > 1 && (
          <button type="button" className="ph-vbtn ph-next" aria-label="Next photo" disabled={index === items.length - 1} onClick={() => go(index + 1)}>
            <ChevronRight size={26} aria-hidden="true" />
          </button>
        )}
      </div>
      <p className="ph-vnote">
        {items.length > 1 ? `${index + 1} of ${items.length} · ` : ""}
        {metaLine(item)}
      </p>
      {item.photo.caption && <p className="ph-vnote ap-caption">{item.photo.caption}</p>}
      {editing ? (
        <form
          className="ph-vbody ap-edit"
          onSubmit={e => {
            e.preventDefault();
            save(e.currentTarget);
          }}
        >
          <label htmlFor="ap-v-cap">Caption</label>
          <input id="ap-v-cap" name="caption" maxLength={MAX_PHOTO_CAPTION} defaultValue={item.photo.caption ?? ""} />
          <label htmlFor="ap-v-day">Date taken</label>
          <input id="ap-v-day" name="taken" type="date" defaultValue={(item.photo.takenAt ?? "").slice(0, 10)} />
          <span className="ph-vactions">
            <button type="submit" className="ph-vbtn ph-wide">Save</button>
            <button type="button" className="ph-vbtn ph-wide" onClick={() => setEditing(false)}>Cancel</button>
          </span>
        </form>
      ) : (
        <div className="ph-vbody">
          <span className="ph-vactions">
            {!readOnly && (
              <button type="button" className="ph-vbtn ph-wide" onClick={() => setEditing(true)}>
                Caption and date
              </button>
            )}
            <a className="ph-vbtn ph-wide" href={originalUrl(item.photo.hash)} download>
              Original
            </a>
            {!readOnly && (
              <button type="button" className="ph-vbtn ph-wide" onClick={remove}>
                Remove
              </button>
            )}
          </span>
        </div>
      )}
      {problem && <p className="ph-vnote" role="alert">{problem}</p>}
    </PhotoLayer>
  );
}

// ---- Compare ----

function CompareView({ asset, pair, onClose }: { asset: Asset; pair: [AssetPhotoItem, AssetPhotoItem]; onClose: () => void }) {
  const [older, newer] = comparePair(pair[0], pair[1]);
  return (
    <PhotoLayer label={`Compare photos of ${asset.name}`} onClose={onClose}>
      <div className="ph-vbar">
        <button type="button" className="ph-vbtn" aria-label="Close compare" onClick={onClose}>
          <X size={22} aria-hidden="true" />
        </button>
        <span className="ph-vtitle">Compare · {apartText(older.day, newer.day)}</span>
      </div>
      <div className="ph-pair">
        {[older, newer].map(item => (
          <figure key={item.photo.id}>
            <PhotoImage photo={item.photo} />
            <figcaption>
              <b>{dayText(item.day)}</b> · {photoKindLabel(item.kind)}
              {item.photo.caption ? <span className="ap-small-on-dark">{item.photo.caption}</span> : null}
            </figcaption>
          </figure>
        ))}
      </div>
    </PhotoLayer>
  );
}

// ---- Photos view ----

/** Every photo for the asset, newest first; filter by kind; Compare two. */
export function AssetPhotosPanel({ asset, readOnly, change, onClose }: { asset: Asset; readOnly: boolean; change: Change; onClose: () => void }) {
  const all = useMemo(() => assetPhotos(asset), [asset]);
  const kinds = photoKinds(all);
  const [filter, setFilter] = useState<AssetPhotoKind | "all">("all");
  const [comparing, setComparing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [pair, setPair] = useState<[AssetPhotoItem, AssetPhotoItem] | null>(null);
  const items = filter === "all" ? all : all.filter(i => i.kind === filter);
  const tap = (item: AssetPhotoItem) => {
    if (!comparing) return setOpen(item.photo.id);
    const next = picked.includes(item.photo.id) ? picked.filter(id => id !== item.photo.id) : [...picked, item.photo.id].slice(-2);
    setPicked(next);
    if (next.length === 2) {
      const [a, b] = next.map(id => all.find(i => i.photo.id === id)!);
      setPair([a, b]);
    }
  };
  return (
    <section className="lv-card ap-panel" aria-labelledby={`ap-title-${asset.id}`}>
      <span className="lv-row-head">
        <h3 id={`ap-title-${asset.id}`} className="lv-subheading">Photos ({all.length})</h3>
        <span className="lv-row-actions">
          {all.length >= 2 && (
            <button
              type="button"
              className="lv-link"
              aria-pressed={comparing}
              onClick={() => {
                setComparing(c => !c);
                setPicked([]);
              }}
            >
              {comparing ? "Done comparing" : "Compare"}
            </button>
          )}
          <button type="button" className="lv-link" onClick={onClose}>Close</button>
        </span>
      </span>
      {comparing && <span className="lv-meta">Tap two photos to see them side by side.</span>}
      {kinds.length > 1 && (
        <fieldset className="lv-kind">
          <legend className="sr-only">Show</legend>
          {(["all", ...kinds] as const).map(k => (
            <button key={k} type="button" className={`lv-seg${filter === k ? " on" : ""}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {k === "all" ? "All" : photoKindLabel(k)}
            </button>
          ))}
        </fieldset>
      )}
      {items.length === 0 ? (
        <span className="lv-meta">No photos yet. Add them on any entry: + Log entry, Log it done, Record check or + Reading.</span>
      ) : (
        <ul className="ap-grid">
          {items.map(item => (
            <li key={item.photo.id}>
              <button
                type="button"
                className={`ap-tile${picked.includes(item.photo.id) ? " is-picked" : ""}`}
                aria-pressed={comparing ? picked.includes(item.photo.id) : undefined}
                aria-label={`${metaLine(item)}${item.photo.caption ? `: ${item.photo.caption}` : ""}`}
                onClick={() => tap(item)}
              >
                <PhotoThumb photo={item.photo} />
                <span className="ap-small">{dayText(item.day)} · {photoKindLabel(item.kind)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <AssetPhotoViewer asset={asset} items={items} startId={open} readOnly={readOnly} change={change} onClose={() => setOpen(null)} />}
      {pair && (
        <CompareView
          asset={asset}
          pair={pair}
          onClose={() => {
            setPair(null);
            setPicked([]);
          }}
        />
      )}
    </section>
  );
}
