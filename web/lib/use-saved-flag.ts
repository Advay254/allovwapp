import { useCallback, useState } from 'react';

/**
 * A yes or no choice remembered in this browser. The dashboard works without browser storage,
 * so a blocked or full store only means the choice is forgotten on the next visit.
 */
export function useSavedFlag(key: string, initial: boolean): [boolean, (next: boolean) => void] {
  const [value, setValue] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(key);
      return saved === null ? initial : saved === '1';
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (next: boolean) => {
      setValue(next);
      try {
        window.localStorage.setItem(key, next ? '1' : '0');
      } catch {
        // Storage is unavailable. The choice still applies until the page is closed.
      }
    },
    [key],
  );
  return [value, set];
}
