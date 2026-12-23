# Allowance

Allowance tracker for Fletcher, Preston and Phoenix. Runs as one Cloudflare Worker with a D1 database at
https://allowance.rjonescreative.com. Everything used fits the Workers Free plan.

## How it works

- **Adult mode**: all three kids with their photo and total; `+$1` / `+` / `−` / `−$1` buttons; a transaction log per kid or for everyone; settings.
- **Kid links**: each kid has a private link (`/k/<code>`) showing only their photo and total, with no sign-in and no buttons.
  Get them in **Settings → Kid links**, open one on the kid's device and add it to the Home Screen. **New link** retires the old one.
- **Staying signed in**: signing in gives the device a random token in an HttpOnly cookie, renewed every time the app opens.
  On iPhone/iPad, add the site to the Home Screen *first*, then sign in from the Home Screen app: it keeps its own cookies apart from Safari.
  Settings lists every signed-in device and can remove any of them.
- **Quick buttons**: the one-tap amounts and notes (default $1 "Reward" / $1 "Punishment") are changed in **Settings → Quick buttons**. The defaults live in `migrations/0001_init.sql`.
- **Security**: every API call needs a device token; kid tokens can read only their own kid and cannot write. Wrong passwords lock an IP out for 15 minutes after 10 tries. Only token hashes are stored. Search engines are told not to index.

## Develop

```bash
npm install
npm run db:migrate:local
npm run dev
```

The local adult password is in `.dev.vars` (not committed).

## Deploy

One-time setup:

```bash
npx wrangler login
npx wrangler d1 create allowance        # put the printed database_id in wrangler.jsonc
npm run db:migrate:remote
npx wrangler secret put ADULT_PASSWORD  # choose a long passphrase
```

Then each release: push to `main`. The **Deploy** GitHub Action applies new migrations and deploys
(`.github/workflows/deploy.yml`). It needs a `CLOUDFLARE_API_TOKEN` repo secret: a Cloudflare API token from the
"Edit Cloudflare Workers" template with **Account → D1 → Edit** added. To deploy by hand instead: `npm run deploy`.

New schema changes go in a new `migrations/000N_*.sql` file; the Deploy action applies it on the next push.

## Importing old transactions

Make a CSV with a header row `kid,date,amount,note`:

```csv
kid,date,amount,note
Fletcher,2024-11-02,10,Birthday money
Preston,11/3/2024 4:15 pm,$5.00,"Chores, dishes"
Phoenix,2024-11-04,-2.50,Candy
```

```bash
npm run import:history -- history.csv            # check only
npm run import:history -- history.csv --remote   # add to the live database
```

Imported rows are marked "imported" in the log.
