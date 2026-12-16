import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { STARTER_CATALOG, catalogPriceInMinor } from '@money-kids/shared';
import type { FirebaseBundle } from '../firebase.js';

export { STARTER_CATALOG, catalogPriceInMinor, PILLARS } from '@money-kids/shared';
export type { CatalogEntry, Pillar } from '@money-kids/shared';

/** Writes the whole catalog in one batch, scaled to the family currency. */
export async function seedCatalog(
  fb: FirebaseBundle, familyId: string, currency: string, uid: string,
): Promise<void> {
  const { db } = fb;
  const batch = writeBatch(db);
  for (const entry of STARTER_CATALOG) {
    batch.set(doc(collection(db, `families/${familyId}/activities`)), {
      titleEs: entry.titleEs,
      titleEn: entry.titleEn,
      descriptionEs: entry.descriptionEs,
      descriptionEn: entry.descriptionEn,
      suggestedPrice: catalogPriceInMinor(entry.suggestedMajor, currency),
      category: entry.category,
      repeatable: entry.repeatable,
      icon: entry.icon,
      active: true,
      createdBy: uid,
      createdAt: serverTimestamp(),
    });
  }
  await batch.commit();
}
