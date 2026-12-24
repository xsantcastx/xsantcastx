# Where the Warfare server runs (Vercel)

**On since 2026-12-23.** The owner approved about $4 to $6 a month plus a little for data. Ask before going past that.

Vercel project `warfare-front` (root directory `game-server`). Two parts:

- **The starter**, `api/front.ts`, a Vercel Function at `https://warfare-front.vercel.app/api/front`. The live site asks
  it where to play (`WARFARE_SERVER_URL` in `src/app/warfare/client/net.ts`).
- **The server**, one Vercel Sandbox named `warfare-front`: a small machine in Paris that keeps its disk while it sleeps.
  The starter wakes it with the newest `bundle/server.js`. While it runs, it asks the starter every minute whether to go
  on: yes while there is a front, sleep when there is none.

| Setting (`api/front.ts`) | Why |
| --- | --- |
| `LEASE_MS` 5 min | If the server crashes, the machine stops by itself. |
| `HOURS_A_MONTH` 200 | The ceiling on the bill: about 7 cents an hour (2026-12 prices), so about $14. After it, everybody plays the bots until the 1st. |
| `keepLastSnapshots` 3, never expiring | The disk holds the soldiers. |

**A new version** ships by itself: merging to `main` a change to `game-server/` or `src/app/warfare/sim/` deploys the
project, and the next wake runs it. A front that is being played keeps the old version until everybody has left. A browser
that meets another `PROTOCOL_VERSION` plays with bots until then.

**Off:** empty `WARFARE_SERVER_URL` and merge. Only trading between players: set `EXCHANGE.online` to false
(`src/app/warfare/sim/exchange.ts`) and merge.

**Never delete the sandbox:** it holds every soldier and the war record, and its address
(`sb-5yp6zio3xa0e.vercel.run`) is in `connect-src` in `firebase.json`. If it is ever made again, put the new address there,
then run `node scripts/firebase-to-vercel.js` and `node scripts/verify-csp-hashes.js`. Localhost does not show a missing
address.

**What it costs** (first day, 2026-12-23): $1.22, of which about $0.92 was one 8-core test machine, $0.24 builds and
$0.05 the server itself. So: test against bots or a local server. When only the live server will do, use a small sandbox
for a few minutes and stop it afterwards. Each merge that changes the server builds once, about 2 cents; notes and
`.spec.ts` files alone do not. Preview builds are off.

**Look inside:** `/vercel/front/` on the machine has `server.log`, `last.log` (the run before), `soldiers/`, `ledger/` and
`moderation/`. The starter's own errors are in the project's runtime logs.

**What is stored:** one file per soldier, named by a hash of a secret kept in the player's browser, so clearing the
browser's data loses the soldier. The war record, chat lines and player reports are JSON lines.

---

# The other way: Google Cloud Run (not in use)

Tested in Docker, never on Google. It costs money, so the owner says when.

| Setting | Why |
| --- | --- |
| `--min-instances 0` | Sleeps, costs nothing. |
| `--max-instances 1` | Friends always land on the same front, and the bill has a ceiling. |
| `--timeout 3600` | The longest Cloud Run lets a connection live. The browser joins again by itself, within the 20 s grace. |
| `--concurrency 200` | One process holds everybody. |
| `--cpu 1 --memory 512Mi`, request billing (the default) | A front with 10 bots uses a few percent of it. |
| Firestore, not the disk | Cloud Run's disk is wiped each time it sleeps (`src/firestore.ts`). |

## Steps

```sh
# 1. Image
gcloud builds submit --project xsantcastx-1694b --config game-server/cloudbuild.yaml --ignore-file game-server/gcloudignore .

# 2. An account of its own that may only use the database
gcloud iam service-accounts create warfare-front --project xsantcastx-1694b --display-name "Warfare front server"
gcloud projects add-iam-policy-binding xsantcastx-1694b \
  --member serviceAccount:warfare-front@xsantcastx-1694b.iam.gserviceaccount.com --role roles/datastore.user

# 3. The server (Belgium)
gcloud run deploy warfare-front --project xsantcastx-1694b --region europe-west1 \
  --image gcr.io/xsantcastx-1694b/warfare-front:latest \
  --service-account warfare-front@xsantcastx-1694b.iam.gserviceaccount.com \
  --allow-unauthenticated --min-instances 0 --max-instances 1 --concurrency 200 --timeout 3600 \
  --cpu 1 --memory 512Mi \
  --set-env-vars REGION=eu,WARFARE_BOTS=10,LEDGER_FLUSH_MS=60000,FIRESTORE_PROJECT=xsantcastx-1694b
```

4. Try it before anyone else: on the site, in the console, `localStorage.setItem('xw.server', 'wss://<the service address>')`.
   The live site's CSP refuses it until step 5, so do this on a local `npx ng serve`.
5. Site: set `WARFARE_SERVER_URL` in `src/app/warfare/client/net.ts` to `wss://<the service address>`, add both
   `https://<address>` and `wss://<address>` to `connect-src` in `firebase.json`, then run
   `node scripts/verify-csp-hashes.js` and `node scripts/firebase-to-vercel.js`. Merging that is what players notice.

**Off again:** empty `WARFARE_SERVER_URL` (everyone is back with bots), or
`gcloud run services delete warfare-front --region europe-west1`. Soldiers stay in Firestore.

**After changing `PROTOCOL_VERSION`** deploy the server first, then the site: a browser that meets another version plays
with bots until it is reloaded.

## What is stored (Firestore, server only)

- `warfare-soldiers/{id}`: one soldier. The id is a hash of a secret kept in the player's browser, so clearing the
  browser's data loses the soldier.
- `warfare-ledger/{front}-{row}`: a zipped minute of the war record.
- `warfare-moderation/{auto}`: chat lines and player reports.

`firestore.rules` refuses these to every browser, as it does with anything it does not name.
