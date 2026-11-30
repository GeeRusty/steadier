/**
 * Calendar on a phone (2026-11-30): a swipe always scrolls, an event moves
 * only after a long press, moves snap to 15 minutes, and a thumb strip on
 * the right edge scrolls the view. Pure helpers, so they can be tested.
 */

/** How long a finger must rest on an event before it lifts. */
export const LONG_PRESS_MS = 450;
/** A finger that moves further than this before the long press is scrolling. */
export const PRESS_SLOP_PX = 8;
/** Moves and resizes land on quarter hours. */
export const MOVE_SNAP_MINUTES = 15;
/** Near the top or bottom edge (px), a lifted event scrolls the view. */
export const EDGE_PX = 56;
/** Fastest edge scroll, px per frame. */
export const EDGE_MAX_STEP = 14;
/** The strip's thumb is never shorter than this (px), so a thumb can find it. */
export const THUMB_MIN_PX = 64;
/** The strip shows only when the view is taller than its box by more than this (px). */
export const STRIP_SHOW_EXTRA_PX = 24;

export function snapToQuarter(minutes: number): number {
  return Math.round(minutes / MOVE_SNAP_MINUTES) * MOVE_SNAP_MINUTES;
}

/**
 * Where a lifted event lands. dyPx counts the finger's travel plus any
 * scrolling since it lifted. A move snaps the new start to a quarter hour;
 * a resize snaps the new end, never shorter than 15 minutes.
 */
export function draggedSlot(
  slot: { start: number; minutes: number },
  kind: "move" | "resize",
  dyPx: number,
  pxPerMinute: number
): { start: number; minutes: number } {
  const delta = dyPx / pxPerMinute;
  if (kind === "move") {
    const start = Math.max(0, Math.min(24 * 60 - MOVE_SNAP_MINUTES, snapToQuarter(slot.start + delta)));
    return { start, minutes: slot.minutes };
  }
  const end = snapToQuarter(slot.start + slot.minutes + delta);
  return { start: slot.start, minutes: Math.max(MOVE_SNAP_MINUTES, end - slot.start) };
}

/**
 * Edge auto-scroll while an event is lifted: negative scrolls up, positive
 * down, 0 for none. Faster the closer the finger is to the edge. Above the
 * box's top (over the Moving bar) it does not scroll, so dropping on Cancel
 * stays calm.
 */
export function edgeScrollStep(pointerY: number, boxTop: number, boxBottom: number): number {
  if (pointerY < boxTop - 8) return 0;
  if (pointerY < boxTop + EDGE_PX) {
    const depth = Math.min(1, (boxTop + EDGE_PX - pointerY) / EDGE_PX);
    return -Math.max(2, Math.round(depth * EDGE_MAX_STEP));
  }
  if (pointerY > boxBottom - EDGE_PX) {
    const depth = Math.min(1, (pointerY - (boxBottom - EDGE_PX)) / EDGE_PX);
    return Math.max(2, Math.round(depth * EDGE_MAX_STEP));
  }
  return 0;
}

/** Whether the strip is worth showing: the content is taller than its box. */
export function stripNeeded(scrollHeight: number, clientHeight: number): boolean {
  return scrollHeight > clientHeight + STRIP_SHOW_EXTRA_PX;
}

/** The thumb's size and place on a track, from the scroll position. */
export function thumbGeometry(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
  trackHeight: number
): { top: number; height: number } {
  const range = Math.max(1, scrollHeight - clientHeight);
  const height = Math.min(trackHeight, Math.max(THUMB_MIN_PX, (clientHeight / Math.max(1, scrollHeight)) * trackHeight));
  const fraction = Math.max(0, Math.min(1, scrollTop / range));
  return { top: fraction * (trackHeight - height), height };
}

/** The scroll position for a thumb whose top sits at thumbTop on the track. */
export function scrollForThumb(
  thumbTop: number,
  thumbHeight: number,
  trackHeight: number,
  scrollHeight: number,
  clientHeight: number
): number {
  const travel = Math.max(1, trackHeight - thumbHeight);
  const fraction = Math.max(0, Math.min(1, thumbTop / travel));
  return fraction * Math.max(0, scrollHeight - clientHeight);
}

/** "4 pm", "11 am", "12 pm": the hour label on the thumb. */
export function hourLabel(minutes: number): string {
  const h = Math.floor((((minutes % 1440) + 1440) % 1440) / 60);
  const twelve = h % 12 === 0 ? 12 : h % 12;
  return `${twelve} ${h < 12 ? "am" : "pm"}`;
}
