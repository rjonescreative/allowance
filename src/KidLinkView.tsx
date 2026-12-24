import { CSSProperties, useCallback, useEffect, useState } from "react";
import { api, ApiError, KidTx, LinkKid, money, signedMoney } from "./api";
import { Avatar, Sheet } from "./ui";
import { ACCENTS, accentOf, BACKGROUNDS, backgroundOf, EMOJIS, KidTheme, readable } from "./themes";

/** A kid's private page at /k/<code>: their photo and total, styled the way they like. */
export function KidLinkView({ code }: { code: string }) {
  const [kid, setKid] = useState<LinkKid | null>(null);
  const [gone, setGone] = useState(false);
  const [editing, setEditing] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    // Home Screen: start at this link (not the sign-in page) and use the kid's name.
    document.querySelector('link[rel="manifest"]')?.setAttribute("href", `/api/link/${code}/manifest`);
  }, [code]);

  const load = useCallback(() => {
    api.link(code).then(
      (k) => {
        setKid(k);
        setGone(false);
        document.title = `${k.name}'s Allowance`;
        document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute("content", k.name);
      },
      (e) => e instanceof ApiError && e.status === 404 && setGone(true),
    );
  }, [code]);

  useEffect(() => {
    load();
    const onVis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [load]);

  // Paint the browser chrome (status bar area) to match.
  const bg = kid ? backgroundOf(kid.theme) : BACKGROUNDS[0];
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg.base);
    document.body.style.background = bg.base;
    return () => {
      document.body.style.background = "";
    };
  }, [bg.base]);

  if (gone) {
    return (
      <main className="kid-view">
        <img src="/icon.svg" alt="" className="login-icon" />
        <p className="hint">This link doesn't work anymore. Ask a grown-up for a new one.</p>
      </main>
    );
  }
  if (!kid) return <main className="kid-view" />;

  const accent = accentOf(kid.theme);
  const totalColor = readable(accent, bg) ? accent.color : bg.ink;
  const style = { "--kid-bg": bg.bg, "--kid-ink": bg.ink, "--kid-muted": bg.muted, "--kid-accent": totalColor } as CSSProperties;

  const save = (theme: KidTheme) => {
    setKid({ ...kid, theme }); // show it right away
    api.saveLinkTheme(code, theme).catch(() => load());
  };

  return (
    <main className="kid-view themed" style={style}>
      {kid.theme.emoji && (
        <div className="kid-emoji-rain" aria-hidden>
          {Array.from({ length: 10 }, (_, i) => (
            <span key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i * 1.3) % 9}s`, fontSize: `${22 + ((i * 7) % 18)}px` }}>
              {kid.theme.emoji}
            </span>
          ))}
        </div>
      )}

      <div className="kid-photo-ring">
        {kid.photoUpdated ? (
          <img className="avatar" src={`/api/link/${code}/photo?v=${kid.photoUpdated}`} alt={kid.name} style={{ width: 220, height: 220 }} />
        ) : (
          <Avatar kid={{ id: kid.id, name: kid.name, photoUpdated: null }} size={220} />
        )}
        {kid.theme.emoji && <span className="kid-badge">{kid.theme.emoji}</span>}
      </div>
      <h1 className="kid-name">{kid.name}</h1>
      <p className="kid-total">{money(kid.balanceCents)}</p>

      <button className="kid-history-btn" onClick={() => setShowHistory(true)}>
        History
      </button>
      <button className="kid-customize" onClick={() => setEditing(true)} aria-label="Make it yours">
        🎨
      </button>

      {showHistory && <KidHistory code={code} name={kid.name} total={kid.balanceCents} onClose={() => setShowHistory(false)} />}

      {editing && <Customize theme={kid.theme} onChange={save} onClose={() => setEditing(false)} />}
    </main>
  );
}

function Customize({ theme, onChange, onClose }: { theme: KidTheme; onChange: (t: KidTheme) => void; onClose: () => void }) {
  const bg = backgroundOf(theme);

  return (
    <Sheet title="Make it yours" onClose={onClose}>
      <section className="pick">
        <h3>Background</h3>
        <div className="swatches">
          {BACKGROUNDS.map((b) => (
            <button
              key={b.id}
              className={`swatch bg ${theme.bg === b.id ? "on" : ""}`}
              style={{ background: b.bg }}
              onClick={() => onChange({ ...theme, bg: b.id })}
              aria-label={b.label}
              aria-pressed={theme.bg === b.id}
            />
          ))}
        </div>
      </section>

      <section className="pick">
        <h3>Money color</h3>
        <div className="swatches">
          {ACCENTS.map((a) => {
            const ok = readable(a, bg);
            return (
              <button
                key={a.id}
                className={`swatch dot ${theme.accent === a.id ? "on" : ""}`}
                style={{ background: a.color }}
                disabled={!ok}
                title={ok ? a.label : `${a.label} is hard to read on this background`}
                onClick={() => onChange({ ...theme, accent: a.id })}
                aria-label={a.label}
                aria-pressed={theme.accent === a.id}
              />
            );
          })}
        </div>
      </section>

      <section className="pick">
        <h3>Favorite emoji</h3>
        <div className="swatches">
          <button
            className={`swatch emoji none ${theme.emoji === null ? "on" : ""}`}
            onClick={() => onChange({ ...theme, emoji: null })}
            aria-label="No emoji"
            aria-pressed={theme.emoji === null}
          >
            ⊘
          </button>
          {EMOJIS.map((e) => (
            <button
              key={e}
              className={`swatch emoji ${theme.emoji === e ? "on" : ""}`}
              onClick={() => onChange({ ...theme, emoji: e })}
              aria-pressed={theme.emoji === e}
            >
              {e}
            </button>
          ))}
        </div>
      </section>
    </Sheet>
  );
}

const dayFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });

/** Read-only list of this kid's own money changes. */
function KidHistory({ code, name, total, onClose }: { code: string; name: string; total: number; onClose: () => void }) {
  const [rows, setRows] = useState<KidTx[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);

  const load = useCallback(
    async (before?: KidTx) => {
      setLoading(true);
      try {
        const page = await api.linkTransactions(code, before);
        setRows((r) => (before ? [...r, ...page] : page));
        setMore(page.length === 100);
      } finally {
        setLoading(false);
      }
    },
    [code],
  );

  useEffect(() => {
    load();
  }, [load]);

  const groups: { day: string; items: KidTx[] }[] = [];
  for (const tx of rows) {
    const day = dayFmt.format(new Date(tx.createdAt));
    const last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(tx);
    else groups.push({ day, items: [tx] });
  }

  return (
    <Sheet title={`${name}'s history`} onClose={onClose}>
      <p className="muted center">
        Total now <strong>{money(total)}</strong>
      </p>
      {!loading && rows.length === 0 && <p className="muted center">Nothing here yet.</p>}
      {groups.map((g) => (
        <section key={g.day} className="tx-day">
          <h3>{g.day}</h3>
          <ul className="tx-list">
            {g.items.map((tx) => (
              <li key={tx.id} className="tx">
                <div className="tx-main">
                  <span className="tx-note">{tx.note}</span>
                </div>
                <span className="tx-money">
                  <span className={`tx-amt ${tx.amountCents < 0 ? "neg" : "pos"}`}>{signedMoney(tx.amountCents)}</span>
                  <span className="tx-bal">{money(tx.balanceAfterCents)}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {loading && <p className="muted center">Loading…</p>}
      {more && !loading && (
        <button className="btn ghost full" onClick={() => load(rows[rows.length - 1])}>
          Show older
        </button>
      )}
    </Sheet>
  );
}
