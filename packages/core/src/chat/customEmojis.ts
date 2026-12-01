/**
 * Emojis personalizados del servidor dentro del texto de un mensaje. Van como token: `<:nombre:id>`, o
 * `<a:nombre:id>` si es animado. En el composer se ven como `:nombre:` y se pasan a token al enviar (igual que las
 * menciones). Server-Roles valida que el emoji sea de este servidor y Chat guarda una copia en `emojis`, así el
 * mensaje se sigue viendo si el emoji se elimina.
 */

import type { CustomReactionEmoji } from './reactions';

/** Un emoji del texto, como lo devuelve Chat en `emojis`. */
export interface MessageEmoji {
  id: string;
  name: string;
  imageUrl: string;
  animated: boolean;
}

export type EmojiSegment =
  | { type: 'text'; text: string }
  /** `emoji` es null si no hay copia de ese emoji: se muestra como `:nombre:`. */
  | { type: 'emoji'; id: string; name: string; emoji: MessageEmoji | null };

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const TOKEN_SOURCE = `<(a?):([A-Za-z0-9_]{2,32}):(${UUID})>`;

// Los que se vieron: para dibujar al instante un mensaje propio antes de que Chat devuelva su copia
const known = new Map<string, MessageEmoji>();

/** Recuerda emojis ya vistos (los que trae un mensaje, o el que acaba de elegir el usuario). */
export function rememberCustomEmojis(emojis: ReadonlyArray<MessageEmoji | CustomReactionEmoji> | undefined): void {
  for (const emoji of emojis ?? []) {
    known.set(emoji.id, { id: emoji.id, name: emoji.name, imageUrl: emoji.imageUrl, animated: emoji.animated });
  }
}

/** El token que va en el texto del mensaje. */
export function customEmojiToken(emoji: Pick<MessageEmoji, 'id' | 'name' | 'animated'>): string {
  return `<${emoji.animated ? 'a' : ''}:${emoji.name}:${emoji.id}>`;
}

/** Lo que se ve en el composer al elegir un emoji. */
export function customEmojiLabel(emoji: Pick<MessageEmoji, 'name'>): string {
  return `:${emoji.name}:`;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Pasa a token los `:nombre:` de los emojis elegidos en el composer. Solo `:nombre:` suelto: no dentro de otra
 * palabra ni de un token que ya esté escrito.
 */
export function encodeCustomEmojis(text: string, picked: ReadonlyArray<CustomReactionEmoji | MessageEmoji>): string {
  const byName = new Map<string, CustomReactionEmoji | MessageEmoji>();
  for (const emoji of picked) {
    if (!byName.has(emoji.name)) byName.set(emoji.name, emoji);
  }
  if (byName.size === 0) return text;

  const names = [...byName.keys()].sort((a, b) => b.length - a.length).map(escapeRegExp);
  // Sin lookbehind (Hermes): el carácter anterior se captura y se devuelve
  const pattern = new RegExp(`(^|[^\\w<:]):(${names.join('|')}):(?![\\w:])`, 'g');
  return text.replace(pattern, (_whole, prefix: string, name: string) => {
    return `${prefix}${customEmojiToken(byName.get(name) as MessageEmoji)}`;
  });
}

/** Parte el texto en texto y emojis personalizados, con la copia que trae el mensaje (o la última vista). */
export function splitCustomEmojis(text: string, emojis?: ReadonlyArray<MessageEmoji>): EmojiSegment[] {
  const segments: EmojiSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(new RegExp(TOKEN_SOURCE, 'g'))) {
    const [whole, , name, id] = match;
    const index = match.index ?? 0;
    if (index > cursor) segments.push({ type: 'text', text: text.slice(cursor, index) });
    const emoji = emojis?.find((e) => e.id.toLowerCase() === id.toLowerCase()) ?? known.get(id.toLowerCase()) ?? null;
    segments.push({ type: 'emoji', id, name: emoji?.name ?? name, emoji });
    cursor = index + whole.length;
  }
  if (cursor < text.length) segments.push({ type: 'text', text: text.slice(cursor) });
  return segments;
}

/** El texto con los emojis personalizados como `:nombre:`, para donde no se pueden dibujar (vistas previas). */
export function customEmojisToText(text: string): string {
  return text.replace(new RegExp(TOKEN_SOURCE, 'g'), (_whole, _animated: string, name: string) => `:${name}:`);
}
