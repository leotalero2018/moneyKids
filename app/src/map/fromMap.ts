import { useSearchParams } from 'react-router-dom';

/**
 * What a kid starts on the map ends on the map. Kept in the URL rather than in
 * navigation state, so it survives a reload halfway through (the camera can
 * make a phone drop the page).
 */
export function withFromMap(path: string): string {
  return `${path}${path.includes('?') ? '&' : '?'}from=map`;
}

/** This screen was opened from the map. */
export function useFromMap(): boolean {
  const [params] = useSearchParams();
  return params.get('from') === 'map';
}

/** Navigation state for going back to the map right after sending something. */
export const JUST_SENT = { justSent: true } as const;
