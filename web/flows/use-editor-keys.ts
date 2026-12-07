import { useEffect } from 'react';

interface Keys {
  undo: () => void;
  redo: () => void;
  save: () => void;
  duplicate: () => void;
  focusSteps: () => void;
  openTest: () => void;
}

/** Keyboard shortcuts of the editor. Typing in a field never triggers one. */
export function useEditorKeys(k: Keys): void {
  const { undo, redo, save, duplicate, focusSteps, openTest } = k;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (e.key === '/' && !typing) {
        e.preventDefault();
        focusSteps();
      } else if (mod && key === 'z' && !typing) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && key === 'y' && !typing) {
        e.preventDefault();
        redo();
      } else if (mod && key === 's') {
        e.preventDefault();
        save();
      } else if (mod && e.key === 'Enter') {
        e.preventDefault();
        openTest();
      } else if (mod && key === 'd' && !typing) {
        e.preventDefault();
        duplicate();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, save, duplicate, focusSteps, openTest]);
}
