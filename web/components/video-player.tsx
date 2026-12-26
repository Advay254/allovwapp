import { useState } from 'react';

/** A video that falls back to a download card when the browser cannot play it. */
export function VideoPlayer({
  src,
  className,
  preload = 'metadata',
  poster,
}: {
  src: string;
  className: string;
  preload?: 'metadata' | 'none';
  poster?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="mb-2 rounded-md border border-line p-3">
        <p className="text-sm text-muted">This video cannot be played here. Download it instead.</p>
        <a href={src} download className="inline-flex min-h-11 items-center text-sm text-link">
          Download video
        </a>
      </div>
    );
  }
  return (
    <video
      src={src}
      controls
      playsInline
      preload={preload}
      poster={poster}
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
