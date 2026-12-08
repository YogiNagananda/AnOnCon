// Keep these IDs stable: they are saved in existing Supabase profiles.
export const AVATAR_OPTIONS = [
  { id: 'fox', name: 'Fox', glyph: '\u{1F98A}' },
  { id: 'wolf', name: 'Wolf', glyph: '\u{1F43A}' },
  { id: 'cat', name: 'Cat', glyph: '\u{1F431}' },
  { id: 'panda', name: 'Panda', glyph: '\u{1F43C}' },
  { id: 'owl', name: 'Owl', glyph: '\u{1F989}' },
  { id: 'dragon', name: 'Dragon', glyph: '\u{1F432}' },
  { id: 'unicorn', name: 'Unicorn', glyph: '\u{1F984}' },
  { id: 'alien', name: 'Alien', glyph: '\u{1F47D}' },
  { id: 'robot', name: 'Robot', glyph: '\u{1F916}' },
  { id: 'ghost', name: 'Ghost', glyph: '\u{1F47B}' },
  { id: 'ninja', name: 'Ninja', glyph: '\u{1F977}' },
  { id: 'astronaut', name: 'Astronaut', glyph: '\u{1F9D1}\u200D\u{1F680}' },
] as const;

const glyphById = new Map<string, string>(AVATAR_OPTIONS.map(({ id, glyph }) => [id, glyph]));

export function avatarGlyph(id: string | null | undefined) {
  return glyphById.get(id ?? '') ?? '\u{1F464}';
}
