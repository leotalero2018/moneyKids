/**
 * Turns app/src/voice/lines.json into the pig's audio clips under
 * app/public/voice/<lang>/<id>.<ext>, plus manifest.json (what the app loads)
 * and .hashes.json (what lets a re-run skip unchanged clips).
 *
 *   node scripts/generate-voice.mjs --placeholder [--only <id>...]
 *   ELEVENLABS_API_KEY=... ELEVENLABS_VOICE_ID=... node scripts/generate-voice.mjs [--only <id>...]
 *
 * Placeholder mode needs no key: it writes a tiny sine-tone WAV per clip (8 kHz,
 * 16-bit mono, 0.3 s, pitch derived from the clip id) so the app works and the
 * clips are obviously fake. They stay small because the service worker
 * precaches every clip. Real mode calls ElevenLabs and writes MP3s, replacing
 * a clip's placeholder WAV. The key is read from the environment only; it is
 * never written to disk or printed, and this script is the only place that
 * ever sees it. Generated files are committed, so nothing else needs the key.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LINES = resolve(ROOT, 'app/src/voice/lines.json');
const PUBLIC = resolve(ROOT, 'app/public');
const LANGS = ['es', 'en'];

export const MODEL_ID = 'eleven_multilingual_v2';
const SAMPLE_RATE = 8000;
const TONE_SECONDS = 0.3;

export function clipHash(text, voiceId) {
  return createHash('sha256').update(`${text}\u0000${voiceId}`).digest('hex');
}

/** The ElevenLabs text-to-speech request, as plain data (no network here). */
export function buildRequest(text, voiceId, apiKey) {
  return {
    url: `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
    init: {
      method: 'POST',
      headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({ text, model_id: MODEL_ID }),
    },
  };
}

/** A short fade-in/out sine tone as a 16-bit mono PCM WAV; pitch (300-899 Hz) comes from the id. */
export function placeholderWav(id) {
  const freq = 300 + (createHash('sha256').update(id).digest().readUInt16BE(0) % 600);
  const n = Math.round(SAMPLE_RATE * TONE_SECONDS);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const env = Math.min(1, i / 200, (n - 1 - i) / 400);
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / SAMPLE_RATE) * env * 0.3 * 32767), 44 + i * 2);
  }
  return buf;
}

function readJson(path, fallback) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; }
}

/** First problem found in the lines file, or null. */
export function validateLines(lines) {
  for (const [id, line] of Object.entries(lines)) {
    for (const lang of LANGS) {
      if (typeof line?.[lang] !== 'string' || line[lang].trim() === '') return `line "${id}" has no ${lang} text`;
    }
  }
  return null;
}

/**
 * The generation loop. Everything it touches is injected (publicDir, fetchFn,
 * log) so it can run against a temp directory. The manifest and hashes are
 * always written, even when a request fails or throws, so they only ever
 * describe files that exist and a re-run does not re-bill finished clips.
 * Returns { failed, written, skipped, kept }.
 */
export async function generate({ lines, publicDir, placeholder, only, apiKey, voiceId, fetchFn = fetch, log = console }) {
  const voiceDir = resolve(publicDir, 'voice');
  const manifestPath = resolve(voiceDir, 'manifest.json');
  const hashesPath = resolve(voiceDir, '.hashes.json');
  const manifest = readJson(manifestPath, {});
  const hashes = readJson(hashesPath, {});
  const ext = placeholder ? 'wav' : 'mp3';
  const targets = only ?? Object.keys(lines);
  let failed = false;
  let written = 0;
  let skipped = 0;
  const kept = [];

  try {
    outer: for (const id of targets) {
      for (const lang of LANGS) {
        const key = `${lang}/${id}`;
        const rel = `voice/${lang}/${id}.${ext}`;
        const abs = resolve(publicDir, rel);
        // a placeholder never replaces a real clip unless that clip is named with --only
        if (placeholder && !only && String(manifest[key] ?? '').endsWith('.mp3')) { kept.push(key); continue; }
        const hash = clipHash(lines[id][lang], voiceId);
        // placeholders are cheap to rewrite; real clips cost money, so skip them when unchanged
        if (!placeholder && hashes[key] === hash && existsSync(abs)) {
          manifest[key] = rel;
          skipped++;
          continue;
        }
        let bytes;
        if (placeholder) {
          bytes = placeholderWav(id);
        } else {
          const { url, init } = buildRequest(lines[id][lang], voiceId, apiKey);
          try {
            const res = await fetchFn(url, init);
            if (!res.ok) {
              log.error(`${key}: ElevenLabs answered ${res.status}: ${await res.text()}`);
              failed = true;
              break outer;
            }
            bytes = Buffer.from(await res.arrayBuffer());
          } catch (err) {
            log.error(`${key}: request failed: ${err instanceof Error ? err.message : String(err)}`);
            failed = true;
            break outer;
          }
        }
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, bytes);
        if (!placeholder) log.log(`wrote ${rel}`);
        // the other format's file for this clip is now stale
        const stale = resolve(publicDir, `voice/${lang}/${id}.${placeholder ? 'mp3' : 'wav'}`);
        if (existsSync(stale)) unlinkSync(stale);
        manifest[key] = rel;
        hashes[key] = hash;
        written++;
      }
    }
  } finally {
    const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
    mkdirSync(voiceDir, { recursive: true });
    writeFileSync(manifestPath, JSON.stringify(sorted(manifest), null, 2) + '\n');
    writeFileSync(hashesPath, JSON.stringify(sorted(hashes), null, 2) + '\n');
  }
  log.log(`${written} clip(s) written, ${skipped} unchanged; manifest has ${Object.keys(manifest).length} entries.`);
  if (kept.length) log.warn(`kept ${kept.length} real clips (${kept.join(', ')}); pass --only to replace them`);
  return { failed, written, skipped, kept };
}

async function main() {
  const args = process.argv.slice(2);
  const placeholder = args.includes('--placeholder');
  const onlyAt = args.indexOf('--only');
  const only = onlyAt === -1 ? null : args.slice(onlyAt + 1).filter((a) => !a.startsWith('--'));

  const apiKey = process.env.ELEVENLABS_API_KEY;
  const voiceId = placeholder ? 'placeholder' : process.env.ELEVENLABS_VOICE_ID;
  if (!placeholder && (!apiKey || !voiceId)) {
    console.error('Real mode needs ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID in the environment (or pass --placeholder).');
    process.exit(1);
  }

  const lines = JSON.parse(readFileSync(LINES, 'utf8'));
  const problem = validateLines(lines);
  if (problem) { console.error(problem); process.exit(1); }
  if (only) {
    const unknown = only.filter((id) => !(id in lines));
    if (only.length === 0 || unknown.length) {
      console.error(only.length === 0 ? '--only needs at least one clip id.' : `Unknown clip id(s): ${unknown.join(', ')}`);
      process.exit(1);
    }
  }
  const { failed } = await generate({ lines, publicDir: PUBLIC, placeholder, only, apiKey, voiceId });
  if (failed) process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
