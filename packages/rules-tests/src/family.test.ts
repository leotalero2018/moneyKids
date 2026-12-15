import { describe, it, beforeEach, afterAll, beforeAll } from 'vitest';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, deleteDoc, where, writeBatch } from 'firebase/firestore';
import { setupTestEnv, parentCtx, kidCtx, seed } from './helpers.js';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';

let env: RulesTestEnvironment;
beforeAll(async () => { env = await setupTestEnv(); });
afterAll(async () => { await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await seed(env, async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'families/fam1'), {
      name: 'Talero', language: 'es', currency: 'COP', createdBy: 'p1', deductionRules: [],
    });
    await setDoc(doc(db, 'families/fam1/members/p1'), { role: 'parent', displayName: 'Leo' });
    await setDoc(doc(db, 'families/fam1/kids/k1'), {
      name: 'Mia', birthYear: 2016, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
    });
    await setDoc(doc(db, 'families/fam2'), {
      name: 'Other', language: 'en', currency: 'USD', createdBy: 'px', deductionRules: [],
    });
  });
});

describe('family isolation', () => {
  it('member parent reads own family; outsider parent cannot', async () => {
    await assertSucceeds(getDoc(doc(parentCtx(env, 'p1').firestore(), 'families/fam1')));
    await assertFails(getDoc(doc(parentCtx(env, 'p1').firestore(), 'families/fam2')));
  });
  it('kid reads own family doc but not another family', async () => {
    await assertSucceeds(getDoc(doc(kidCtx(env, 'fam1', 'k1').firestore(), 'families/fam1')));
    await assertFails(getDoc(doc(kidCtx(env, 'fam1', 'k1').firestore(), 'families/fam2')));
  });
});

describe('family creation and immutability', () => {
  it('a signed-in parent creates a family with themself as founder member (batch)', async () => {
    const db = parentCtx(env, 'p9').firestore();
    const batch = writeBatch(db);
    batch.set(doc(db, 'families/fam9'), {
      name: 'New', language: 'en', currency: 'USD', createdBy: 'p9', deductionRules: [],
    });
    batch.set(doc(db, 'families/fam9/members/p9'), { role: 'parent', displayName: 'P9' });
    await assertSucceeds(batch.commit());
  });
  it('rejects a family created without the founder member doc (unreachable family)', async () => {
    const db = parentCtx(env, 'p9').firestore();
    // no member doc in the batch → family would be authorizable by nobody
    await assertFails(setDoc(doc(db, 'families/fam10'), {
      name: 'Orphan', language: 'en', currency: 'USD', createdBy: 'p9', deductionRules: [],
    }));
    // and a member doc for someone *else* does not satisfy it either
    const batch = writeBatch(db);
    batch.set(doc(db, 'families/fam11'), {
      name: 'Orphan2', language: 'en', currency: 'USD', createdBy: 'p9', deductionRules: [],
    });
    batch.set(doc(db, 'families/fam11/members/pOther'), { role: 'parent', displayName: 'Other' });
    await assertFails(batch.commit());
  });
  it('kid tokens cannot create families', async () => {
    const db = kidCtx(env, 'fam1', 'k1').firestore();
    await assertFails(setDoc(doc(db, 'families/fam8'), {
      name: 'X', language: 'en', currency: 'USD', createdBy: 'kid_fam1_k1', deductionRules: [],
    }));
  });
  it('currency is immutable, deductionRules not client-writable, name is editable', async () => {
    const db = parentCtx(env, 'p1').firestore();
    await assertFails(updateDoc(doc(db, 'families/fam1'), { currency: 'USD' }));
    await assertFails(updateDoc(doc(db, 'families/fam1'), { deductionRules: [{ nameEs: 'x', nameEn: 'x', basisPoints: 100, destination: 'withheld' }] }));
    await assertSucceeds(updateDoc(doc(db, 'families/fam1'), { name: 'Talero-Ruiz' }));
  });
});

