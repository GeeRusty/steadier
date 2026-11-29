/**
 * Web links kept with a task, an idea or a note (owner, 29 Nov 2026), mainly
 * from sharing a page into Steadier. https only, no logins in the address,
 * tracking extras removed, and anything that looks like a secret
 * (token=, session=, login…) stripped before it's kept. Claude sees what's
 * kept; nothing secret is kept.
 */
export interface ItemLink {
  url: string;
  /** The page title as shared, or "" when none came with it. */
  title: string;
}

export const LINK_URL_LIMIT = 2000;
export const LINK_TITLE_LIMIT = 300;

const TRACKING = /^(utm_[a-z]+|fbclid|gclid|dclid|gbraid|wbraid|msclkid|mc_cid|mc_eid|igshid|si|ref_src|_hsenc|_hsmi|yclid)$/i;
const SECRET = /(token|key|code|session|sess|sid|auth|user|pass|pwd|login|signature|sig)/i;

/** A safe, tidy https link, or null when it isn't one. */
export function normaliseLink(raw: string): string | null {
  const text = raw.trim();
  if (!text || text.length > LINK_URL_LIMIT * 2) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || host === "localhost" || /\.(local|internal|lan)$/.test(host) || /^[\d.]+$/.test(host) || host.startsWith("["))
    return null;
  for (const name of [...url.searchParams.keys()]) {
    if (TRACKING.test(name) || SECRET.test(name)) url.searchParams.delete(name);
  }
  // A fragment can carry a login token (#access_token=…); keep only plain anchors.
  if (url.hash && (/[=&]/.test(url.hash) || SECRET.test(url.hash))) url.hash = "";
  const out = url.toString();
  return out.length <= LINK_URL_LIMIT ? out : null;
}

const URL_IN_TEXT = /https?:\/\/[^\s<>"']+/i;

/** The first link in some text, trailing punctuation trimmed. */
export function firstLink(text: string): string | null {
  const m = text.match(URL_IN_TEXT);
  if (!m) return null;
  return m[0].replace(/[)\].,;:!?»”’]+$/, "");
}

export interface SharedIn {
  /** What to call it: the page title, else the text without the link. */
  wording: string;
  link: ItemLink | null;
  /** The full shared text, for Split when it holds several things. */
  text: string;
}

function tidy(s: string, max: number): string {
  return s.replace(/\s+/g, " ").trim().slice(0, max);
}

/** Wording for a link with no title: the site and the end of its address. */
export function wordingFromLink(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    const last = u.pathname.split("/").filter(Boolean).pop() ?? "";
    const words = decodeURIComponent(last).replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[-_+]+/g, " ").trim();
    return tidy(words && !/^\d+$/.test(words) ? `${words} (${host})` : host, LINK_TITLE_LIMIT);
  } catch {
    return "";
  }
}

/**
 * Android shares put the page title in "title" and the link inside "text"
 * (there's no separate link slot). Takes the first link out and keeps it apart.
 */
export function readShare(title: string, text: string): SharedIn {
  const rawTitle = title ?? "";
  const rawText = text ?? "";
  const found = firstLink(rawText) ?? firstLink(rawTitle);
  const url = found ? normaliseLink(found) : null;
  const textWithout = found ? rawText.replace(found, " ") : rawText;
  const titleWithout = found ? rawTitle.replace(found, " ") : rawTitle;
  const pageTitle = tidy(titleWithout, LINK_TITLE_LIMIT);
  const rest = textWithout.trim();
  let wording = pageTitle;
  if (!wording) {
    const firstLine = rest.split(/\n/).map(l => l.trim()).find(Boolean) ?? "";
    wording = tidy(firstLine, LINK_TITLE_LIMIT);
  }
  if (!wording && url) wording = wordingFromLink(url);
  return {
    wording,
    link: url ? { url, title: pageTitle } : null,
    text: rawText.slice(0, 8000),
  };
}

/** For stored records: a link or a readable failure. */
export function validateLink(value: unknown, label: string, fail: (message: string) => never): ItemLink {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(`${label} link must be an object.`);
  const v = value as Record<string, unknown>;
  const keys = Object.keys(v);
  if (keys.length !== 2 || !keys.includes("url") || !keys.includes("title")) fail(`${label} link has unknown or missing fields.`);
  if (typeof v.url !== "string" || v.url.length > LINK_URL_LIMIT || normaliseLink(v.url) !== v.url) fail(`${label} link must be a tidy https address.`);
  if (typeof v.title !== "string" || v.title.length > LINK_TITLE_LIMIT) fail(`${label} link title is too long.`);
  return { url: v.url, title: v.title };
}

/** Shown on the "Open link" row: the site name. */
export function linkHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
