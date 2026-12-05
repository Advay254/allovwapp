import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { Banner } from './banner';
import { Button } from './button';

/** Shows a secret once, with a copy button. It cannot be shown again after the dialog closes. */
export function SecretReveal({ label, secret }: { label: string; secret: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  return (
    <div className="space-y-3">
      <Banner tone="warning" title="Copy it now">
        This {label} is shown only once. Only a hashed or encrypted form is kept, so it cannot be
        shown again.
      </Banner>
      <p className="break-all rounded-md border border-line bg-canvas p-3 font-mono text-sm text-ink">
        {secret}
      </p>
      <div aria-live="polite">
        <Button variant="secondary" icon={copied ? Check : Copy} onClick={() => void copy()}>
          {copied ? 'Copied' : `Copy ${label}`}
        </Button>
        {failed ? (
          <p className="mt-2 text-sm text-danger">
            Copy failed. Select the text and copy it by hand.
          </p>
        ) : null}
      </div>
    </div>
  );
}
