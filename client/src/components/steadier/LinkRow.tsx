import React from "react";
import { ExternalLink } from "lucide-react";
import { linkHost, normaliseLink, type ItemLink } from "../../domain/links";

/** "Open link": opens the kept web link in the browser. Re-checked before it's a link. */
export default function LinkRow({ link }: { link: ItemLink | undefined }) {
  if (!link) return null;
  const safe = normaliseLink(link.url) === link.url ? link.url : null;
  if (!safe) return null;
  return (
    <p className="link-row">
      <a href={safe} target="_blank" rel="noopener noreferrer">
        Open link
        <ExternalLink size={14} aria-hidden="true" />
      </a>
      <span className="link-row-host">{link.title ? `${link.title} · ` : ""}{linkHost(safe)}</span>
    </p>
  );
}
