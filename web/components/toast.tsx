import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

type Tone = 'success' | 'danger' | 'info';
interface Toast {
  id: number;
  tone: Tone;
  text: string;
}

interface ToastApi {
  show: (text: string, tone?: Tone) => void;
}

const ToastContext = createContext<ToastApi>({ show: () => undefined });

const ICONS = { success: CircleCheck, danger: CircleAlert, info: Info } as const;
const SHOWN = 3;
const LIFETIME_MS = 6000;

/** Short notices that fade away. Errors stay longer. They are announced to screen readers. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const show = useCallback(
    (text: string, tone: Tone = 'success') => {
      const id = next.current++;
      setToasts((t) => [...t.slice(-(SHOWN - 1)), { id, tone, text }]);
      setTimeout(() => dismiss(id), tone === 'danger' ? LIFETIME_MS * 2 : LIFETIME_MS);
    },
    [dismiss],
  );
  const api = useMemo(() => ({ show }), [show]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 p-4"
        role="region"
        aria-label="Notifications"
      >
        {toasts.map((t) => {
          const Icon = ICONS[t.tone];
          return (
            <div
              key={t.id}
              role={t.tone === 'danger' ? 'alert' : 'status'}
              className="pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-md border border-line-strong bg-surface p-3 text-sm text-ink shadow-pop"
            >
              <Icon
                className={`mt-0.5 h-5 w-5 shrink-0 ${t.tone === 'success' ? 'text-ok' : t.tone === 'danger' ? 'text-danger' : 'text-accent'}`}
                aria-hidden="true"
              />
              <p className="flex-1">{t.text}</p>
              <button
                type="button"
                aria-label="Dismiss"
                onClick={() => dismiss(t.id)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-sm hover:bg-canvas"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = (): ToastApi => useContext(ToastContext);
