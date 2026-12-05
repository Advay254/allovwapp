import { useEffect, useState } from 'react';
import * as QRCode from 'qrcode';

/** Draws the QR text as an inline SVG, so no image data URL and no extra CSP rule is needed. */
export function QrCode({ value }: { value: string }) {
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    QRCode.toString(value, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' })
      .then((markup) => {
        if (current) setSvg(markup);
      })
      .catch(() => {
        if (current) setSvg(null);
      });
    return () => {
      current = false;
    };
  }, [value]);

  if (!svg)
    return <div className="h-60 w-60 animate-pulse rounded-md bg-line" aria-hidden="true" />;
  return (
    <div
      role="img"
      aria-label="QR code to scan with WhatsApp"
      className="h-60 w-60 rounded-md border border-line bg-white p-1 [&>svg]:h-full [&>svg]:w-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
