#!/usr/bin/env node
// One-command Cloudflare setup for Cars Finder (idempotent, safe to re-run).
//
//   pnpm setup:cloudflare -- --users 111,222 --dev 111
//
// Steps: check wrangler login → create D1 (if missing) and patch wrangler.toml →
// apply migrations → deploy Worker → Mini App to Pages → set secrets (generated once, kept in
// .cars-finder.local.json, gitignored) → write apps/collector/.env →
// if BOT_TOKEN is already set in Cloudflare, register webhook via /admin/setup.
//
// BOT_TOKEN: pass it via the BOT_TOKEN environment variable (never as an argument,
// so it doesn't land in shell history/process list), or add it in the Cloudflare
// dashboard (Workers & Pages → cars-finder → Settings → Variables and Secrets →
// Add → Secret) and run this script again.

import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = join(ROOT, 'apps', 'worker');
const TOML = join(WORKER, 'wrangler.toml');
const LOCAL = join(ROOT, '.cars-finder.local.json');
const COLLECTOR_ENV = join(ROOT, 'apps', 'collector', '.env');
const COLLECTOR_ENV_EXAMPLE = join(ROOT, 'apps', 'collector', '.env.example');
const MINIAPP = join(ROOT, 'apps', 'miniapp');
const PAGES_PROJECT = 'cars-finder-miniapp';
const DB_NAME = 'cars-finder';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') ? true : (all[i + 1] ?? true)]);
    return acc;
  }, []),
);

const isWin = process.platform === 'win32';
// With `shell: true` (needed for pnpm.cmd on Windows) Node joins args with spaces,
// so quote anything that contains whitespace.
const q = (a) => (isWin && /\s/.test(a) ? `"${a}"` : a);
function wrangler(argv, opts = {}) {
  return execFileSync(isWin ? 'pnpm.cmd' : 'pnpm', ['exec', 'wrangler', ...argv.map(q)], {
    cwd: opts.cwd ?? WORKER,
    encoding: 'utf8',
    env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' },
    stdio: opts.inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
    shell: isWin,
  });
}
const step = (msg) => console.log(`\n▶ ${msg}`);
const loadLocal = () => (existsSync(LOCAL) ? JSON.parse(readFileSync(LOCAL, 'utf8')) : {});
const saveLocal = (o) => writeFileSync(LOCAL, JSON.stringify(o, null, 2) + '\n', { mode: 0o600 });

const local = loadLocal();
const users = String(args.users ?? local.allowedUserIds ?? '').trim();
const dev = String(args.dev ?? local.devUserId ?? users.split(',')[0] ?? '').trim();
if (!/^\d+(,\d+)*$/.test(users) || !/^\d+$/.test(dev)) {
  console.error('Usage: pnpm setup:cloudflare -- --users <id1,id2> --dev <id>');
  process.exit(1);
}

step('Checking Cloudflare login');
// `wrangler whoami` exits 0 even when logged out; `--json` exits non-zero in that case.
const loggedIn = () => {
  try {
    wrangler(['whoami', '--json']);
    return true;
  } catch {
    return false;
  }
};
if (!loggedIn()) {
  console.log('Not logged in — opening browser for `wrangler login`…');
  wrangler(['login'], { inherit: true });
  if (!loggedIn()) throw new Error('Cloudflare login failed');
}
console.log('Logged in.');

step(`D1 database "${DB_NAME}"`);
const findDb = () => JSON.parse(wrangler(['d1', 'list', '--json'])).find((d) => d.name === DB_NAME);
let db = findDb();
if (!db) {
  wrangler(['d1', 'create', DB_NAME], { inherit: true });
  db = findDb();
}
if (!db?.uuid) throw new Error('Could not find D1 database id');
const toml = readFileSync(TOML, 'utf8');
const patched = toml.replace(/database_id = "[^"]*"/, `database_id = "${db.uuid}"`);
if (patched !== toml) writeFileSync(TOML, patched);
console.log(`database_id = ${db.uuid}`);

step('Applying migrations');
wrangler(['d1', 'migrations', 'apply', DB_NAME, '--remote'], { inherit: true });
const tables = JSON.parse(
  wrangler(['d1', 'execute', DB_NAME, '--remote', '--json', '--command',
    "SELECT name FROM sqlite_master WHERE type='table'"]),
)
  .flatMap((r) => r.results ?? [])
  .map((r) => r.name);
const required = ['users', 'listings', 'deals', 'favorites', 'collector_heartbeat'];
const missing = required.filter((t) => !tables.includes(t));
if (missing.length) {
  console.error(
    `\n✘ D1 "${DB_NAME}" is missing tables: ${missing.join(', ')}.\n` +
      `  Tables found: ${tables.join(', ') || '(none)'}\n` +
      '  The database probably belongs to another project. Delete or rename it in the\n' +
      '  Cloudflare dashboard (Storage & Databases → D1) and run this script again.',
  );
  process.exit(1);
}
console.log(`Tables OK: ${required.join(', ')}`);

step('Deploying Worker');
let out;
try {
  out = wrangler(['deploy']);
} catch (e) {
  const text = `${e.stdout ?? ''}${e.stderr ?? ''}`;
  const onboarding = text.match(/https:\/\/dash\.cloudflare\.com\/\S+\/workers\/onboarding/)?.[0];
  if (/workers\.dev subdomain/i.test(text)) {
    console.error(
      '\n✘ Your Cloudflare account has no workers.dev subdomain yet.\n' +
        `  Open ${onboarding ?? 'https://dash.cloudflare.com → Workers & Pages'}\n` +
        '  choose any free name (e.g. your nickname) and confirm, then run this script again.',
    );
    process.exit(1);
  }
  console.error(text);
  throw e;
}
console.log(out.split('\n').filter((l) => /https:\/\/|Uploaded|Deployed/.test(l)).join('\n'));
const url = out.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/)?.[0] ?? local.workerUrl;
if (!url) throw new Error('Could not detect workers.dev URL — open Workers & Pages once to pick a subdomain');

