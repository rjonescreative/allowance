import { useCallback, useEffect, useState } from "react";
import { api, ApiError, guessDeviceLabel, Kid, LinkKid, linkCodeFromPath, Me, money, QuickButtons } from "./api";
import { Avatar, Toast, ToastState } from "./ui";
import { AdjustSheet, AdjustMode } from "./AdjustSheet";
import { HistorySheet } from "./HistorySheet";
import { SettingsSheet } from "./SettingsSheet";

export default function App() {
  const linkCode = linkCodeFromPath();
  return linkCode ? <KidLinkView code={linkCode} /> : <SignedInApp />;
}

function SignedInApp() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  useEffect(() => {
    api.me().then(setMe, () => setMe(null));
  }, []);

  if (me === undefined) return <div className="splash" />;
  if (me === null) return <Login onSignedIn={setMe} />;
  return <AdultView onSignedOut={() => setMe(null)} />;
}

// ---------- sign in ----------

function Login({ onSignedIn, onCancel }: { onSignedIn: (me: Me) => void; onCancel?: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onSignedIn(await api.login(password, guessDeviceLabel()));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <img src="/icon.svg" alt="" className="login-icon" />
      <h1>Kids Allowance</h1>
      <form onSubmit={submit} className="login-form">
        <label htmlFor="pw">Grown-up password</label>
        <input
          id="pw"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoFocus
        />
        {error && <p className="error">{error}</p>}
        <button className="btn primary" disabled={busy || !password}>
          {busy ? "Checking…" : "Sign in"}
        </button>
        {onCancel && (
          <button type="button" className="btn ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
      </form>
      <p className="hint">This device stays signed in. Kids: ask a grown-up to set up your device.</p>
    </main>
  );
}

// ---------- private kid link: /k/<code> ----------

function KidLinkView({ code }: { code: string }) {
  const [kid, setKid] = useState<LinkKid | null>(null);
  const [gone, setGone] = useState(false);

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

  if (gone) {
    return (
      <main className="kid-view">
        <img src="/icon.svg" alt="" className="login-icon" />
        <p className="hint">This link doesn't work anymore. Ask a grown-up for a new one.</p>
      </main>
    );
  }

  return (
    <main className="kid-view">
      {kid && (
        <>
          {kid.photoUpdated ? (
            <img className="avatar" src={`/api/link/${code}/photo?v=${kid.photoUpdated}`} alt={kid.name} style={{ width: 220, height: 220 }} />
          ) : (
            <Avatar kid={{ id: kid.id, name: kid.name, photoUpdated: null }} size={220} />
          )}
          <h1 className="kid-name">{kid.name}</h1>
          <p className={`kid-total ${kid.balanceCents < 0 ? "neg" : ""}`}>{money(kid.balanceCents)}</p>
        </>
      )}
    </main>
  );
}

// ---------- adult mode ----------

function AdultView({ onSignedOut }: { onSignedOut: () => void }) {
  const [kids, setKids] = useState<Kid[]>([]);
  const [quick, setQuick] = useState<QuickButtons | null>(null);
  const [adjust, setAdjust] = useState<{ kid: Kid; mode: AdjustMode } | null>(null);
  const [history, setHistory] = useState<string | null>(null); // kid id whose transactions are open
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [busyKid, setBusyKid] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [k, s] = await Promise.all([api.kids(), api.settings()]);
      setKids(k);
      setQuick(s.quickButtons);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) onSignedOut();
    }
  }, [onSignedOut]);

  useEffect(() => {
    load();
    const onVis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [load]);

  const setBalance = (kidId: string, balanceCents: number) =>
    setKids((ks) => ks.map((k) => (k.id === kidId ? { ...k, balanceCents } : k)));

  const record = async (kid: Kid, amountCents: number, note: string) => {
    setBusyKid(kid.id);
    try {
      const { balanceCents } = await api.addTx(kid.id, amountCents, note);
      setBalance(kid.id, balanceCents);
      setToast({
        key: Date.now(),
        text: `${amountCents > 0 ? "Added" : "Took"} ${money(Math.abs(amountCents))} ${amountCents > 0 ? "to" : "from"} ${kid.name} · ${note}`,
      });
    } catch (e) {
      setToast({ key: Date.now(), text: e instanceof Error ? e.message : "Could not save", error: true });
    } finally {
      setBusyKid(null);
    }
  };

  return (
    <div className="adult">
      <header className="topbar">
        <h1>Kids Allowance</h1>
        <div className="topbar-actions">
          <button className="icon-btn" aria-label="Settings" onClick={() => setSettingsOpen(true)}>
            <GearIcon />
          </button>
        </div>
      </header>

      <main className="kid-grid">
        {kids.map((kid) => (
          <section key={kid.id} className="kid-card">
            <div className="kid-card-head">
              <Avatar kid={kid} size={88} />
              <div>
                <h2>{kid.name}</h2>
                <p className={`balance ${kid.balanceCents < 0 ? "neg" : ""}`}>{money(kid.balanceCents)}</p>
              </div>
            </div>
            <div className="adjust-row">
              <button
                className="btn add"
                disabled={!quick || busyKid === kid.id}
                onClick={() => quick && record(kid, quick.add.amountCents, quick.add.note)}
                title={quick ? `${quick.add.note}` : ""}
              >
                +{quick ? shortMoney(quick.add.amountCents) : ""}
              </button>
              <button className="btn add outline" onClick={() => setAdjust({ kid, mode: "add" })} aria-label={`Add money to ${kid.name}`}>
                +
              </button>
              <button className="btn sub outline" onClick={() => setAdjust({ kid, mode: "subtract" })} aria-label={`Take money from ${kid.name}`}>
                −
              </button>
              <button
                className="btn sub"
                disabled={!quick || busyKid === kid.id}
                onClick={() => quick && record(kid, -quick.subtract.amountCents, quick.subtract.note)}
                title={quick ? `${quick.subtract.note}` : ""}
              >
                −{quick ? shortMoney(quick.subtract.amountCents) : ""}
              </button>
            </div>
            <button className="btn ghost full" onClick={() => setHistory(kid.id)}>
              Transactions
            </button>
          </section>
        ))}
      </main>

      {adjust && (
        <AdjustSheet
          kid={adjust.kid}
          mode={adjust.mode}
          onClose={() => setAdjust(null)}
          onSave={async (cents, note) => {
            await record(adjust.kid, adjust.mode === "add" ? cents : -cents, note);
            setAdjust(null);
          }}
        />
      )}

      {history && (
        <HistorySheet kids={kids} initialKid={history} onClose={() => setHistory(null)} onChanged={load} />
      )}

      {settingsOpen && quick && (
        <SettingsSheet
          kids={kids}
          quick={quick}
          onClose={() => setSettingsOpen(false)}
          onQuickSaved={setQuick}
          onPhotoChanged={load}
          onSignedOut={onSignedOut}
        />
      )}

      {toast && <Toast toast={toast} onDone={() => setToast(null)} />}
    </div>
  );
}

const shortMoney = (cents: number) => (cents % 100 === 0 ? `$${cents / 100}` : money(cents));

function GearIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

