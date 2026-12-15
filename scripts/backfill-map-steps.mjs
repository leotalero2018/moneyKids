/**
 * One-time: sets every kid's `mapSteps` (their place on the adventure map) to
 * the number of invoices they already had approved. New approvals count
 * themselves (functions/src/approval.ts).
 *
 *   node scripts/backfill-map-steps.mjs --project <id>           dry run, writes nothing
 *   node scripts/backfill-map-steps.mjs --project <id> --apply   writes
 *
 * Safe to run again: it sets the true count, it never adds. Uses your own
 * Google credentials (gcloud auth application-default login), or the emulator
 * when FIRESTORE_EMULATOR_HOST is set. Prints ids and counts, never names.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function backfillMapSteps(db, { apply, log = console.log }) {
  let kids = 0;
  let changed = 0;
  const families = await db.collection('families').select().get();
  for (const family of families.docs) {
    const kidDocs = await family.ref.collection('kids').select().get();
    for (const { ref } of kidDocs.docs) {
      const result = await db.runTransaction(async (tx) => {
        // the kid first: an approval writes the same doc, so reading it here
        // makes the two wait for each other and neither loses the other's step
        const kid = await tx.get(ref);
        if (!kid.exists) return null;
        const approved = await tx.get(family.ref.collection('invoices')
          .where('kidId', '==', ref.id).where('status', '==', 'approved').count());
        const from = kid.get('mapSteps');
        const to = approved.data().count;
        if (from !== to && apply) tx.update(ref, { mapSteps: to });
        return { from, to };
      });
      if (!result) continue;
      kids += 1;
      if (result.from !== result.to) {
        changed += 1;
        log(`${family.id}/${ref.id}: ${result.from ?? 'none'} -> ${result.to}`);
      }
    }
  }
  return { kids, changed };
}

async function main() {
  const args = process.argv.slice(2);
  const at = args.indexOf('--project');
  const projectId = at === -1 ? undefined : args[at + 1];
  if (!projectId || projectId.startsWith('--')) {
    console.error('Usage: node scripts/backfill-map-steps.mjs --project <id> [--apply]');
    process.exit(1);
  }
  const apply = args.includes('--apply');
  const { initializeApp } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  initializeApp({ projectId });
  const { kids, changed } = await backfillMapSteps(getFirestore(), { apply });
  console.log(`${apply ? 'applied' : 'dry run, nothing written'}: ${projectId}, kids: ${kids}, changed: ${changed}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