describe('coin piles', () => {
  const fam = 'families/fam1';
  it('parent sets a valid, strictly ascending pile set', async () => {
    const db = parentCtx(env, 'p1').firestore();
    await assertSucceeds(updateDoc(doc(db, fam), { coinPiles: { small: 2000, medium: 5000, big: 10000 } }));
  });
  it('rejects non-ascending, malformed or out-of-range piles', async () => {
    const db = parentCtx(env, 'p1').firestore();
    await assertFails(updateDoc(doc(db, fam), { coinPiles: { small: 5000, medium: 5000, big: 10000 } }));
    await assertFails(updateDoc(doc(db, fam), { coinPiles: { small: 1, medium: 2, big: 3, x: 4 } }));
    await assertFails(updateDoc(doc(db, fam), { coinPiles: { small: 1, medium: 2 } }));
    await assertFails(updateDoc(doc(db, fam), { coinPiles: { small: 0, medium: 2, big: 3 } }));
    await assertFails(updateDoc(doc(db, fam), { coinPiles: { small: 1.5, medium: 2, big: 3 } }));
    await assertFails(updateDoc(doc(db, fam), { coinPiles: { small: 1, medium: 2, big: 100000001 } }));
    await assertFails(updateDoc(doc(db, fam), { coinPiles: 'lots' }));
  });
  it('a kid never writes the family doc', async () => {
    const db = kidCtx(env, 'fam1', 'k1').firestore();
    await assertFails(updateDoc(doc(db, fam), { coinPiles: { small: 2000, medium: 5000, big: 10000 } }));
  });
});

