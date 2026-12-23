import { useState } from "react";
import { Kid, money, parseDollars } from "./api";
import { Sheet } from "./ui";

export type AdjustMode = "add" | "subtract";

export function AdjustSheet({
  kid,
  mode,
  onClose,
  onSave,
}: {
  kid: Kid;
  mode: AdjustMode;
  onClose: () => void;
  onSave: (cents: number, note: string) => Promise<void>;
}) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const cents = parseDollars(amount);
  const valid = cents !== null && note.trim().length > 0;
  const after = kid.balanceCents + (cents ?? 0) * (mode === "add" ? 1 : -1);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    try {
      await onSave(cents!, note.trim());
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title={mode === "add" ? `Add to ${kid.name}` : `Take from ${kid.name}`} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <label className="field">
          <span>Amount</span>
          <div className={`money-input ${mode}`}>
            <span>{mode === "add" ? "+$" : "−$"}</span>
            <input
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              autoFocus
            />
          </div>
        </label>
        <label className="field">
          <span>Note</span>
          <input
            placeholder={mode === "add" ? "e.g. Weekly allowance, chores" : "e.g. Bought a toy"}
            value={note}
            maxLength={200}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <p className="muted">
          New total: <strong>{money(after)}</strong>
        </p>
        <button className={`btn ${mode === "add" ? "add" : "sub"} full`} disabled={!valid || busy}>
          {busy ? "Saving…" : mode === "add" ? `Add ${cents ? money(cents) : ""}` : `Take ${cents ? money(cents) : ""}`}
        </button>
      </form>
    </Sheet>
  );
}
