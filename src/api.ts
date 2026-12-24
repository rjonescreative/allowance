export type Me = { role: "adult" | "kid"; kidId: string | null; label?: string | null };
import type { KidTheme } from "./themes";

export type Kid = { id: string; name: string; photoUpdated: number | null; balanceCents: number; theme: KidTheme };
export type Tx = {
  id: number;
  kidId: string;
  kidName: string;
  amountCents: number;
  note: string;
  createdAt: string;
  source: "app" | "import";
  deviceLabel: string | null;
  /** Kid's total right after this transaction. */
  balanceAfterCents: number;
};
export type QuickButton = { amountCents: number; note: string };
export type QuickButtons = { add: QuickButton; subtract: QuickButton };
export type DeviceRow = {
  id: string;
  role: "adult" | "kid";
  kidId: string | null;
  label: string | null;
  createdAt: string;
  lastSeen: string;
};

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown, raw?: Blob): Promise<T> {
  const headers: Record<string, string> = { "X-Requested-With": "allowance" };
  let payload: BodyInit | undefined;
  if (raw) {
    headers["Content-Type"] = raw.type;
    payload = raw;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(path, { method, headers, body: payload, credentials: "same-origin" });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? "Something went wrong");
  return data as T;
}

export const api = {
  me: () => request<Me>("GET", "/api/me"),
  login: (password: string, label: string) => request<Me>("POST", "/api/login", { password, label }),
  logout: () => request("POST", "/api/logout"),
  kids: () => request<{ kids: Kid[] }>("GET", "/api/kids").then((r) => r.kids),
  transactions: (kid?: string, before?: Tx) => {
    const q = new URLSearchParams();
    if (kid) q.set("kid", kid);
    if (before) q.set("before", `${before.createdAt}|${before.id}`);
    return request<{ transactions: Tx[] }>("GET", `/api/transactions?${q}`).then((r) => r.transactions);
  },
  addTx: (kidId: string, amountCents: number, note: string) =>
    request<{ balanceCents: number }>("POST", "/api/transactions", { kidId, amountCents, note }),
  deleteTx: (id: number) => request("DELETE", `/api/transactions/${id}`),
  settings: () => request<{ quickButtons: QuickButtons }>("GET", "/api/settings"),
  saveSettings: (quickButtons: QuickButtons) => request<{ quickButtons: QuickButtons }>("PUT", "/api/settings", { quickButtons }),
  uploadPhoto: (kidId: string, blob: Blob) => request("PUT", `/api/kids/${kidId}/photo`, undefined, blob),
  devices: () => request<{ devices: DeviceRow[]; currentId: string }>("GET", "/api/devices"),
  revokeDevice: (id: string) => request("DELETE", `/api/devices/${id}`),
  link: (code: string) => request<LinkKid>("GET", `/api/link/${code}`),
  linkTransactions: (code: string, before?: KidTx) => {
    const q = before ? `?before=${encodeURIComponent(`${before.createdAt}|${before.id}`)}` : "";
    return request<{ transactions: KidTx[] }>("GET", `/api/link/${code}/transactions${q}`).then((r) => r.transactions);
  },
  saveLinkTheme: (code: string, theme: KidTheme) => request<{ theme: KidTheme }>("PUT", `/api/link/${code}/theme`, theme),
  kidLinks: () => request<{ links: KidLink[] }>("GET", "/api/kid-links").then((r) => r.links),
  newKidLink: (kidId: string) => request<{ code: string }>("POST", `/api/kids/${kidId}/link`),
};

export type KidTx = { id: number; amountCents: number; note: string; createdAt: string; balanceAfterCents: number };
export type LinkKid = { id: string; name: string; balanceCents: number; photoUpdated: number | null; theme: KidTheme };
export type KidLink = { id: string; name: string; code: string };
export const kidLinkUrl = (code: string) => `${location.origin}/k/${code}`;
/** The code in a /k/<code> address, or null on any other page. */
export const linkCodeFromPath = () => location.pathname.match(/^\/k\/([0-9a-f]{32})\/?$/)?.[1] ?? null;

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const money = (cents: number) => usd.format(cents / 100);
export const signedMoney = (cents: number) => (cents > 0 ? "+" : cents < 0 ? "−" : "") + usd.format(Math.abs(cents) / 100);

/** "2.5" -> 250. Returns null if not a positive amount. */
export function parseDollars(input: string): number | null {
  const s = input.replace(/[$,\s]/g, "");
  if (!/^\d*(\.\d{0,2})?$/.test(s) || s === "" || s === ".") return null;
  const cents = Math.round(parseFloat(s) * 100);
  return cents > 0 ? cents : null;
}

export const photoUrl = (k: Pick<Kid, "id" | "photoUpdated">) =>
  k.photoUpdated ? `/api/kids/${k.id}/photo?v=${k.photoUpdated}` : null;

/** Square-crop and shrink a picked photo to a small JPEG before upload. */
export async function resizePhoto(file: File, size = 480): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  canvas.getContext("2d")!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not read photo"))), "image/jpeg", 0.85),
  );
}

export function guessDeviceLabel(): string {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iPad";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/Android/.test(ua)) return "Android";
  if (/Macintosh/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows PC";
  return "Browser";
}
