import { Users } from 'lucide-react';

/** An initial letter in a circle. Groups and people without a name get an icon or a plain mark. */
export function ChatAvatar({
  title,
  group = false,
  small = false,
}: {
  title: string;
  group?: boolean;
  small?: boolean;
}) {
  const letter = /\p{L}/u.exec(title)?.[0]?.toUpperCase() ?? '#';
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full border border-line bg-soft-info font-semibold text-link ${small ? 'h-8 w-8 text-xs' : 'h-11 w-11 text-base'}`}
    >
      {group ? <Users className={small ? 'h-4 w-4' : 'h-5 w-5'} /> : letter}
    </span>
  );
}
