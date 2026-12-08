'use client';

import Image from 'next/image';
import { useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Share2 } from 'lucide-react';
import { AVATAR_OPTIONS } from '@/lib/avatars';
import { SwipeChoicePad } from './swipe-choice-pad';

type Avatar = (typeof AVATAR_OPTIONS)[number];
export type AvatarId = Avatar['id'];
const avatarPath = (id: AvatarId) => `/avatars/${id}.webp`;

async function makeCard(avatar: Avatar): Promise<File> {
  const artwork = new window.Image();
  artwork.src = avatarPath(avatar.id);
  await artwork.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1080;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas unavailable');
  context.fillStyle = '#f5efe4';
  context.fillRect(0, 0, 1080, 1080);
  context.strokeStyle = '#d6cbb9';
  context.lineWidth = 3;
  context.strokeRect(42, 42, 996, 996);
  context.textAlign = 'center';
  context.fillStyle = '#292d33';
  context.font = '600 36px system-ui, sans-serif';
  context.fillText('ANON CONNECT', 540, 134);
  context.drawImage(artwork, 266, 176, 548, 548);
  context.font = 'bold 88px system-ui, sans-serif';
  context.fillText(avatar.name, 540, 808);
  context.font = '500 34px system-ui, sans-serif';
  context.fillText('Which avatar would you pick?', 540, 881);
  context.font = '500 26px system-ui, sans-serif';
  context.fillText('an-on-con.vercel.app', 540, 945);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((result) => result ? resolve(result) : reject(new Error('Image export failed')), 'image/png')
  );
  return new File([blob], `anon-connect-${avatar.id}.png`, { type: 'image/png' });
}

function downloadCard(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

export function AvatarPicker({ selected, onSelect }: { selected: AvatarId; onSelect: (id: AvatarId) => void }) {
  const [sharing, setSharing] = useState(false);
  const [notice, setNotice] = useState('');
  const [index, setIndex] = useState(() => Math.max(0, AVATAR_OPTIONS.findIndex((avatar) => avatar.id === selected)));
  const current = AVATAR_OPTIONS.find((avatar) => avatar.id === selected) ?? AVATAR_OPTIONS[0];
  const viewed = AVATAR_OPTIONS[index];
  function browse(delta: number) { setIndex((i) => (i + delta + AVATAR_OPTIONS.length) % AVATAR_OPTIONS.length); }
  function select(id: AvatarId) { onSelect(id); setNotice(''); }


  async function shareCard() {
    if (sharing) return;
    setNotice('');
    setSharing(true);
    try {
      const file = await makeCard(current);
      const payload = { files: [file], title: 'My Anon Connect avatar' };
      if (navigator.canShare?.(payload) && navigator.share) {
        try {
          await navigator.share(payload);
          return;
        } catch (error) {
          if (error instanceof Error && error.name === 'AbortError') return;
        }
      }
      downloadCard(file);
      setNotice('Avatar card downloaded.');
    } catch {
      setNotice('Couldn’t create the image. Please try again.');
    } finally {
      setSharing(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2 sm:hidden">
        <SwipeChoicePad label="Browse illustrated avatars" onLeft={() => browse(1)} onRight={() => browse(-1)}>
          <div className="relative rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-3 text-center">
            <Image src={avatarPath(viewed.id)} alt="" width={160} height={160} unoptimized draggable={false} className="mx-auto aspect-square w-40 object-contain" />
            <p className="mt-1 font-semibold" aria-live="polite">{viewed.name}</p>
            <p className="text-xs text-[var(--color-muted)]">{index + 1} of {AVATAR_OPTIONS.length}</p>
          </div>
        </SwipeChoicePad>
        <div className="grid grid-cols-[44px_1fr_44px] gap-2">
          <button type="button" aria-label="Previous avatar" onClick={() => browse(-1)} className="grid min-h-11 place-items-center rounded-lg border border-[var(--color-border)]"><ChevronLeft aria-hidden className="h-5 w-5" /></button>
          <button type="button" aria-pressed={selected === viewed.id} onClick={() => select(viewed.id)} className="min-h-11 rounded-lg bg-[var(--color-primary)] px-2 text-sm font-medium text-[var(--color-primary-foreground)]">
            {selected === viewed.id ? `${viewed.name} selected` : `Choose ${viewed.name}`}
          </button>
          <button type="button" aria-label="Next avatar" onClick={() => browse(1)} className="grid min-h-11 place-items-center rounded-lg border border-[var(--color-border)]"><ChevronRight aria-hidden className="h-5 w-5" /></button>
        </div>
        <p className="text-xs text-[var(--color-muted)]">Swipe to browse. Tap Choose to select an avatar.</p>
      </div>
      <div className="hidden gap-2 sm:grid sm:grid-cols-4" role="group" aria-label="Profile avatars">
        {AVATAR_OPTIONS.map((avatar) => {
          const active = selected === avatar.id;
          return (
            <button key={avatar.id} type="button" aria-pressed={active} onClick={() => select(avatar.id)}
              className={`relative flex min-w-0 flex-col items-center gap-1 rounded-lg border px-1 py-2 text-center transition-colors ${active ? 'border-[var(--color-primary)] bg-[var(--color-accent-subtle)] ring-1 ring-[var(--color-primary)]' : 'border-[var(--color-border)] bg-[var(--color-surface-raised)] hover:border-[var(--color-muted)]'}`}>
              <Image src={avatarPath(avatar.id)} alt="" width={76} height={76} unoptimized draggable={false} className="aspect-square w-14 object-contain sm:w-[68px]" />
              <span className="truncate text-xs font-medium">{avatar.name}</span>
              {active && <Check aria-hidden="true" className="absolute right-1.5 top-1.5 h-3.5 w-3.5" />}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1" >
        <button type="button" disabled={sharing} onClick={shareCard}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium hover:bg-[var(--color-surface-raised)] disabled:opacity-50">
          <Share2 aria-hidden="true" className="h-4 w-4" />
          {sharing ? 'Making image…' : 'Share avatar'}
        </button>
        <p className="text-xs text-[var(--color-muted)]">Share {current.name} as a card. It won’t include your handle.</p>
        <p role="status" className="w-full text-xs text-[var(--color-muted)]">{notice}</p>
      </div>
    </div>
  );
}
