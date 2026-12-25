import { API_PREFIX } from '@allov/shared';

/** The photo when there is one, otherwise the first letter of the name. */
export function UserAvatar({
  name,
  version,
  className = 'h-10 w-10 text-base',
}: {
  name: string;
  version: string | null | undefined;
  className?: string;
}) {
  return (
    <span
      className={`primary-btn inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-extrabold uppercase text-white ${className}`}
    >
      {version ? (
        <img
          src={`${API_PREFIX}/profile/avatar?v=${encodeURIComponent(version)}`}
          alt=""
          className="h-full w-full object-cover"
        />
      ) : (
        <span aria-hidden="true">{name.slice(0, 1)}</span>
      )}
    </span>
  );
}
