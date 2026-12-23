# Switching the Warfare server on (Google Cloud Run)

**Not done yet: it can cost money, so the owner says when.** Everything below is ready to run.

The server sleeps when nobody plays. The first player's browser wakes it (a few seconds); it closes by itself about a
minute after the last one leaves (`EMPTY_S`), and a forgotten tab is let go after 10 minutes (`IDLE_S`). Google charges
only while somebody is connected.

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
