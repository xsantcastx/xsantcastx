#!/usr/bin/env node
/**
 * Writes vercel.json from the `hosting` block of firebase.json, so both hosts serve the same
 * redirects, headers and page rules. firebase.json stays the one place to edit them.
 *
 *   node scripts/firebase-to-vercel.js           # rewrite vercel.json
 *   node scripts/firebase-to-vercel.js --check   # fail if vercel.json is out of date
 *
 * Two things Firebase Hosting does by itself have to be spelled out for Vercel:
 *  - /__/auth/* (the sign-in handler; authDomain is our own domain) is proxied to firebaseapp.com.
 *  - Our headers must not land on /__/*: a CSP or COOP there breaks the sign-in popup.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'vercel.json');
const FIREBASE_AUTH_HOST = 'https://xsantcastx-1694b.firebaseapp.com';
/** Cloud Run services named in firebase.json rewrites (HEARTH_URL in play/social/social-room.ts). */
const RUN_URLS = { 'eclipse-hearth': 'https://eclipse-hearth-773269119730.us-central1.run.app' };

const { hosting } = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase.json'), 'utf8'));

/** One Firebase glob as Vercel `source` patterns. Throws on a shape it does not know. */
function sources(glob) {
  if (glob === '**') return ['/((?!__/).*)'];
  if (glob === '**/!(*.*)') return ['/((?!__/)(?:.*/)?[^./]*)'];
  let m;
  if ((m = glob.match(/^\*\*\/\*\.@\(([\w.|]+)\)$/))) return [`/((?!__/).*\\.(?:${m[1].replace(/\./g, '\\.')}))`];
  if ((m = glob.match(/^(\/[\w/-]+)\/\*\*\/\*\.@\(([\w|]+)\)$/))) return [`${m[1]}/(.*)\\.(${m[2]})`];
  if ((m = glob.match(/^\/@\(([\w.|-]+)\)$/))) return [`/(${m[1].replace(/\./g, '\\.')})`];
  if ((m = glob.match(/^(\/[\w/-]+)\{,\/\*\*\}$/))) return [`${m[1]}/:path*`];
  if ((m = glob.match(/^(\/[\w/-]+)\/\*\*$/))) return [`${m[1]}/:path*`];
  if ((m = glob.match(/^(\/[\w/-]+)\*\*$/))) return [`${m[1]}(.*)`];
  if (/^\/[\w./-]*$/.test(glob)) return [glob];
  throw new Error(`firebase-to-vercel: no translation for the glob ${glob}`);
}

function redirect(r) {
  if (!r.regex) return sources(r.source).map(source => ({ source, destination: r.destination, statusCode: r.type }));
  const m = r.regex.match(/^\^(.*)\((.*)\)(.*)\$$/);
  if (!m) throw new Error(`firebase-to-vercel: no translation for the regex ${r.regex}`);
  return [{ source: `${m[1]}:v(${m[2]})${m[3]}`, destination: r.destination.replace(/:1/g, ':v'), statusCode: r.type }];
}

function rewrite(r) {
  if (!r.run) return sources(r.source).map(source => ({ source, destination: r.destination }));
  const url = RUN_URLS[r.run.serviceId];
  if (!url) throw new Error(`firebase-to-vercel: no URL for the Cloud Run service ${r.run.serviceId}`);
  return sources(r.source).map(source => ({ source, destination: url + source }));
}

const config = {
  $schema: 'https://openapi.vercel.sh/vercel.json',
  // Not null: Vercel then detects Angular and adds its own fallback to index.html, so a missing chunk
  // came back as a 200 page cached for a year instead of a 404. The vite preset adds no routes.
  framework: 'vite',
  installCommand: 'npm ci',
  // AUTH_DOMAIN is set only on the test project, so its sign-in runs through its own /__/auth/ proxy.
  buildCommand: 'sed -i "s/authDomain: \\"xsantcastx.com\\"/authDomain: \\"${AUTH_DOMAIN:-xsantcastx.com}\\"/" src/environments/environment.ts && npm run build',
  outputDirectory: hosting.public,
  trailingSlash: hosting.trailingSlash,
  headers: hosting.headers.flatMap(h => sources(h.source).map(source => ({
    source, headers: h.headers.map(({ key, value }) => ({ key, value })),
  }))),
  redirects: hosting.redirects.flatMap(redirect),
  rewrites: [
    { source: '/__/:path*', destination: `${FIREBASE_AUTH_HOST}/__/:path*` },
    ...hosting.rewrites.flatMap(rewrite),
  ],
};

const text = JSON.stringify(config, null, 2) + '\n';
if (process.argv.includes('--check')) {
  if (!fs.existsSync(OUT) || fs.readFileSync(OUT, 'utf8') !== text) {
    console.error('vercel.json is out of date: run node scripts/firebase-to-vercel.js');
    process.exit(1);
  }
  console.log('vercel.json matches firebase.json');
} else {
  fs.writeFileSync(OUT, text);
  console.log(`vercel.json: ${config.headers.length} header rules, ${config.redirects.length} redirects, ${config.rewrites.length} rewrites`);
}
