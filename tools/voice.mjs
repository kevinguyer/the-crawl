// Makes BARKER's recordings with ElevenLabs text-to-speech.
//
//   npm run voice -- --dry          what would be made, and how many characters it costs. No key needed.
//   npm run voice -- --limit 3      make the first three that are missing (a cheap way to hear the voice)
//   npm run voice                   make everything that is missing
//   npm run voice -- --only first_blood     just one achievement's three lines
//   npm run voice -- --force        make them again even though the files are there
//   npm run voice -- --manifest     make nothing: list in the manifest whatever files are already there
//
// The key is read from the environment, or from .env.local / .env in the project folder
// (both git-ignored), and is never printed:
//
//   ELEVENLABS_API_KEY=...          required to generate. Text to Speech permission is all it needs.
//   VOICE_ID=...                    default: Eastend Steve
//   VOICE_MODEL=...                 default: eleven_multilingual_v2
//   VOICE_FORMAT=...                default: mp3_44100_96
//   VOICE_SETTINGS={"stability":0.4}   optional JSON, passed as voice_settings
//
// Files go to public/voice/, which Vite copies into the build, with a manifest.json the game reads.
// A file's name carries a hash of its words, so a line that is reworded gets a new recording and the
// old one is deleted. Lines come from src/content/voiceLines.ts.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'voice');
const manifestPath = join(outDir, 'manifest.json');

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

function readEnvFile(name) {
  const path = join(root, name);
  if (!existsSync(path)) return {};
  const out = {};
  for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

const env = { ...readEnvFile('.env'), ...readEnvFile('.env.local'), ...process.env };
const VOICE_ID = env.VOICE_ID || '1TE7ou3jyxHsyRehUuMB';
const MODEL = env.VOICE_MODEL || 'eleven_multilingual_v2';
const FORMAT = env.VOICE_FORMAT || 'mp3_44100_96';
const SETTINGS = env.VOICE_SETTINGS ? JSON.parse(env.VOICE_SETTINGS) : undefined;
const CONCURRENCY = 3;

async function loadLines() {
  // Vite reads the TypeScript for us, so the script and the game cannot disagree about a line.
  const server = await createServer({ root, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
  try {
    const mod = await server.ssrLoadModule('/src/content/voiceLines.ts');
    return mod.voiceLines();
  } finally {
    await server.close();
  }
}

function writeManifest(lines) {
  const clips = {};
  for (const line of lines) if (existsSync(join(outDir, line.file))) clips[line.key] = line.file;
  mkdirSync(outDir, { recursive: true });
  writeFileSync(manifestPath, JSON.stringify({ clips }, null, 1) + '\n');
  return Object.keys(clips).length;
}

/** Recordings whose words have since changed, or whose line is gone. */
function prune(lines) {
  const wanted = new Set(lines.map((l) => l.file));
  let gone = 0;
  for (const sub of existsSync(outDir) ? readdirSync(outDir, { withFileTypes: true }) : []) {
    if (!sub.isDirectory()) continue;
    for (const name of readdirSync(join(outDir, sub.name))) {
      if (!name.endsWith('.mp3') || wanted.has(`${sub.name}/${name}`)) continue;
      rmSync(join(outDir, sub.name, name));
      gone++;
    }
  }
  return gone;
}

class Fatal extends Error {}

async function speak(key, text) {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}?output_format=${FORMAT}`;
  const body = JSON.stringify({ text, model_id: MODEL, ...(SETTINGS ? { voice_settings: SETTINGS } : {}) });
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' }, body });
    } catch (err) {
      if (attempt >= 4) throw new Error(`network: ${err.message}`);
      await new Promise((r) => setTimeout(r, 1500 * attempt));
      continue;
    }
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    const detail = (await res.text()).slice(0, 400);
    // Wrong key, no permission, no credits left, no such voice: trying the next line will not help.
    if (res.status === 401 || res.status === 402 || res.status === 403 || res.status === 404 || /quota_exceeded|voice_not_found|missing_permissions|invalid_api_key/.test(detail)) {
      throw new Fatal(`ElevenLabs said ${res.status}: ${detail}`);
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 2500 * attempt));
      continue;
    }
    throw new Error(`ElevenLabs said ${res.status}: ${detail}`);
  }
}

const all = await loadLines();
const only = option('only');
const limit = option('limit') ? Number(option('limit')) : Infinity;
const scoped = only ? all.filter((l) => l.key.startsWith(`ach:${only}#`)) : all;
if (only && scoped.length === 0) {
  console.error(`No achievement called "${only}".`);
  process.exit(1);
}
const missing = scoped.filter((l) => flag('force') || !existsSync(join(outDir, l.file)));
const todo = missing.slice(0, limit);
const chars = (list) => list.reduce((n, l) => n + l.text.length, 0);

console.log(`${all.length} lines in all (${chars(all).toLocaleString('en-US')} characters). ${all.length - all.filter((l) => !existsSync(join(outDir, l.file))).length} recorded already.`);
console.log(`To make now: ${todo.length} lines, ${chars(todo).toLocaleString('en-US')} characters. Voice ${VOICE_ID}, model ${MODEL}, ${FORMAT}.`);

// Recordings made some other way (ElevenLabs' own tools, by hand) and dropped in under the names --dry lists:
// this only rewrites the manifest to list what is there, and deletes what no line uses any more.
if (flag('manifest')) {
  const pruned = prune(all);
  console.log(`Manifest lists ${writeManifest(all)} of ${all.length} recordings${pruned ? `; ${pruned} stale files deleted` : ''}.`);
  process.exit(0);
}
if (flag('dry')) {
  for (const l of todo.slice(0, 5)) console.log(`  ${l.file}\n    "${l.text}"`);
  if (todo.length > 5) console.log(`  ... and ${todo.length - 5} more.`);
  process.exit(0);
}
if (todo.length === 0) {
  const pruned = prune(all);
  console.log(`Nothing to make. Manifest lists ${writeManifest(all)} recordings${pruned ? `; ${pruned} stale files deleted` : ''}.`);
  process.exit(0);
}
const key = env.ELEVENLABS_API_KEY;
if (!key) {
  console.error('No ELEVENLABS_API_KEY. Put it in .env.local in the project folder (ELEVENLABS_API_KEY=...) or in the environment.');
  process.exit(1);
}

let made = 0;
let spent = 0;
const failed = [];
let fatal = null;
let next = 0;
async function worker() {
  while (next < todo.length && !fatal) {
    const line = todo[next++];
    try {
      const audio = await speak(key, line.text);
      const path = join(outDir, line.file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, audio);
      made++;
      spent += line.text.length;
      if (made % 20 === 0 || made === todo.length) console.log(`  ${made}/${todo.length}`);
    } catch (err) {
      if (err instanceof Fatal) fatal = err;
      else failed.push(`${line.key}: ${err.message}`);
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

const pruned = fatal ? 0 : prune(all);
const listed = writeManifest(all);
console.log(`Made ${made} recordings (${spent.toLocaleString('en-US')} characters sent). Manifest lists ${listed} of ${all.length}${pruned ? `; ${pruned} stale files deleted` : ''}.`);
for (const f of failed.slice(0, 10)) console.error(`  failed ${f}`);
if (failed.length > 10) console.error(`  ... and ${failed.length - 10} more failures. Run again to retry them.`);
if (fatal) {
  console.error(`Stopped: ${fatal.message}`);
  process.exit(1);
}
process.exit(failed.length > 0 ? 1 : 0);
