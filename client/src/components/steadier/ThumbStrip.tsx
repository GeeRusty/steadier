import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { scrollForThumb, stripNeeded, thumbGeometry } from "../../domain/calendarTouch";

/** The element that scrolls the page around `from` (the calendar in Month and Board). */
export function pageScroller(from: HTMLElement | null): HTMLElement {
  let el = from?.parentElement ?? null;
  while (el) {
    const style = window.getComputedStyle(el);
    if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight) return el;
    el = el.parentElement;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

interface Props {
  /**
   * "box": scrolls the element `target` gives (Day, 3-day, Week grid).
   * "page": scrolls the page, for content in `content` (Month, Board).
   */
  kind: "box" | "page";
  target?: () => HTMLElement | null;
  content?: () => HTMLElement | null;
  /** Words on the thumb while it's held ("4 pm", "8 Dec"). */
  label: () => string;
  ariaLabel: string;
  /** Re-measure when the view changes. */
  watch: unknown;
  onShownChange?: (shown: boolean) => void;
}

/**
 * Calendar thumb strip (2026-11-30): a column down the right edge, shown only
 * when the view is taller than the screen. It sits beside the calendar, never
 * over it, so it never covers an event. Drag the handle or tap the track.
 */
export default function ThumbStrip({ kind, target, content, label, ariaLabel, watch, onShownChange }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [thumb, setThumb] = useState({ top: 0, height: 64 });
  const [held, setHeld] = useState<string | null>(null);
  const grab = useRef<{ pointerId: number; offset: number } | null>(null);

  const scroller = useCallback((): HTMLElement | null => {
    if (kind === "box") return target?.() ?? null;
    return pageScroller(content?.() ?? trackRef.current);
  }, [kind, target, content]);

  /** For the page: how far the page scrolls and how much of it the screen shows. */
  const measure = useCallback(() => {
    const el = scroller();
    const track = trackRef.current;
    if (!el) return null;
    const visible = kind === "page" && el === document.scrollingElement ? window.innerHeight : el.clientHeight;
    return { el, visible, trackHeight: track?.clientHeight ?? 0 };
  }, [scroller, kind]);

  const refresh = useCallback(() => {
    const m = measure();
    if (!m) return;
    const { el, visible, trackHeight } = m;
    const needed =
      kind === "box"
        ? stripNeeded(el.scrollHeight, el.clientHeight)
        : stripNeeded(content?.()?.offsetHeight ?? 0, visible);
    setShown(prev => (prev === needed ? prev : needed));
    if (trackHeight > 0) setThumb(thumbGeometry(el.scrollTop, el.scrollHeight, visible, trackHeight));
  }, [measure, kind, content]);

  useEffect(() => {
    onShownChange?.(shown);
    // The track mounts once shown: place the thumb on it.
    if (shown) refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, onShownChange]);

  useEffect(() => {
    refresh();
    const el = scroller();
    const scrollSource: HTMLElement | Window | null =
      el && el === document.scrollingElement ? window : el;
    scrollSource?.addEventListener("scroll", refresh, { passive: true });
    window.addEventListener("resize", refresh);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(refresh);
    const watched = kind === "box" ? el?.firstElementChild : content?.();
    if (observer && watched) observer.observe(watched);
    if (observer && el) observer.observe(el);
    return () => {
      scrollSource?.removeEventListener("scroll", refresh);
      window.removeEventListener("resize", refresh);
      observer?.disconnect();
    };
  }, [refresh, scroller, kind, content, watch]);

  const scrollToThumbTop = (thumbTop: number) => {
    const m = measure();
    if (!m) return;
    m.el.scrollTop = scrollForThumb(thumbTop, thumb.height, m.trackHeight, m.el.scrollHeight, m.visible);
  };

  const onDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const track = trackRef.current;
    if (!track) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = track.getBoundingClientRect();
    const y = event.clientY - rect.top;
    const onThumb = y >= thumb.top && y <= thumb.top + thumb.height;
    // Tapping the track jumps the handle there, centred under the thumb.
    const offset = onThumb ? y - thumb.top : thumb.height / 2;
    if (!onThumb) scrollToThumbTop(y - offset);
    grab.current = { pointerId: event.pointerId, offset };
    try {
      track.setPointerCapture(event.pointerId);
    } catch {
      /* an old browser: the drag still works while the finger stays on the strip */
    }
    setHeld(label());
  };
  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = grab.current;
    const track = trackRef.current;
    if (!g || !track || g.pointerId !== event.pointerId) return;
    event.preventDefault();
    scrollToThumbTop(event.clientY - track.getBoundingClientRect().top - g.offset);
    setHeld(label());
  };
  const onUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (grab.current?.pointerId !== event.pointerId) return;
    grab.current = null;
    setHeld(null);
  };

  const onKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const el = scroller();
    if (!el) return;
    const page = Math.max(40, el.clientHeight * 0.8);
    const moves: Record<string, number> = { ArrowDown: 60, ArrowUp: -60, PageDown: page, PageUp: -page };
    if (event.key === "Home") el.scrollTop = 0;
    else if (event.key === "End") el.scrollTop = el.scrollHeight;
    else if (moves[event.key] !== undefined) el.scrollTop += moves[event.key];
    else return;
    event.preventDefault();
  };

  if (!shown) return null;
  const m = measure();
  const range = m ? Math.max(1, m.el.scrollHeight - m.visible) : 1;
  const value = m ? Math.round((m.el.scrollTop / range) * 100) : 0;
  return (
    <div className={`thumb-strip thumb-strip-${kind}`}>
      <div
        ref={trackRef}
        className="thumb-strip-track"
        role="scrollbar"
        aria-label={ariaLabel}
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        tabIndex={0}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
      >
        <div
          className={`thumb-strip-thumb${held !== null ? " held" : ""}`}
          style={{ top: thumb.top, height: thumb.height }}
          aria-hidden="true"
        >
          {held !== null ? <span className="thumb-strip-label">{held}</span> : (
            <>
              <i />
              <i />
              <i />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