step('Setting secrets');
const secrets = {
  WEBHOOK_SECRET: local.webhookSecret ?? randomBytes(32).toString('hex'),
  INGEST_TOKEN: local.ingestToken ?? randomBytes(32).toString('hex'),
  ALLOWED_USER_IDS: users,
  DEV_USER_ID: dev,
  ...(process.env.BOT_TOKEN ? { BOT_TOKEN: process.env.BOT_TOKEN.trim() } : {}),
};
saveLocal({
  ...local,
  allowedUserIds: users,
  devUserId: dev,
  workerUrl: url,
  databaseId: db.uuid,
  webhookSecret: secrets.WEBHOOK_SECRET,
  ingestToken: secrets.INGEST_TOKEN,
});
// Relative path inside apps/worker avoids spaces in %TEMP% on Windows.
const SECRETS_FILE = '.secrets.tmp.json';
try {
  writeFileSync(join(WORKER, SECRETS_FILE), JSON.stringify(secrets), { mode: 0o600 });
  wrangler(['secret', 'bulk', SECRETS_FILE], { inherit: true });
} finally {
  rmSync(join(WORKER, SECRETS_FILE), { force: true });
}

step('Mini App → Cloudflare Pages');
execFileSync(isWin ? 'pnpm.cmd' : 'pnpm', ['build'], {
  cwd: MINIAPP,
  stdio: 'inherit',
  shell: isWin,
  env: { ...process.env, VITE_API_URL: url, VITE_USE_MOCKS: 'false' },
});
const findPages = () =>
  JSON.parse(wrangler(['pages', 'project', 'list', '--json'])).find((p) =>
    JSON.stringify(p).includes(PAGES_PROJECT),
  );
if (!findPages()) {
  wrangler(['pages', 'project', 'create', PAGES_PROJECT, '--production-branch', 'main'], { inherit: true });
}
// Relative path (from apps/worker, where wrangler is installed) avoids quoting issues.
wrangler(['pages', 'deploy', '../miniapp/dist', '--project-name', PAGES_PROJECT, '--branch', 'main', '--commit-dirty=true'], { inherit: true });
const pagesDomain =
  JSON.stringify(findPages() ?? {}).match(/[a-z0-9-]+\.pages\.dev/)?.[0] ?? `${PAGES_PROJECT}.pages.dev`;
const miniappUrl = `https://${pagesDomain}`;
const toml2 = readFileSync(TOML, 'utf8');
const toml3 = toml2.replace(/MINIAPP_URL = "[^"]*"/, `MINIAPP_URL = "${miniappUrl}"`);
if (toml3 !== toml2) {
  writeFileSync(TOML, toml3);
  console.log(`MINIAPP_URL changed to ${miniappUrl}, redeploying Worker…`);
  wrangler(['deploy']);
}
console.log(`Mini App: ${miniappUrl}`);

step('Writing apps/collector/.env');
let env = existsSync(COLLECTOR_ENV)
  ? readFileSync(COLLECTOR_ENV, 'utf8')
  : existsSync(COLLECTOR_ENV_EXAMPLE)
    ? readFileSync(COLLECTOR_ENV_EXAMPLE, 'utf8')
    : '';
const setVar = (k, v) => {
  const re = new RegExp(`^${k}=.*$`, 'm');
  env = re.test(env) ? env.replace(re, `${k}=${v}`) : `${env.trimEnd()}\n${k}=${v}\n`;
};
setVar('INGEST_URL', `${url}/ingest`);
setVar('INGEST_TOKEN', secrets.INGEST_TOKEN);
writeFileSync(COLLECTOR_ENV, env, { mode: 0o600 });

step('Telegram webhook');
const names = JSON.parse(wrangler(['secret', 'list', '--format', 'json'])).map((s) => s.name);
if (!names.includes('BOT_TOKEN')) {
  console.log(
    'BOT_TOKEN is not set yet. Add it in the Cloudflare dashboard:\n' +
      '  Workers & Pages → cars-finder → Settings → Variables and Secrets → Add → type Secret,\n' +
      '  name BOT_TOKEN, value = token from @BotFather. Then run this script again.',
  );
} else {
  // Fresh secrets take a few seconds to reach the Worker: retry until Telegram accepts.
  let ok = false;
  for (let attempt = 1; attempt <= 6 && !ok; attempt++) {
    if (attempt > 1) await new Promise((r) => setTimeout(r, 5000));
    try {
      const res = await fetch(`${url}/admin/setup`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${secrets.INGEST_TOKEN}` },
      });
      const body = await res.text();
      ok = res.ok && body.includes('"ok":true');
      console.log(`attempt ${attempt}: ${res.status} ${body}`);
    } catch (e) {
      console.log(`attempt ${attempt}: ${e}`);
    }
  }
  if (!ok) {
    console.error('✘ Telegram webhook is NOT set. Re-run this script in a minute.');
    process.exit(1);
  }
  console.log('Telegram webhook set.');
}

const health = await fetch(`${url}/api/health`).then((r) => r.text()).catch((e) => String(e));
console.log(`\n✔ Done. Worker: ${url}  health: ${health}`);
