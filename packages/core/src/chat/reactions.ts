import type { Reaction } from '../types';

/**
 * Emoji personalizado de un servidor elegido para reaccionar: lo que hace falta para mostrar la reacción al
 * instante (antes de que responda el servidor) y para mandar `emojiId`.
 */
export interface CustomReactionEmoji {
  id: string;
  name: string;
  imageUrl: string;
  animated: boolean;
}

/** El emoji personalizado de una reacción (con su imagen), o undefined si es un emoji Unicode. */
export function reactionCustomEmoji(reaction: Reaction): CustomReactionEmoji | undefined {
  if (!reaction.emojiId || !reaction.imageUrl) return undefined;
  return {
    id: reaction.emojiId,
    name: reaction.emoji.replace(/^:|:$/g, ''),
    imageUrl: reaction.imageUrl,
    animated: reaction.animated === true,
  };
}

/** Un emoji personalizado se identifica por su id; uno Unicode, por su texto. */
export function isSameReaction(reaction: Reaction, emoji: string, custom?: CustomReactionEmoji): boolean {
  return custom ? reaction.emojiId === custom.id : !reaction.emojiId && reaction.emoji === emoji;
}

/** El usuario ya reaccionó con esto. */
export function hasUserReacted(reaction: Reaction, userId: string): boolean {
  return reaction.hasReacted ?? reaction.reacted ?? (reaction.users ?? []).includes(userId);
}

/**
 * Aplica en local el alternar una reacción (optimista): la agrega, suma al conteo o retira la propia. Se parece
 * a lo que hace Chat, que después devuelve el estado real.
 */
export function toggleReactionLocally(
  reactions: Reaction[] | undefined,
  userId: string,
  emoji: string,
  custom?: CustomReactionEmoji
): Reaction[] {
  const list = reactions ?? [];
  const existing = list.find((r) => isSameReaction(r, emoji, custom));

  if (!existing) {
    const created: Reaction = custom
      ? {
          emoji: `:${custom.name}:`,
          emojiId: custom.id,
          imageUrl: custom.imageUrl,
          animated: custom.animated,
          count: 1,
          reacted: true,
          hasReacted: true,
          users: [userId],
        }
      : { emoji, count: 1, reacted: true, hasReacted: true, users: [userId] };
    return [...list, created];
  }

  if (hasUserReacted(existing, userId)) {
    return list
      .map((r) =>
        r === existing
          ? {
              ...r,
              count: r.count - 1,
              reacted: false,
              hasReacted: false,
              users: (r.users ?? []).filter((u) => u !== userId),
            }
          : r
      )
      .filter((r) => r.count > 0);
  }

  return list.map((r) =>
    r === existing
      ? { ...r, count: r.count + 1, reacted: true, hasReacted: true, users: [...(r.users ?? []), userId] }
      : r
  );
}
