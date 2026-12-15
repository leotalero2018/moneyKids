// Checks the BUILT service worker: it must load push-sw.js, and must not
// precache it. If the import were lost, notifications would stop with no error
// anywhere. Run after `npm run build:app`.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dist = resolve(import.meta.dirname, '../app/dist');
const problems = [];
if (!existsSync(`${dist}/push-sw.js`)) problems.push('app/dist/push-sw.js is missing');
const sw = existsSync(`${dist}/sw.js`) ? readFileSync(`${dist}/sw.js`, 'utf8') : '';
if (!/importScripts\([^)]*["'][./]*push-sw\.js["']/.test(sw)) problems.push('sw.js does not import push-sw.js');
if (/url:\s*["'][./]*push-sw\.js["']/.test(sw)) problems.push('push-sw.js is precached');

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('service worker loads push-sw.js');
