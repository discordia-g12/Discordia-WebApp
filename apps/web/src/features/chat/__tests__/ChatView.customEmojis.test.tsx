import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { ChatView } from '../ChatView';
import type { Channel, Message, User } from '../../../types';

const ID = '11111111-1111-4111-8111-111111111111';

vi.mock('@discordia/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@discordia/core')>();
  return {
    ...actual,
    useServerEmojisQuery: (serverId: string | null) => ({
      data: serverId
        ? {
            limit: 20,
            emojis: [
              {
                id: '11111111-1111-4111-8111-111111111111',
                serverId,
                name: 'pelota',
                imageUrl: 'https://cdn/pelota.webp',
                animated: false,
                createdBy: null,
                createdAt: '2026-11-01T00:00:00Z',
              },
            ],
          }
        : undefined,
    }),
  };
});

const users: Record<string, User> = {
  me: { id: 'me', username: 'mar', displayName: 'Mar', status: 'online' } as User,
  u2: { id: 'u2', username: 'lbars', displayName: 'lbars', status: 'online' } as User,
};
const channel = { id: 'c1', serverId: 'srv-1', name: 'general', type: 'text' } as Channel;
const msg = (id: string, content: string, extra: Partial<Message> = {}) =>
  ({ id, authorId: 'u2', content, timestamp: '2025-10-20T13:25:00', channelId: 'c1', ...extra }) as Message;

describe('ChatView con emojis personalizados', () => {
  it('dibuja el emoji del mensaje como imagen con la copia que trae', () => {
    const emojis = [{ id: ID, name: 'pelota', imageUrl: 'https://cdn/pelota.webp', animated: false }];
    render(
      <ChatView
        channel={channel}
        messages={[msg('m1', `golazo <:pelota:${ID}>`, { emojis })]}
        users={users}
        currentUserId="me"
      />
    );

    const image = screen.getByAltText(':pelota:');
    expect(image.getAttribute('src')).toBe('https://cdn/pelota.webp');
    expect(screen.getByText(/golazo/)).toBeTruthy();
    expect(screen.queryByText(/<:pelota:/)).toBeNull();
  });

  it('si no hay copia del emoji, muestra :nombre: en vez del token', () => {
    const unknown = '99999999-9999-4999-8999-999999999999';
    render(
      <ChatView channel={channel} messages={[msg('m1', `hola <:fantasma:${unknown}>`)]} users={users} currentUserId="me" />
    );

    expect(screen.getByText(/hola :fantasma:/)).toBeTruthy();
    expect(screen.queryByAltText(':fantasma:')).toBeNull();
  });

  it('elegir un emoji del servidor en el compositor lo muestra como :nombre: y lo envía como token', () => {
    const onSendMessage = vi.fn();
    render(<ChatView channel={channel} messages={[]} users={users} currentUserId="me" onSendMessage={onSendMessage} />);

    fireEvent.click(screen.getByRole('button', { name: /emoji/i }));
    const popover = screen.getByRole('dialog', { name: 'Emojis' });
    fireEvent.click(within(popover).getByRole('button', { name: ':pelota:' }));

    const input = screen.getByPlaceholderText('Enviar mensaje a general') as HTMLInputElement;
    expect(input.value).toBe(':pelota: ');

    fireEvent.change(input, { target: { value: 'golazo :pelota: ' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onSendMessage).toHaveBeenCalledWith(`golazo <:pelota:${ID}>`, undefined, undefined);
  });

  it('en un DM (sin servidor) el selector del compositor no ofrece emojis del servidor', () => {
    const dm = { id: 'dm-1', name: 'dm', type: 'text' } as Channel;
    render(<ChatView channel={dm} messages={[]} users={users} currentUserId="me" onSendMessage={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /emoji/i }));
    const popover = screen.getByRole('dialog', { name: 'Emojis' });
    expect(within(popover).queryByRole('button', { name: ':pelota:' })).toBeNull();
  });
});
