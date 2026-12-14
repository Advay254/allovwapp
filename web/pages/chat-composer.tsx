import { useMutation } from '@tanstack/react-query';
import { FileText, Image, Paperclip, Send, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { ChatDto, MessageDto } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { ApiError, api } from '../lib/api';

export const recipientOf = (chatId: string): string =>
  chatId.endsWith('@s.whatsapp.net') ? (chatId.split('@')[0] ?? chatId) : chatId;

const kindOf = (file: File): string =>
  file.type.startsWith('image/')
    ? 'image'
    : file.type.startsWith('video/')
      ? 'video'
      : file.type.startsWith('audio/')
        ? 'audio'
        : 'document';

/** Nothing is sent when a file is chosen. It is shown first, with a caption, Send and Cancel. */
function FilePreview({
  file,
  asDocument,
  onClose,
  send,
  sending,
  error,
}: {
  file: File | null;
  asDocument: boolean;
  onClose: () => void;
  send: (caption: string) => void;
  sending: boolean;
  error: string | null;
}) {
  const [caption, setCaption] = useState('');
  const url = useMemo(
    () =>
      file && !asDocument && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(file)
        : '',
    [file, asDocument],
  );
  useEffect(() => {
    setCaption('');
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [url, file]);
  const kind = file ? kindOf(file) : 'document';
  return (
    <Dialog open={file !== null} onClose={onClose} title="Send a file">
      {kind === 'image' && url ? (
        <img src={url} alt="Preview" className="mx-auto max-h-64 rounded-md" />
      ) : (
        <p className="flex items-center gap-2 text-sm">
          <FileText className="h-6 w-6 shrink-0 text-muted" aria-hidden="true" />
          <span className="min-w-0 truncate">{file?.name}</span>
        </p>
      )}
      <label htmlFor="caption" className="mt-3 block text-sm font-medium">
        Caption
      </label>
      <input
        id="caption"
        value={caption}
        maxLength={1024}
        onChange={(event) => setCaption(event.target.value)}
        className="min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-base"
      />
      {error ? (
        <div className="mt-2">
          <Banner tone="warning" title={error} />
        </div>
      ) : null}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button icon={Send} loading={sending} onClick={() => send(caption.trim())}>
          Send
        </Button>
      </div>
    </Dialog>
  );
}

export function Composer({
  chat,
  replyTo,
  editing,
  onDone,
  dropped,
}: {
  chat: ChatDto;
  replyTo: MessageDto | null;
  editing: MessageDto | null;
  onDone: () => void;
  /** A file dragged onto the thread. */
  dropped: File | null;
}) {
  const [text, setText] = useState('');
  const [menu, setMenu] = useState(false);
  const [picked, setPicked] = useState<{ file: File; asDocument: boolean } | null>(null);
  const mediaInput = useRef<HTMLInputElement>(null);
  const documentInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setText(editing?.text ?? '');
  }, [editing]);
  useEffect(() => {
    if (dropped) setPicked({ file: dropped, asDocument: false });
  }, [dropped]);

  const send = useMutation({
    mutationFn: () =>
      editing
        ? api.patch(`/sessions/${chat.sessionId}/messages/${editing.id}`, { text: text.trim() })
        : api.post(`/sessions/${chat.sessionId}/messages`, {
            to: recipientOf(chat.chatId),
            text: text.trim(),
            ...(replyTo ? { replyTo: replyTo.id } : {}),
          }),
    onSuccess: () => {
      setText('');
      onDone();
    },
  });
  const attach = useMutation({
    mutationFn: ({
      file,
      asDocument,
      caption,
    }: {
      file: File;
      asDocument: boolean;
      caption: string;
    }) => {
      const query = new URLSearchParams({
        to: recipientOf(chat.chatId),
        type: asDocument ? 'document' : kindOf(file),
        fileName: file.name.slice(0, 200),
      });
      if (caption) query.set('caption', caption);
      if (replyTo) query.set('replyTo', replyTo.id);
      return api.upload(`/sessions/${chat.sessionId}/messages/upload?${query.toString()}`, file);
    },
    onSuccess: () => {
      setPicked(null);
      onDone();
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (text.trim()) send.mutate();
  };
  const choose = (files: FileList | null, asDocument: boolean) => {
    const file = files?.[0];
    if (file) {
      attach.reset();
      setPicked({ file, asDocument });
    }
    setMenu(false);
  };

  return (
    <form onSubmit={submit} className="border-t border-line p-2 md:p-3" noValidate>
      {replyTo || editing ? (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-md bg-canvas px-3 py-1 text-sm text-muted">
          <span className="truncate">
            {editing ? 'Editing your message' : `Replying to: ${replyTo?.text ?? 'a message'}`}
          </span>
          <button
            type="button"
            aria-label="Cancel"
            onClick={() => {
              setText('');
              onDone();
            }}
            className="inline-flex h-11 w-11 items-center justify-center"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}
      <div aria-live="polite">
        {send.error instanceof ApiError ? (
          <div className="mb-2">
            <Banner tone="warning" title={send.error.message} />
          </div>
        ) : null}
      </div>
      {menu ? (
        <div className="mb-2 flex flex-wrap gap-2">
          <Button variant="secondary" icon={Image} onClick={() => mediaInput.current?.click()}>
            Photo or video
          </Button>
          <Button
            variant="secondary"
            icon={FileText}
            onClick={() => documentInput.current?.click()}
          >
            Document
          </Button>
        </div>
      ) : null}
      <div className="flex items-end gap-2">
        <input
          ref={mediaInput}
          type="file"
          accept="image/*,video/*"
          className="hidden"
          aria-label="Photo or video file"
          onChange={(event) => {
            choose(event.target.files, false);
            event.target.value = '';
          }}
        />
        <input
          ref={documentInput}
          type="file"
          className="hidden"
          aria-label="Document file"
          onChange={(event) => {
            choose(event.target.files, true);
            event.target.value = '';
          }}
        />
        <button
          type="button"
          aria-label="Attach a file"
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-line-strong hover:bg-canvas"
        >
          <Paperclip className="h-5 w-5" aria-hidden="true" />
        </button>
        <label htmlFor="composer" className="sr-only">
          Message
        </label>
        <textarea
          id="composer"
          rows={1}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onPaste={(event) => {
            const image = [...event.clipboardData.files].find((f) => f.type.startsWith('image/'));
            if (image) {
              event.preventDefault();
              setPicked({ file: image, asDocument: false });
            }
          }}
          maxLength={4096}
          placeholder="Write a message"
          className="max-h-32 min-h-11 min-w-0 flex-1 rounded-md border border-line-strong bg-surface px-3 py-2 text-base"
        />
        <Button type="submit" icon={Send} loading={send.isPending} disabled={!text.trim()}>
          {editing ? 'Save' : 'Send'}
        </Button>
      </div>
      <FilePreview
        file={picked?.file ?? null}
        asDocument={picked?.asDocument ?? false}
        onClose={() => setPicked(null)}
        sending={attach.isPending}
        error={attach.error instanceof ApiError ? attach.error.message : null}
        send={(caption) => picked && attach.mutate({ ...picked, caption })}
      />
    </form>
  );
}
