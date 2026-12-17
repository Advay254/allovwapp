import { useEffect } from 'react';
import { MASK } from './masked';

/**
 * For guests only: blurs every element whose own text is a masked placeholder, on every screen.
 * It sets a data attribute and never changes the page structure, so React is not disturbed.
 */
export function useGuestBlur(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let queued = false;
    const mark = () => {
      queued = false;
      for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
        if (el.children.length > 0) continue;
        const text =
          el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
            ? el.value
            : el.textContent;
        if (text?.includes(MASK)) el.setAttribute('data-masked', '');
        else if (el.hasAttribute('data-masked')) el.removeAttribute('data-masked');
      }
    };
    const schedule = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(mark);
    };
    schedule();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, [enabled]);
}