describe('kids docs', () => {
  it('parent creates a kid with zero balances only', async () => {
    const db = parentCtx(env, 'p1').firestore();
    await assertSucceeds(setDoc(doc(db, 'families/fam1/kids/k2'), {
      name: 'Leo Jr', birthYear: 2019, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
    }));
    await assertFails(setDoc(doc(db, 'families/fam1/kids/k3'), {
      name: 'Rich', birthYear: 2019, deductionsEnabled: false, spendableBalance: 5000, savingsBalance: 0,
    }));
  });
  it('nobody client-side can touch balances; parent can edit other fields', async () => {
    const pdb = parentCtx(env, 'p1').firestore();
    await assertFails(updateDoc(doc(pdb, 'families/fam1/kids/k1'), { spendableBalance: 100 }));
    await assertFails(updateDoc(doc(pdb, 'families/fam1/kids/k1'), { savingsBalance: 100 }));
    await assertSucceeds(updateDoc(doc(pdb, 'families/fam1/kids/k1'), { deductionsEnabled: true }));
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    await assertFails(updateDoc(doc(kdb, 'families/fam1/kids/k1'), { spendableBalance: 100 }));
  });
  it('kid reads own doc, not a sibling doc; kid docs are not deletable', async () => {
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    await assertSucceeds(getDoc(doc(kdb, 'families/fam1/kids/k1')));
    await seed(env, async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'families/fam1/kids/k2'), {
        name: 'Sib', birthYear: 2014, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
      });
    });
    await assertFails(getDoc(doc(kdb, 'families/fam1/kids/k2')));
    await assertFails(deleteDoc(doc(parentCtx(env, 'p1').firestore(), 'families/fam1/kids/k1')));
  });
  it('accepts a real age-mode override, and only a real one', async () => {
    const pdb = parentCtx(env, 'p1').firestore();
    await assertSucceeds(updateDoc(doc(pdb, 'families/fam1/kids/k1'), { ageModeOverride: '5-8' }));
    await assertSucceeds(updateDoc(doc(pdb, 'families/fam1/kids/k1'), { ageModeOverride: null }));
    await assertFails(updateDoc(doc(pdb, 'families/fam1/kids/k1'), { ageModeOverride: 'banana' }));
    await assertFails(updateDoc(doc(pdb, 'families/fam1/kids/k1'), { ageModeOverride: 3 }));
    // a kid cannot choose their own mode
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    await assertFails(updateDoc(doc(kdb, 'families/fam1/kids/k1'), { ageModeOverride: '12-16' }));
  });

  it('a kid picks their own avatar from the list, and changes nothing else', async () => {
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    await assertSucceeds(updateDoc(doc(kdb, 'families/fam1/kids/k1'), { avatar: 'trex' }));
    await assertSucceeds(updateDoc(doc(kdb, 'families/fam1/kids/k1'), { avatar: 'fairy' }));
    // only real avatars
    await assertFails(updateDoc(doc(kdb, 'families/fam1/kids/k1'), { avatar: 'banana' }));
    await assertFails(updateDoc(doc(kdb, 'families/fam1/kids/k1'), { avatar: 7 }));
    // the avatar is not a way in for anything else
    await assertFails(updateDoc(doc(kdb, 'families/fam1/kids/k1'), { avatar: 'dino', name: 'Boss' }));
    await assertFails(updateDoc(doc(kdb, 'families/fam1/kids/k1'), { avatar: 'dino', spendableBalance: 1 }));
    await assertFails(updateDoc(doc(kdb, 'families/fam1/kids/k1'), { deductionsEnabled: true }));
    // nor for a sibling's doc
    await seed(env, async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'families/fam1/kids/k2'), {
        name: 'Sib', birthYear: 2014, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
      });
    });
    await assertFails(updateDoc(doc(kdb, 'families/fam1/kids/k2'), { avatar: 'cat' }));
  });

  it('a parent may set or clear an avatar, but only a real one', async () => {
    const pdb = parentCtx(env, 'p1').firestore();
    await assertSucceeds(updateDoc(doc(pdb, 'families/fam1/kids/k1'), { avatar: 'unicorn' }));
    await assertSucceeds(updateDoc(doc(pdb, 'families/fam1/kids/k1'), { avatar: null }));
    await assertFails(updateDoc(doc(pdb, 'families/fam1/kids/k1'), { avatar: '<script>' }));
    await assertSucceeds(setDoc(doc(pdb, 'families/fam1/kids/k4'), {
      name: 'Nina', birthYear: 2019, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
      avatar: 'butterfly',
    }));
    await assertFails(setDoc(doc(pdb, 'families/fam1/kids/k5'), {
      name: 'Nope', birthYear: 2019, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
      avatar: 'nope',
    }));
  });

  const setSteps = (mapSteps: number, extra: Record<string, unknown> = {}) => seed(env, async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'families/fam1/kids/k1'), { mapSteps, ...extra });
  });

  it('nobody but the server writes mapSteps', async () => {
    await setSteps(3);
    for (const db of [parentCtx(env, 'p1').firestore(), kidCtx(env, 'fam1', 'k1').firestore()]) {
      await assertFails(updateDoc(doc(db, 'families/fam1/kids/k1'), { mapSteps: 99 }));
      await assertFails(updateDoc(doc(db, 'families/fam1/kids/k1'), { avatar: 'fox', mapSteps: 99 }));
    }
  });

  it('a new kid starts with no steps', async () => {
    const pdb = parentCtx(env, 'p1').firestore();
    const base = {
      name: 'Nina', birthYear: 2019, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
    };
    await assertFails(setDoc(doc(pdb, 'families/fam1/kids/kNew'), { ...base, mapSteps: 60 }));
    await assertFails(setDoc(doc(pdb, 'families/fam1/kids/kNew'), { ...base, avatar: 'robot' }));
    await assertSucceeds(setDoc(doc(pdb, 'families/fam1/kids/kNew'), { ...base, mapSteps: 0 }));
  });

  it('a special avatar needs its steps', async () => {
    const ref = doc(kidCtx(env, 'fam1', 'k1').firestore(), 'families/fam1/kids/k1');
    // a kid doc from before the map has no mapSteps at all
    await assertFails(updateDoc(ref, { avatar: 'robot' }));
    await assertSucceeds(updateDoc(ref, { avatar: 'trex' }));
    await setSteps(4);
    await assertFails(updateDoc(ref, { avatar: 'robot' }));
    await setSteps(5);
    await assertSucceeds(updateDoc(ref, { avatar: 'robot' }));
    await assertFails(updateDoc(ref, { avatar: 'peacock' }));
    await setSteps(60);
    await assertSucceeds(updateDoc(ref, { avatar: 'crown' }));
  });

  it('a parent can still edit a kid who wears an earned avatar', async () => {
    await setSteps(5, { avatar: 'robot' });
    const pdb = parentCtx(env, 'p1').firestore();
    await assertSucceeds(updateDoc(doc(pdb, 'families/fam1/kids/k1'), { deductionsEnabled: true }));
  });

  it('an avatar already worn never blocks other edits, even with too few steps', async () => {
    await setSteps(3, { avatar: 'crown' });
    const kidPath = 'families/fam1/kids/k1';
    const pdb = parentCtx(env, 'p1').firestore();
    await assertSucceeds(updateDoc(doc(pdb, kidPath), { deductionsEnabled: true }));
    // wearing one does not open the others
    await assertFails(updateDoc(doc(kidCtx(env, 'fam1', 'k1').firestore(), kidPath), { avatar: 'robot' }));
  });

  it('kid cannot list the whole kids collection but a query constrained to their own doc succeeds', async () => {
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    await assertFails(getDocs(collection(kdb, 'families/fam1/kids')));
    const constrained = query(
      collection(kdb, 'families/fam1/kids'),
      where('__name__', '==', doc(kdb, 'families/fam1/kids/k1')),
    );
    await assertSucceeds(getDocs(constrained));
  });
});
