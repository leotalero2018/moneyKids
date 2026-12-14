import { kv } from '../lib/storage.js';

/**
 * The kids who have joined THIS device, so siblings sharing a phone can
 * switch with one tap instead of a new code each time.
 *
 * Each kid gets their own Firebase app, named here: Firebase Auth keeps one
 * signed-in user per app name and Firestore one offline cache per app name,
 * so every kid keeps their own session AND their own cache. A sibling's
 * cached documents are simply not in your app's cache, which is what keeps
 * them private without wiping anything on a switch.
 *
 * Names must be stable across reloads (see firebase.ts), which is why they
 * are stored rather than derived from a counter. The first kid keeps the
 * original name 'kid', so a kid already signed in before this existed stays
 * signed in.
 */
export interface KidProfile {
  appName: string; kidId: string; familyId: string; name: string;
  /** the kid's chosen picture, so the picker can show it */
  avatar?: string | null;
}

export const FIRST_KID_APP_NAME = 'kid';
const LIST_KEY = 'mk.kidProfiles';
const ACTIVE_KEY = 'mk.kidProfiles.active';

function isProfile(v: unknown): v is KidProfile {
  if (typeof v !== 'object' || v === null) return false;
  const p = v as Record<string, unknown>;
  return ['appName', 'kidId', 'familyId', 'name'].every((k) => typeof p[k] === 'string')
    && (p.appName === FIRST_KID_APP_NAME || /^kid-[a-z0-9]+$/.test(p.appName as string));
}

export function listKidProfiles(): KidProfile[] {
  try {
    const parsed: unknown = JSON.parse(kv().getItem(LIST_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isProfile) : [];
  } catch {
    return [];
  }
}

function save(list: KidProfile[]): void { kv().setItem(LIST_KEY, JSON.stringify(list)); }

export function rememberKidProfile(profile: KidProfile): void {
  const list = listKidProfiles();
  const at = list.findIndex((p) => p.appName === profile.appName);
  if (at >= 0) list[at] = profile; else list.push(profile);
  save(list);
}

export function forgetKidProfile(appName: string): void {
  save(listKidProfiles().filter((p) => p.appName !== appName));
  if (kv().getItem(ACTIVE_KEY) === appName) kv().removeItem(ACTIVE_KEY);
}

export function kidProfileFor(kidId: string): KidProfile | undefined {
  return listKidProfiles().find((p) => p.kidId === kidId);
}

export function activeKidAppName(): string {
  const stored = kv().getItem(ACTIVE_KEY);
  return stored && (stored === FIRST_KID_APP_NAME || /^kid-[a-z0-9]+$/.test(stored))
    ? stored : FIRST_KID_APP_NAME;
}

export function setActiveKidAppName(appName: string): void { kv().setItem(ACTIVE_KEY, appName); }

/** A fresh app name for the next kid to join this device. */
export function newKidAppName(): string {
  return `kid-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}
