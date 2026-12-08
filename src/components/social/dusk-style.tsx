export const duskWash = 'bg-[#f8edf0] [.dark_&]:bg-[#30232f]';
export const duskText = 'text-[#743945] [.dark_&]:text-[#ffc0c9]';
export const duskBorder = 'border-[#e6c9d1] [.dark_&]:border-[#5c3d54]';
export const duskAction = 'bg-[#793a4f]! text-white! [.dark_&]:bg-[#f0b9ca]! [.dark_&]:text-[#35212e]!';

export function SocialInitial({ name, glyph, className = '' }: { name: string; glyph?: string | null; className?: string }) {
  const initial = glyph && !/^\?+$/.test(glyph) ? glyph : Array.from(name.trim())[0]?.toLocaleUpperCase() || '?';
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-full font-semibold ${duskWash} ${duskText} ${className}`}>
      {initial}
    </span>
  );
}
