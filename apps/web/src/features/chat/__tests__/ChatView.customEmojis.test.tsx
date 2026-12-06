import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { ChatView } from '../ChatView';
import { forgetEmojiCaches } from '../useChatViewState';
import type { Channel, Message, User } from '../../../types';

const ID = '11111111-1111-4111-8111-111111111111';

// El mock de core se iza al principio del archivo: sus datos también
const { OTHER_ID, premium, byServer } = vi.hoisted(() => {
  const emoji = (id: string, serverId: string, name: string, animated = false) => ({
    id,
    serverId,
    name,
    imageUrl: `https://cdn/${name}.webp`,
    animated,
    createdBy: null,
    createdAt: '2026-11-01T00:00:00Z',
  });
  const other = '22222222-2222-4222-8222-222222222222';
  return {
    OTHER_ID: other,
    // Premium del usuario: lo cambia cada prueba
    premium: { active: false },
    byServer: {
      'srv-1': [
        emoji('11111111-1111-4111-8111-111111111111', 'srv-1', 'pelota'),
        emoji('33333333-3333-4333-8333-333333333333', 'srv-1', 'baile', true),
      ],
      'srv-2': [emoji(other, 'srv-2', 'mate')],
    } as Record<string, ReturnType<typeof emoji>[]>,
  };
});

