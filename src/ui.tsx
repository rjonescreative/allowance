import { ReactNode, useEffect } from "react";
import { Kid, photoUrl } from "./api";

export function Avatar({ kid, size }: { kid: Pick<Kid, "id" | "name" | "photoUpdated">; size: number }) {
  const url = photoUrl(kid);
  const style = { width: size, height: size, fontSize: size * 0.42 };
  return url ? (
    <img className="avatar" src={url} alt={kid.name} style={style} />
  ) : (
    <div className={`avatar placeholder c-${kid.id}`} style={style} aria-label={kid.name}>
      {kid.name.slice(0, 1)}
    </div>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.classList.add("no-scroll");
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.classList.remove("no-scroll");
    };
  }, [onClose]);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header className="sheet-head">
          <h2>{title}</h2>
          <button className="btn small ghost" onClick={onClose}>
            Done
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export type ToastState = { key: number; text: string; error?: boolean };

export function Toast({ toast, onDone }: { toast: ToastState; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 3000);
    return () => clearTimeout(t);
  }, [toast.key, onDone]);
  return (
    <div className={`toast ${toast.error ? "error" : ""}`} role="status" key={toast.key}>
      {toast.text}
    </div>
  );
}
