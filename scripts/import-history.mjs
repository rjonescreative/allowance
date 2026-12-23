#!/usr/bin/env node
/**
 * Import past transactions from a CSV file into the D1 database.
 *
 * CSV columns (header row required, any order):
 *   kid     fletcher | preston | phoenix (name, any case)
 *   date    2024-03-15  or  2024-03-15 14:30  or  3/15/2024  (local time)
 *   amount  5  |  -2.50  |  $10.00  (negative = money taken away)
 *   note    why it changed (quote it if it has commas)
 *
 * Usage:
 *   npm run import:history -- history.csv            # check the file and write import-*.sql, change nothing
 *   npm run import:history -- history.csv --local    # also apply to the local dev database
 *   npm run import:history -- history.csv --remote   # also apply to the live database
 *
 * Imported rows are tagged source='import' so they can be told apart (and removed:
 *   wrangler d1 execute allowance --remote --command "DELETE FROM transactions WHERE source='import'").
 */
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const KIDS = ["fletcher", "preston", "phoenix"];

const [file, ...flags] = process.argv.slice(2);
if (!file) {
  console.error("Usage: npm run import:history -- <file.csv> [--local | --remote]");
  process.exit(1);
}
const target = flags.includes("--remote") ? "--remote" : flags.includes("--local") ? "--local" : null;

function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") row.push(field), (field = "");
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field), rows.push(row), (row = []), (field = "");
    } else field += ch;
  }
  if (field || row.length) row.push(field), rows.push(row);
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

function parseDate(s) {
  s = s.trim();
  let m;
  let d;
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+(\d{1,2}):(\d{2})\s*(am|pm)?)?$/i))) {
    let [, mo, da, yr, hh = "12", mm = "00", ap] = m;
    if (yr.length === 2) yr = "20" + yr;
    let h = Number(hh);
    if (ap) h = (h % 12) + (ap.toLowerCase() === "pm" ? 12 : 0);
    d = new Date(Number(yr), Number(mo) - 1, Number(da), h, Number(mm));
  } else if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/))) {
    d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0); // noon local, so the day never shifts
  } else {
    d = new Date(s);
  }
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function parseAmount(s) {
  const neg = /^\s*-|^\s*\(.*\)\s*$/.test(s);
  const n = Number(s.replace(/[^0-9.]/g, ""));
  if (!s.trim() || isNaN(n) || n === 0) return null;
  return Math.round(n * 100) * (neg ? -1 : 1);
}

const sqlStr = (s) => "'" + s.replace(/'/g, "''") + "'";

const rows = parseCsv(readFileSync(file, "utf8"));
const header = rows.shift().map((h) => h.trim().toLowerCase());
const col = (name) => header.indexOf(name);
for (const c of ["kid", "date", "amount", "note"]) {
  if (col(c) < 0) {
    console.error(`Missing column "${c}". Header was: ${header.join(", ")}`);
    process.exit(1);
  }
}

const errors = [];
const inserts = [];
const totals = Object.fromEntries(KIDS.map((k) => [k, 0]));
rows.forEach((r, i) => {
  const line = i + 2;
  const kid = (r[col("kid")] ?? "").trim().toLowerCase();
  const at = parseDate(r[col("date")] ?? "");
  const cents = parseAmount(r[col("amount")] ?? "");
  const note = (r[col("note")] ?? "").trim().slice(0, 200) || "Imported";
  if (!KIDS.includes(kid)) return errors.push(`line ${line}: unknown kid "${kid}"`);
  if (!at) return errors.push(`line ${line}: bad date "${r[col("date")]}"`);
  if (cents === null) return errors.push(`line ${line}: bad amount "${r[col("amount")]}"`);
  totals[kid] += cents;
  inserts.push(
    `INSERT INTO transactions (kid_id, amount_cents, note, created_at, source) VALUES (${sqlStr(kid)}, ${cents}, ${sqlStr(note)}, ${sqlStr(at)}, 'import');`,
  );
});

if (errors.length) {
  console.error(`Found ${errors.length} problem(s); nothing written:\n  ` + errors.join("\n  "));
  process.exit(1);
}

const out = `import-${Date.now()}.sql`;
writeFileSync(out, inserts.join("\n") + "\n");
console.log(`${inserts.length} transactions ready in ${out}`);
for (const k of KIDS) console.log(`  ${k.padEnd(9)} ${(totals[k] / 100).toFixed(2).padStart(10)}`);

if (target) {
  execFileSync("npx", ["wrangler", "d1", "execute", "allowance", target, "--file", out, "--yes"], { stdio: "inherit" });
  console.log(`Applied to ${target === "--remote" ? "the live" : "the local"} database.`);
} else {
  console.log("Dry run. Add --local or --remote to apply.");
}
