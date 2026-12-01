import { describe, expect, it } from 'vitest';
import type { Reaction } from '../../types';
import { reactionCustomEmoji, toggleReactionLocally, type CustomReactionEmoji } from '../reactions';

const pelota: CustomReactionEmoji = { id: 'e1', name: 'pelota', imageUrl: 'https://cdn/pelota.webp', animated: false };

describe('toggleReactionLocally', () => {
  it('agrega una reacción Unicode nueva', () => {
    expect(toggleReactionLocally(undefined, 'u1', '👍')).toEqual([
      { emoji: '👍', count: 1, reacted: true, hasReacted: true, users: ['u1'] },
    ]);
  });

  it('agrega una reacción con emoji personalizado con su imagen', () => {
    const [reaction] = toggleReactionLocally([], 'u1', ':pelota:', pelota);
    expect(reaction).toMatchObject({ emoji: ':pelota:', emojiId: 'e1', imageUrl: pelota.imageUrl, animated: false, count: 1 });
  });

  it('suma al conteo y retira la propia reacción, y la borra al quedar en cero', () => {
    const fromServer: Reaction[] = [{ emoji: '🔥', count: 1, users: ['u2'] }];
    const both = toggleReactionLocally(fromServer, 'u1', '🔥');
    expect(both[0]).toMatchObject({ count: 2, users: ['u2', 'u1'], hasReacted: true });
    expect(toggleReactionLocally(both, 'u1', '🔥')[0]).toMatchObject({ count: 1, users: ['u2'], hasReacted: false });
    expect(toggleReactionLocally(toggleReactionLocally([], 'u1', '🔥'), 'u1', '🔥')).toEqual([]);
  });

  it('agrupa los personalizados por id, sin mezclarlos con un Unicode del mismo texto', () => {
    const unicodeLike: Reaction[] = [{ emoji: ':pelota:', count: 1, users: ['u9'] }];
    const next = toggleReactionLocally(unicodeLike, 'u1', ':pelota:', pelota);
    expect(next).toHaveLength(2);
    const fromServer: Reaction[] = [{ ...next[1], hasReacted: false, reacted: false, users: ['u2'] }];
    const again = toggleReactionLocally(fromServer, 'u1', ':pelota:', pelota);
    expect(again).toHaveLength(1);
    expect(again[0]).toMatchObject({ emojiId: 'e1', count: 2 });
  });
});

describe('reactionCustomEmoji', () => {
  it('devuelve el emoji personalizado de la reacción, o undefined si es Unicode', () => {
    const custom: Reaction = { emoji: ':pelota:', count: 1, users: [], emojiId: 'e1', imageUrl: 'https://cdn/p.webp', animated: true };
    expect(reactionCustomEmoji(custom)).toEqual({ id: 'e1', name: 'pelota', imageUrl: 'https://cdn/p.webp', animated: true });
    expect(reactionCustomEmoji({ emoji: '👍', count: 1, users: [] })).toBeUndefined();
  });
});
