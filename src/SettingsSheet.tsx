import { useEffect, useRef, useState } from "react";
import { api, DeviceRow, Kid, Me, money, parseDollars, QuickButtons, resizePhoto } from "./api";
import { Avatar, Sheet } from "./ui";

const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

export function SettingsSheet({
  kids,
  quick,
  onClose,
  onQuickSaved,
  onPhotoChanged,
  onSignedOut,
  onKidMode,
}: {
  kids: Kid[];
  quick: QuickButtons;
  onClose: () => void;
  onQuickSaved: (q: QuickButtons) => void;
  onPhotoChanged: () => void;
  onSignedOut: () => void;
  onKidMode: (me: Me) => void;
}) {
  return (
    <Sheet title="Settings" onClose={onClose}>
      <QuickButtonSettings quick={quick} onSaved={onQuickSaved} />
      <PhotoSettings kids={kids} onChanged={onPhotoChanged} />
      <KidModeSettings kids={kids} onKidMode={onKidMode} />
      <DeviceSettings kids={kids} onSignedOut={onSignedOut} />
    </Sheet>
  );
}

function QuickButtonSettings({ quick, onSaved }: { quick: QuickButtons; onSaved: (q: QuickButtons) => void }) {
  const [addAmt, setAddAmt] = useState((quick.add.amountCents / 100).toFixed(2));
  const [addNote, setAddNote] = useState(quick.add.note);
  const [subAmt, setSubAmt] = useState((quick.subtract.amountCents / 100).toFixed(2));
  const [subNote, setSubNote] = useState(quick.subtract.note);
  const [status, setStatus] = useState("");

  const addCents = parseDollars(addAmt);
  const subCents = parseDollars(subAmt);
  const valid = addCents && subCents && addNote.trim() && subNote.trim();

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    try {
      const r = await api.saveSettings({
        add: { amountCents: addCents, note: addNote.trim() },
        subtract: { amountCents: subCents, note: subNote.trim() },
      });
      onSaved(r.quickButtons);
      setStatus("Saved");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Could not save");
    }
  };

  return (
    <section className="settings-section">
      <h3>Quick buttons</h3>
      <p className="muted">One tap on these adds or takes money with the note below.</p>
      <form onSubmit={save} className="stack">
        <div className="quick-row">
          <span className="quick-label add">Plus</span>
          <input inputMode="decimal" value={addAmt} onChange={(e) => (setAddAmt(e.target.value), setStatus(""))} aria-label="Plus amount" />
          <input value={addNote} onChange={(e) => (setAddNote(e.target.value), setStatus(""))} aria-label="Plus note" maxLength={200} />
        </div>
        <div className="quick-row">
          <span className="quick-label sub">Minus</span>
          <input inputMode="decimal" value={subAmt} onChange={(e) => (setSubAmt(e.target.value), setStatus(""))} aria-label="Minus amount" />
          <input value={subNote} onChange={(e) => (setSubNote(e.target.value), setStatus(""))} aria-label="Minus note" maxLength={200} />
        </div>
        <div className="row">
          <button className="btn primary small" disabled={!valid}>
            Save buttons
          </button>
          {status && <span className="muted">{status}</span>}
        </div>
        {valid && (
          <p className="muted">
            Buttons will read +{money(addCents!)} “{addNote.trim()}” and −{money(subCents!)} “{subNote.trim()}”.
          </p>
        )}
      </form>
    </section>
  );
}

function PhotoSettings({ kids, onChanged }: { kids: Kid[]; onChanged: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  const pick = (kidId: string) => {
    setTarget(kidId);
    setStatus("");
    input.current?.click();
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !target) return;
    setStatus("Uploading…");
    try {
      await api.uploadPhoto(target, await resizePhoto(file));
      setStatus("Photo updated");
      onChanged();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Could not upload");
    }
  };

  return (
    <section className="settings-section">
      <h3>Photos</h3>
      <div className="photo-row">
        {kids.map((k) => (
          <button key={k.id} className="photo-pick" onClick={() => pick(k.id)}>
            <Avatar kid={k} size={72} />
            <span>Change {k.name}</span>
          </button>
        ))}
      </div>
      {status && <p className="muted">{status}</p>}
      <input ref={input} type="file" accept="image/*" hidden onChange={onFile} />
    </section>
  );
}

function KidModeSettings({ kids, onKidMode }: { kids: Kid[]; onKidMode: (me: Me) => void }) {
  const [kidId, setKidId] = useState(kids[0]?.id ?? "");
  const kid = kids.find((k) => k.id === kidId);

  const go = async () => {
    if (!kid) return;
    if (!confirm(`Switch this device to ${kid.name}'s kid mode? It will only show ${kid.name}'s total. You'll need the password to switch back.`)) return;
    onKidMode(await api.kidMode(kid.id));
  };

  return (
    <section className="settings-section">
      <h3>Kid mode on this device</h3>
      <p className="muted">
        Use this on a kid's iPad or phone after signing in. The device then shows only that kid's total and can't make changes.
      </p>
      <div className="row">
        <select value={kidId} onChange={(e) => setKidId(e.target.value)} aria-label="Kid">
          {kids.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </select>
        <button className="btn small" onClick={go}>
          Switch to kid mode
        </button>
      </div>
    </section>
  );
}

function DeviceSettings({ kids, onSignedOut }: { kids: Kid[]; onSignedOut: () => void }) {
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [currentId, setCurrentId] = useState("");

  const load = () =>
    api.devices().then((r) => {
      setDevices(r.devices);
      setCurrentId(r.currentId);
    });

  useEffect(() => {
    load();
  }, []);

  const revoke = async (d: DeviceRow) => {
    if (d.id === currentId) {
      if (!confirm("Sign out this device?")) return;
      await api.logout();
      onSignedOut();
      return;
    }
    if (!confirm(`Remove "${d.label ?? "device"}"? It will need the password again.`)) return;
    await api.revokeDevice(d.id);
    load();
  };

  const kidName = (id: string | null) => kids.find((k) => k.id === id)?.name ?? "kid";

  return (
    <section className="settings-section">
      <h3>Signed-in devices</h3>
      <ul className="device-list">
        {devices.map((d) => (
          <li key={d.id}>
            <div>
              <strong>{d.label ?? "Device"}</strong>
              {d.id === currentId && <span className="tag">this device</span>}
              <div className="muted small">
                {d.role === "adult" ? "Grown-up" : `Kid mode · ${kidName(d.kidId)}`} · last used {when.format(new Date(d.lastSeen))}
              </div>
            </div>
            <button className="btn small ghost danger" onClick={() => revoke(d)}>
              {d.id === currentId ? "Sign out" : "Remove"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
