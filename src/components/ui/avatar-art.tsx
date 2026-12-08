import Image from 'next/image';
import { AVATAR_OPTIONS, avatarGlyph } from '@/lib/avatars';

const avatarIds = new Set<string>(AVATAR_OPTIONS.map(({ id }) => id));

export function AvatarArt({ id }: { id?: string | null }) {
  if (!id || !avatarIds.has(id)) return <span aria-hidden="true">{avatarGlyph(id)}</span>;
  return <Image aria-hidden="true" alt="" src={`/avatars/${id}.webp`} width={56} height={56}
    unoptimized draggable={false} className="h-[1.6em] w-[1.6em] shrink-0 rounded-full object-contain" />;
}