vi.mock('@discordia/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@discordia/core')>();
  return {
    ...actual,
    // Los emojis del servidor que usan el autocompletado y el envío de :nombre: escritos a mano
    getServerEmojis: async (serverId: string) => ({ limit: 20, emojis: byServer[serverId] ?? [] }),
    useServerEmojisQuery: (serverId: string | null) => ({
      data: serverId ? { limit: 20, emojis: byServer[serverId] ?? [] } : undefined,
    }),
    useServersQuery: () => ({
      data: [
        { id: 'srv-1', name: 'Torton' },
        { id: 'srv-2', name: 'Mateada' },
      ],
    }),
    useMySubscriptionQuery: () => ({ data: premium.active ? { id: 'sub1', status: 'active' } : null }),
    // Lo mismo para el autocompletado y el envío de :nombre: escritos a mano
    getMySubscription: async () => (premium.active ? { id: 'sub1', status: 'active' } : null),
    getServers: async () => [
      { id: 'srv-1', name: 'Torton' },
      { id: 'srv-2', name: 'Mateada' },
    ],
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
  afterEach(() => {
    premium.active = false;
    forgetEmojiCaches();
  });

  it('sin Premium: los animados quedan bloqueados y no aparecen los de otros servidores', () => {
    render(<ChatView channel={channel} messages={[]} users={users} currentUserId="me" onSendMessage={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /emoji/i }));
    const popover = within(screen.getByRole('dialog', { name: 'Emojis' }));

    expect(popover.getByRole('button', { name: ':pelota:' }).matches(':disabled')).toBe(false);
    expect(popover.getByRole('button', { name: ':baile:' }).matches(':disabled')).toBe(true);
    expect(popover.queryByRole('button', { name: ':mate:' })).toBeNull();
    expect(popover.getByText(/Con Premium, también los animados/)).toBeTruthy();
  });

  it('con Premium: elige un emoji de otro servidor y lo envía como token con su id', async () => {
    premium.active = true;
    const onSendMessage = vi.fn();
    render(<ChatView channel={channel} messages={[]} users={users} currentUserId="me" onSendMessage={onSendMessage} />);

    fireEvent.click(screen.getByRole('button', { name: /emoji/i }));
    const popover = within(screen.getByRole('dialog', { name: 'Emojis' }));
    expect(popover.getByText('Mateada')).toBeTruthy();
    expect(popover.getByRole('button', { name: ':baile:' }).matches(':disabled')).toBe(false);
    fireEvent.click(popover.getByRole('button', { name: ':mate:' }));

    const input = screen.getByPlaceholderText('Enviar mensaje a general') as HTMLInputElement;
    expect(input.value).toBe(':mate: ');
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(onSendMessage).toHaveBeenCalledWith(`<:mate:${OTHER_ID}>`, undefined, undefined));
  });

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

  it('elegir un emoji del servidor en el compositor lo muestra como :nombre: y lo envía como token', async () => {
    const onSendMessage = vi.fn();
    render(<ChatView channel={channel} messages={[]} users={users} currentUserId="me" onSendMessage={onSendMessage} />);

    fireEvent.click(screen.getByRole('button', { name: /emoji/i }));
    const popover = screen.getByRole('dialog', { name: 'Emojis' });
    fireEvent.click(within(popover).getByRole('button', { name: ':pelota:' }));

    const input = screen.getByPlaceholderText('Enviar mensaje a general') as HTMLInputElement;
    expect(input.value).toBe(':pelota: ');

    fireEvent.change(input, { target: { value: 'golazo :pelota: ' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(onSendMessage).toHaveBeenCalledWith(`golazo <:pelota:${ID}>`, undefined, undefined));
  });

  it('un :nombre: escrito a mano, sin usar el selector, también se envía como token', async () => {
    const onSendMessage = vi.fn();
    render(<ChatView channel={channel} messages={[]} users={users} currentUserId="me" onSendMessage={onSendMessage} />);

    const input = screen.getByPlaceholderText('Enviar mensaje a general') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'gol :PELOTA: y :inexistente:' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() =>
      expect(onSendMessage).toHaveBeenCalledWith(`gol <:pelota:${ID}> y :inexistente:`, undefined, undefined)
    );
  });

  it('al escribir :pe sugiere el emoji; Enter lo elige y queda como :nombre:', async () => {
    const onSendMessage = vi.fn();
    render(<ChatView channel={channel} messages={[]} users={users} currentUserId="me" onSendMessage={onSendMessage} />);

    const input = screen.getByPlaceholderText('Enviar mensaje a general') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'hola :pe', selectionStart: 8 } });

    const option = await screen.findByRole('option', { name: /:pelota:/ });
    expect(option).toBeTruthy();

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSendMessage).not.toHaveBeenCalled();
    expect(input.value).toBe('hola :pelota: ');
    expect(screen.queryByRole('option', { name: /:pelota:/ })).toBeNull();

    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onSendMessage).toHaveBeenCalledWith(`hola <:pelota:${ID}>`, undefined, undefined));
  });

  it('sin Premium no sugiere los animados ni los de otros servidores, y no los pasa a token', async () => {
    const onSendMessage = vi.fn();
    render(<ChatView channel={channel} messages={[]} users={users} currentUserId="me" onSendMessage={onSendMessage} />);

    const input = screen.getByPlaceholderText('Enviar mensaje a general') as HTMLInputElement;
    fireEvent.change(input, { target: { value: ':pe', selectionStart: 3 } });
    expect(await screen.findByRole('option', { name: /:pelota:/ })).toBeTruthy();
    fireEvent.change(input, { target: { value: ':ba', selectionStart: 3 } });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('option', { name: /:baile:/ })).toBeNull();
    fireEvent.change(input, { target: { value: ':ma', selectionStart: 3 } });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('option', { name: /:mate:/ })).toBeNull();

    fireEvent.change(input, { target: { value: ':mate: :baile:' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onSendMessage).toHaveBeenCalledWith(':mate: :baile:', undefined, undefined));
  });

  it('con Premium sugiere los de otros servidores y envía el token con su id', async () => {
    premium.active = true;
    const onSendMessage = vi.fn();
    render(<ChatView channel={channel} messages={[]} users={users} currentUserId="me" onSendMessage={onSendMessage} />);

    const input = screen.getByPlaceholderText('Enviar mensaje a general') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'che :ma', selectionStart: 7 } });
    expect(await screen.findByRole('option', { name: /:mate:/ })).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.value).toBe('che :mate: ');

    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onSendMessage).toHaveBeenCalledWith(`che <:mate:${OTHER_ID}>`, undefined, undefined));
  });

  it('no sugiere con una sola letra ni en un DM', async () => {
    render(<ChatView channel={channel} messages={[]} users={users} currentUserId="me" onSendMessage={vi.fn()} />);
    const input = screen.getByPlaceholderText('Enviar mensaje a general') as HTMLInputElement;
    fireEvent.change(input, { target: { value: ':p', selectionStart: 2 } });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('option')).toBeNull();
  });

  it('al editar se ve :nombre: y al guardar vuelve a ser token', async () => {
    const onEditMessage = vi.fn();
    const emojis = [{ id: ID, name: 'pelota', imageUrl: 'https://cdn/pelota.webp', animated: false }];
    render(
      <ChatView
        channel={channel}
        messages={[msg('m1', `golazo <:pelota:${ID}>`, { authorId: 'me', emojis })]}
        users={users}
        currentUserId="me"
        onEditMessage={onEditMessage}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '_editar' }));
    const editor = screen.getByLabelText('Editar mensaje') as HTMLInputElement;
    expect(editor.value).toBe('golazo :pelota:');

    fireEvent.change(editor, { target: { value: 'golazo :pelota: !!' } });
    fireEvent.click(screen.getByRole('button', { name: '_guardar' }));

    await waitFor(() => expect(onEditMessage).toHaveBeenCalledWith('m1', `golazo <:pelota:${ID}> !!`));
  });

  it('sugiere emojis Unicode por nombre en español; Enter inserta el carácter', async () => {
    const onSendMessage = vi.fn();
    render(<ChatView channel={channel} messages={[]} users={users} currentUserId="me" onSendMessage={onSendMessage} />);

    const input = screen.getByPlaceholderText('Enviar mensaje a general') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'qué :fueg', selectionStart: 9 } });
    expect(await screen.findByRole('option', { name: /^fuego$/ })).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.value).toBe('qué 🔥 ');
  });

  it('en un DM sugiere los Unicode pero no los del servidor', async () => {
    const dm = { id: 'dm-1', name: 'dm', type: 'text' } as Channel;
    render(<ChatView channel={dm} messages={[]} users={users} currentUserId="me" onSendMessage={vi.fn()} />);

    const input = screen.getByPlaceholderText('Enviar mensaje a dm') as HTMLInputElement;
    fireEvent.change(input, { target: { value: ':pel', selectionStart: 4 } });
    const list = await screen.findByRole('listbox', { name: /Emojis que coinciden/ });
    expect(within(list).queryByRole('option', { name: /:pelota:/ })).toBeNull();
    expect(within(list).getAllByRole('option').length).toBeGreaterThan(0);
  });

  it('en un DM (sin servidor) el selector del compositor no ofrece emojis del servidor', () => {
    const dm = { id: 'dm-1', name: 'dm', type: 'text' } as Channel;
    render(<ChatView channel={dm} messages={[]} users={users} currentUserId="me" onSendMessage={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /emoji/i }));
    const popover = screen.getByRole('dialog', { name: 'Emojis' });
    expect(within(popover).queryByRole('button', { name: ':pelota:' })).toBeNull();
  });
});
