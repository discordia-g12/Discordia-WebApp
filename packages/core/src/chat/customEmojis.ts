/**
 * Emojis personalizados del servidor dentro del texto de un mensaje. Van como token: `<:nombre:id>`, o
 * `<a:nombre:id>` si es animado. En el composer (y al editar un mensaje) se ven como `:nombre:` y se pasan a token al
 * enviar o guardar, como hace Discord: quien escribe nunca ve un token. Dentro de un servidor los nombres no se
 * repiten, así que `:nombre:` siempre apunta a un solo emoji. Server-Roles valida que el emoji sea de este servidor y Chat guarda una copia en `emojis`, así el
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

/**
 * Lo que decide Server-Roles al usar un emoji (ADR-011 de Payments): sin Premium, solo los del servidor del canal
 * que no son animados; con Premium, todos los de cualquier servidor del que es miembro. `groups` va con el servidor
 * del canal primero (y los demás solo con Premium).
 */
export function isEmojiLocked(emoji: { animated: boolean }, premium: boolean): boolean {
  return emoji.animated && !premium;
}

/** Los emojis que se pueden usar, en orden: con dos del mismo nombre, gana el del servidor del canal. */
export function usableCustomEmojis(
  groups: ReadonlyArray<{ emojis: ReadonlyArray<CustomReactionEmoji> }>,
  premium: boolean
): CustomReactionEmoji[] {
  return groups.flatMap((group) => group.emojis.filter((emoji) => !isEmojiLocked(emoji, premium)));
}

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
 * Pasa a token los `:nombre:` de los emojis dados (los del servidor, o los elegidos). Solo `:nombre:` suelto: no
 * dentro de otra palabra ni de un token que ya esté escrito. Las mayúsculas no cuentan: los nombres no se repiten
 * aunque cambien de mayúsculas.
 */
export function encodeCustomEmojis(text: string, picked: ReadonlyArray<CustomReactionEmoji | MessageEmoji>): string {
  const byName = new Map<string, CustomReactionEmoji | MessageEmoji>();
  for (const emoji of picked) {
    const key = emoji.name.toLowerCase();
    if (!byName.has(key)) byName.set(key, emoji);
  }
  if (byName.size === 0) return text;

  const names = [...byName.keys()].sort((a, b) => b.length - a.length).map(escapeRegExp);
  // Sin lookbehind (Hermes): el carácter anterior se captura y se devuelve
  const pattern = new RegExp(`(^|[^\\w<:]):(${names.join('|')}):(?![\\w:])`, 'gi');
  return text.replace(pattern, (_whole, prefix: string, name: string) => {
    return `${prefix}${customEmojiToken(byName.get(name.toLowerCase()) as MessageEmoji)}`;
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

/** Cuántas letras hay que escribir después de `:` para que aparezca el autocompletado (como en Discord). */
export const EMOJI_QUERY_MIN_LENGTH = 2;

/**
 * El `:consulta` que se está escribiendo justo antes del cursor, o null. Tiene que empezar el texto o ir después de
 * un espacio, y todavía no estar cerrado con otro `:`.
 */
export function emojiQueryAt(text: string, cursor: number): { query: string; start: number } | null {
  const match = /(^|\s):([A-Za-z0-9_]{2,32})$/.exec(text.slice(0, cursor));
  if (!match) return null;
  return { query: match[2], start: cursor - match[2].length - 1 };
}

/** Los emojis que sugerir para lo que se escribe: primero los que empiezan igual, después los que lo contienen. */
export function suggestCustomEmojis<T extends { name: string }>(emojis: ReadonlyArray<T>, query: string, limit = 8): T[] {
  const q = query.toLowerCase();
  if (q.length < EMOJI_QUERY_MIN_LENGTH) return [];
  const starts = emojis.filter((e) => e.name.toLowerCase().startsWith(q));
  const contains = emojis.filter((e) => !e.name.toLowerCase().startsWith(q) && e.name.toLowerCase().includes(q));
  return [...starts, ...contains].slice(0, limit);
}

/** ¿El texto tiene algún `:nombre:` que podría ser un emoji? Para no buscar la lista del servidor al pedo. */
export function mayContainEmojiShortcode(text: string): boolean {
  return /(^|[^\w<:]):[A-Za-z0-9_]{2,32}:(?![\w:])/.test(text);
}
