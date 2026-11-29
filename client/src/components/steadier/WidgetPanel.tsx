import { useEffect, useState } from "react";
import { LayoutGrid } from "lucide-react";
import { privateOwnerJSON } from "../../lib/cloudApi";
import { formatAdelaide } from "../../../../shared/time";

type KeyInfo = { createdAt: string; lastUsedAt: string | null; expiresAt: string };

/** The Android app opens this link and stores the key privately on the phone. */
export function widgetPairLink(token: string, voiceToken = ""): string {
  const voice = voiceToken ? `&voice=${encodeURIComponent(voiceToken)}` : "";
  return `intent://pair?key=${encodeURIComponent(token)}${voice}#Intent;scheme=steadier-widget;package=com.geerusty.steadier;end`;
}

/**
 * Settings: connect the Android home screen widget. Its key reads today's
 * widget picture only; it can't see anything else or change anything.
 */
export default function WidgetPanel({ owner, active }: { owner: number; active: boolean }) {
  const [key, setKey] = useState<KeyInfo | null>(null);
  const [token, setToken] = useState("");
  const [voiceToken, setVoiceToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!active || !owner) return;
    let alive = true;
    privateOwnerJSON<{ key: KeyInfo | null }>(owner, "/api/steadier/widget-key")
      .then(r => alive && setKey(r.key))
      .catch(e => alive && setError(e instanceof Error ? e.message : "Widget status could not load."));
    return () => {
      alive = false;
    };
  }, [active, owner]);

  async function connect() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const r = await privateOwnerJSON<{ token: string; info: KeyInfo; voiceToken?: string }>(owner, "/api/steadier/widget-key", {
        method: "POST",
      });
      setToken(r.token);
      setVoiceToken(r.voiceToken ?? "");
      setKey(r.info);
      setMessage("Key made. Now tap Send to the widget.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The widget key could not be made.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await privateOwnerJSON(owner, "/api/steadier/widget-key", { method: "DELETE" });
      setKey(null);
      setToken("");
      setVoiceToken("");
      setMessage("Widget disconnected. It will show Reconnect until you connect it again.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The widget could not be disconnected.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-section" aria-labelledby="widget-title">
      <div className="section-heading">
        <h2 id="widget-title">
          <LayoutGrid size={21} /> Home screen widget
        </h2>
        <span className="badge">{key ? "Connected" : "Off"}</span>
      </div>
      <p>
        Shows the shape of today, your bookings and the weather on your Android home screen. It updates about every 15
        minutes and reads only. The mic on it can add or change things only after you say or tap yes. Task titles show on
        the home screen.
      </p>
      {!active || !owner ? (
        <p className="small muted">Use your shared personal space first; the widget reads your saved server version.</p>
      ) : (
        <>
          {key && (
            <p className="small muted">
              Connected {formatAdelaide(key.createdAt)}. Last update: {key.lastUsedAt ? formatAdelaide(key.lastUsedAt) : "not yet"}.
            </p>
          )}
          <ol className="small">
            <li>Install the latest app from the Download page (version 5 or later).</li>
            <li>Long-press your home screen, choose Widgets, and add Steadier.</li>
            <li>In the Steadier app, tap Connect widget, then Send to the widget.</li>
          </ol>
          <div className="backup-actions">
            {token ? (
              <a className="button primary" href={widgetPairLink(token, voiceToken)}>
                Send to the widget
              </a>
            ) : (
              <button className="button primary" disabled={busy} onClick={connect}>
                {key ? "Reconnect widget" : "Connect widget"}
              </button>
            )}
            {key && (
              <button className="button secondary" disabled={busy} onClick={disconnect}>
                Disconnect
              </button>
            )}
          </div>
        </>
      )}
      {message && (
        <p className="success" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
