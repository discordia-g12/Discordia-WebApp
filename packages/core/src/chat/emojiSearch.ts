import { useEffect, useMemo, useState } from 'react';
import { EMOJI_QUERY_MIN_LENGTH, suggestCustomEmojis } from './customEmojis';
import type { CustomReactionEmoji } from './reactions';

/**
 * Búsqueda de emojis para el autocompletado de `:consulta`: los personalizados por nombre y los Unicode por su
 * nombre y palabras clave en español (emojibase-data, CLDR). El catálogo Unicode pesa ~570 KB: se carga la primera
 * vez que se escribe un `:consulta`, no con la app.
 */

export interface UnicodeEmoji {
  unicode: string;
  /** Nombre en español ("cara llorando de risa"). */
  label: string;
  /** Nombre y palabras clave sin tildes y en minúscula, para comparar. */
  terms: string[];
}

export type EmojiSuggestion =
  | { kind: 'custom'; key: string; emoji: CustomReactionEmoji }
  | { kind: 'unicode'; key: string; emoji: UnicodeEmoji };

/** Lo mínimo que se usa de cada emoji de emojibase-data (compact.json). */
interface CompactEmoji {
  unicode: string;
  label: string;
  group?: number;
  tags?: string[];
}

// Grupo 2 de emojibase: tonos de piel y otros componentes sueltos, que no se usan solos
const COMPONENT_GROUP = 2;

/** Sin tildes y en minúscula: "corazon" encuentra "corazón". Los `_` de la consulta valen como espacios. */
export function normalizeEmojiTerm(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/_/g, ' ');
}

export function toUnicodeEmojis(data: ReadonlyArray<CompactEmoji>): UnicodeEmoji[] {
  return data
    .filter((e) => e.group !== undefined && e.group !== COMPONENT_GROUP)
    .map((e) => ({
      unicode: e.unicode,
      label: e.label,
      terms: [e.label, ...(e.tags ?? [])].map(normalizeEmojiTerm),
    }));
}

let unicodeEmojis: Promise<UnicodeEmoji[]> | null = null;

/** El catálogo Unicode, cargado una sola vez (si falla, se reintenta en el próximo pedido). */
export function loadUnicodeEmojis(): Promise<UnicodeEmoji[]> {
  unicodeEmojis ??= import('emojibase-data/es/compact.json')
    .then((module) => toUnicodeEmojis(module.default as CompactEmoji[]))
    .catch((error: unknown) => {
      unicodeEmojis = null;
      throw error;
    });
  return unicodeEmojis;
}

/** 0: el nombre empieza igual; 1: alguna palabra del nombre o una palabra clave empieza igual; 2: lo contiene. */
function unicodeRank(emoji: UnicodeEmoji, q: string): number {
  if (emoji.terms[0].startsWith(q)) return 0;
  if (emoji.terms.some((term) => term.split(' ').some((word) => word.startsWith(q)))) return 1;
  if (emoji.terms.some((term) => term.includes(q))) return 2;
  return -1;
}

/**
 * Qué sugerir para `:consulta`: primero los personalizados (son del servidor, los busca quien los conoce), después
 * los Unicode ordenados por qué tan bien coinciden y, a igual coincidencia, en el orden del catálogo.
 */
export function suggestEmojis(
  custom: ReadonlyArray<CustomReactionEmoji>,
  unicode: ReadonlyArray<UnicodeEmoji>,
  query: string,
  limit = 8
): EmojiSuggestion[] {
  const q = normalizeEmojiTerm(query);
  if (q.length < EMOJI_QUERY_MIN_LENGTH) return [];
  const customs: EmojiSuggestion[] = suggestCustomEmojis(custom, query, limit).map((emoji) => ({
    kind: 'custom',
    key: `custom-${emoji.id}`,
    emoji,
  }));
  const ranked = unicode
    .map((emoji, index) => ({ emoji, index, rank: unicodeRank(emoji, q) }))
    .filter((item) => item.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, limit)
    .map(({ emoji }): EmojiSuggestion => ({ kind: 'unicode', key: `unicode-${emoji.unicode}`, emoji }));
  return [...customs, ...ranked].slice(0, limit);
}

/**
 * Las sugerencias para `query` (null: no se está escribiendo un `:consulta`). Trae el catálogo Unicode la primera
 * vez; mientras llega, o si no llega, sugiere solo los personalizados.
 */
export function useEmojiSuggestions(custom: ReadonlyArray<CustomReactionEmoji>, query: string | null): EmojiSuggestion[] {
  const [unicode, setUnicode] = useState<UnicodeEmoji[]>([]);
  const active = query !== null;
  useEffect(() => {
    if (!active || unicode.length > 0) return;
    let cancelled = false;
    loadUnicodeEmojis()
      .then((list) => {
        if (!cancelled) setUnicode(list);
      })
      .catch(() => {
        // Sin catálogo quedan los personalizados
      });
    return () => {
      cancelled = true;
    };
  }, [active, unicode.length]);
  return useMemo(() => (query === null ? [] : suggestEmojis(custom, unicode, query)), [custom, unicode, query]);
}
