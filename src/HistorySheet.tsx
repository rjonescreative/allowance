import { useCallback, useEffect, useState } from "react";
import { api, Kid, money, signedMoney, Tx } from "./api";
import { Sheet } from "./ui";

const PAGE = 100;

const dayFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });

export function HistorySheet({
  kids,
  initialKid,
  onClose,
  onChanged,
}: {
  kids: Kid[];
  initialKid: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [kidId, setKidId] = useState<string | null>(initialKid);
  const [rows, setRows] = useState<Tx[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (append: boolean, before?: Tx) => {
      setLoading(true);
      setError("");
      try {
        const page = await api.transactions(kidId ?? undefined, before);
        setRows((r) => (append ? [...r, ...page] : page));
        setMore(page.length === PAGE);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load");
      } finally {
        setLoading(false);
      }
    },
    [kidId],
  );

  useEffect(() => {
    load(false);
  }, [load]);

  const remove = async (tx: Tx) => {
    if (!confirm(`Delete "${tx.note}" (${signedMoney(tx.amountCents)}) for ${tx.kidName}? This changes their total.`)) return;
    await api.deleteTx(tx.id);
    setRows((r) => r.filter((x) => x.id !== tx.id));
    onChanged();
  };

  const selected = kids.find((k) => k.id === kidId);
  // Group rows by local calendar day.
  const groups: { day: string; items: Tx[] }[] = [];
  for (const tx of rows) {
    const day = dayFmt.format(new Date(tx.createdAt));
    const last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(tx);
    else groups.push({ day, items: [tx] });
  }

  return (
    <Sheet title={selected ? `${selected.name}'s transactions` : "All transactions"} onClose={onClose}>
      <div className="chips" role="tablist">
        <button className={`chip ${kidId === null ? "on" : ""}`} onClick={() => setKidId(null)}>
          Everyone
        </button>
        {kids.map((k) => (
          <button key={k.id} className={`chip ${kidId === k.id ? "on" : ""}`} onClick={() => setKidId(k.id)}>
            {k.name}
          </button>
        ))}
      </div>

      {selected && (
        <p className="muted center">
          Current total <strong>{money(selected.balanceCents)}</strong>
        </p>
      )}

      {error && <p className="error">{error}</p>}
      {!loading && rows.length === 0 && !error && <p className="muted center">No transactions yet.</p>}

      {groups.map((g) => (
        <section key={g.day} className="tx-day">
          <h3>{g.day}</h3>
          <ul className="tx-list">
            {g.items.map((tx) => (
              <li key={tx.id} className="tx">
                <div className="tx-main">
                  <span className="tx-note">{tx.note}</span>
                  <span className="tx-meta">
                    {!selected && <>{tx.kidName} · </>}
                    {timeFmt.format(new Date(tx.createdAt))}
                    {tx.source === "import" ? " · imported" : tx.deviceLabel ? ` · ${tx.deviceLabel}` : ""}
                  </span>
                </div>
                <span className={`tx-amt ${tx.amountCents < 0 ? "neg" : "pos"}`}>{signedMoney(tx.amountCents)}</span>
                <button className="tx-del" aria-label={`Delete ${tx.note}`} onClick={() => remove(tx)}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {loading && <p className="muted center">Loading…</p>}
      {more && !loading && (
        <button className="btn ghost full" onClick={() => load(true, rows[rows.length - 1])}>
          Show older
        </button>
      )}
    </Sheet>
  );
}
