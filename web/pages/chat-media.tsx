import { Download, FileText } from 'lucide-react';
import { useState } from 'react';
import type { MessageDto } from '@allov/shared';
import { Dialog } from '../components/dialog';
import { VideoPlayer } from '../components/video-player';

const fileSize = (bytes: number): string =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** A received or sent file. When it cannot be read any more the bubble says so in plain words. */
export function MediaFile({ message, url }: { message: MessageDto; url: string }) {
  const [failed, setFailed] = useState(false);
  const [viewing, setViewing] = useState(false);
  const note =
    message.mediaNote && !message.mediaKept ? (
      <p className="mb-1 text-xs text-muted">{message.mediaNote}</p>
    ) : null;
  if (failed)
    return (
      <p className="mb-1 text-sm italic text-muted">
        {message.mediaNote ?? 'This file is no longer stored.'}
      </p>
    );

  let file: JSX.Element | null = null;
  if (message.type === 'sticker')
    file = (
      <img
        src={url}
        alt="Sticker"
        loading="lazy"
        onError={() => setFailed(true)}
        className="mb-1 h-32 w-32 object-contain"
      />
    );
  else if (message.type === 'image')
    file = (
      <>
        <button
          type="button"
          onClick={() => setViewing(true)}
          aria-label="Open photo"
          className="mb-1 block min-h-11 min-w-11"
        >
          <img
            src={url}
            alt="Photo"
            loading="lazy"
            onError={() => setFailed(true)}
            className="max-h-64 rounded-md"
          />
        </button>
        <Dialog open={viewing} onClose={() => setViewing(false)} title="Photo">
          <img src={url} alt="Photo, full size" className="mx-auto max-h-[70dvh] rounded-md" />
          <a href={url} download className="inline-flex min-h-11 items-center text-sm text-link">
            Download
          </a>
        </Dialog>
      </>
    );
  else if (message.type === 'video')
    file = <VideoPlayer src={url} className="mb-1 max-h-64 w-full rounded-md" />;
  else if (message.type === 'audio' || message.type === 'voice')
    file = (
      <audio
        src={url}
        controls
        preload="metadata"
        aria-label={message.type === 'voice' ? 'Voice note' : 'Audio'}
        onError={() => setFailed(true)}
        className="mb-1 w-64 max-w-full"
      />
    );
  else if (message.type === 'document')
    file = (
      <a
        href={url}
        download
        className="mb-1 flex min-h-11 items-center gap-2 rounded-md border border-line bg-surface p-2"
      >
        <FileText className="h-6 w-6 shrink-0 text-muted" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-ink">{message.mediaFilename ?? 'File'}</span>
          {message.mediaSize ? (
            <span className="block text-xs text-muted">{fileSize(message.mediaSize)}</span>
          ) : null}
        </span>
        <Download className="h-5 w-5 shrink-0 text-link" aria-hidden="true" />
        <span className="sr-only">Download</span>
      </a>
    );
  return (
    <>
      {file}
      {note}
    </>
  );
}
