import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureClient } from '../../api/client';
import { PROBLEM_TYPES } from '../../api/errors';
import { useSession } from '../../auth/session';
import { useServerEmojisAdmin, type EmojiCandidate } from '../serverEmojis';

const url = 'http://localhost:8000/api/v1/servers/s1/emojis';

const json = (body: unknown, status = 200, type?: string) =>
  new Response(JSON.stringify(type ? { ...(body as object), type } : body), {
    status,
    headers: { 'content-type': type ? 'application/problem+json' : 'application/json' },
  });

const backendEmoji = (id: string, name: string) => ({
  id,
  server_id: 's1',
  name,
  image_url: `https://cdn.example/${id}.webp`,
  animated: false,
  created_by: 'owner',
  created_at: '2026-01-01T00:00:00Z',
});

const png = (name = 'Mi Pelota.png', overrides: Partial<EmojiCandidate> = {}): EmojiCandidate => ({
  file: new File([new Uint8Array([1])], name, { type: 'image/png' }),
  fileName: name,
  type: 'image/png',
  size: 1,
  ...overrides,
});

let fetchMock: ReturnType<typeof vi.fn>;
let stored: ReturnType<typeof backendEmoji>[];
let limit: number;
let postResponse: (() => Response) | null;

function renderAdmin() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => useServerEmojisAdmin('s1'), { wrapper });
}

describe('useServerEmojisAdmin', () => {
  beforeEach(() => {
    stored = [backendEmoji('e1', 'pelota')];
    limit = 2;
    postResponse = null;
    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        if (postResponse) return postResponse();
        const created = backendEmoji('e2', String((init.body as FormData).get('name')));
        stored = [created, ...stored];
        return json(created, 201);
      }
      if (init?.method === 'DELETE') {
        const id = String(input).slice(url.length + 1);
        stored = stored.filter((e) => e.id !== id);
        return new Response(null, { status: 204 });
      }
      return json({ emojis: stored, limit });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    configureClient({ baseUrl: 'http://localhost:8000', getToken: async () => 'tok', onAuthFailure: vi.fn(), timeoutMs: 1000 });
    useSession.setState({ status: 'authenticated' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useSession.setState({ status: 'bootstrapping' });
  });

  it('carga los emojis y el cupo', async () => {
    const { result } = renderAdmin();
    await waitFor(() => expect(result.current.emojisQuery.isSuccess).toBe(true));
    expect(result.current.emojis.map((e) => e.name)).toEqual(['pelota']);
    expect(result.current.limit).toBe(2);
    expect(result.current.isFull).toBe(false);
  });

  it('elegir una imagen sugiere el nombre sin pisar el que ya se escribió', async () => {
    const { result } = renderAdmin();
    await waitFor(() => expect(result.current.emojisQuery.isSuccess).toBe(true));

    act(() => void result.current.chooseImage(png('Mi Pelota.png')));
    expect(result.current.name).toBe('Mi_Pelota');
    expect(result.current.canUpload).toBe(true);

    act(() => result.current.setName('otro'));
    act(() => void result.current.chooseImage(png('baile.png')));
    expect(result.current.name).toBe('otro');
  });

  it('con suggestName en false deja el nombre vacío para que lo escriba la persona', async () => {
    const { result } = renderAdmin();
    await waitFor(() => expect(result.current.emojisQuery.isSuccess).toBe(true));

    act(() => void result.current.chooseImage(png('22.png'), { suggestName: false }));

    expect(result.current.candidate).not.toBeNull();
    expect(result.current.name).toBe('');
    expect(result.current.canUpload).toBe(false);
  });

  it('rechaza una imagen que no sirve antes de mandarla', async () => {
    const { result } = renderAdmin();
    await waitFor(() => expect(result.current.emojisQuery.isSuccess).toBe(true));

    let ok = true;
    act(() => {
      ok = result.current.chooseImage(png('foto.jpg', { type: 'image/jpeg' }));
    });

    expect(ok).toBe(false);
    expect(result.current.error).toBe('Formato no permitido: usá PNG, WebP o GIF.');
    expect(result.current.candidate).toBeNull();
    expect(result.current.canUpload).toBe(false);
  });

  it('con los primeros bytes, rechaza un archivo que se llama .png pero no es una imagen', async () => {
    const { result } = renderAdmin();
    await waitFor(() => expect(result.current.emojisQuery.isSuccess).toBe(true));

    let ok = true;
    act(() => {
      // Un ejecutable de Windows ("MZ") renombrado
      ok = result.current.chooseImage(png('falso.png', { head: new Uint8Array([0x4d, 0x5a, 0x90, 0x00]) }));
    });
    expect(ok).toBe(false);
    expect(result.current.error).toBe('El archivo no es una imagen PNG, WebP o GIF.');

    act(() => {
      ok = result.current.chooseImage(png('real.png', { head: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) }));
    });
    expect(ok).toBe(true);
    expect(result.current.error).toBeNull();
  });

  it('no deja subir con un nombre inválido', async () => {
    const { result } = renderAdmin();
    await waitFor(() => expect(result.current.emojisQuery.isSuccess).toBe(true));

    act(() => void result.current.chooseImage(png()));
    act(() => result.current.setName('con espacio'));

    expect(result.current.nameError).toContain('entre 2 y 32');
    expect(result.current.canUpload).toBe(false);
  });

  it('sube el emoji, limpia el formulario y recarga la lista', async () => {
    const { result } = renderAdmin();
    await waitFor(() => expect(result.current.emojisQuery.isSuccess).toBe(true));
    act(() => void result.current.chooseImage(png()));
    act(() => result.current.setName(':Baile:'));

    let ok = false;
    await act(async () => {
      ok = await result.current.handleUpload();
    });

    expect(ok).toBe(true);
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect((post[1].body as FormData).get('name')).toBe('Baile');
    expect(result.current.candidate).toBeNull();
    expect(result.current.name).toBe('');
    await waitFor(() => expect(result.current.emojis.map((e) => e.name)).toEqual(['Baile', 'pelota']));
    expect(result.current.isFull).toBe(true);
    expect(result.current.canUpload).toBe(false);
  });

  it('distingue nombre repetido de cupo lleno y conserva el formulario', async () => {
    const { result } = renderAdmin();
    await waitFor(() => expect(result.current.emojisQuery.isSuccess).toBe(true));
    act(() => void result.current.chooseImage(png()));

    postResponse = () => json({ title: 'Conflict', status: 409 }, 409);
    await act(async () => void (await result.current.handleUpload()));
    expect(result.current.error).toBe('Ya hay un emoji con ese nombre en este servidor.');
    expect(result.current.candidate).not.toBeNull();

    postResponse = () => json({ title: 'Conflict', status: 409 }, 409, PROBLEM_TYPES.EMOJI_SLOTS_FULL);
    await act(async () => void (await result.current.handleUpload()));
    expect(result.current.error).toContain('No quedan lugares');
  });

  it('elimina un emoji y recarga la lista', async () => {
    const { result } = renderAdmin();
    await waitFor(() => expect(result.current.emojisQuery.isSuccess).toBe(true));

    await act(async () => void (await result.current.handleDelete(result.current.emojis[0])));

    await waitFor(() => expect(result.current.emojis).toEqual([]));
    expect(result.current.error).toBeNull();
  });

  it('un 403 al listar significa que no es miembro', async () => {
    fetchMock.mockImplementation(async () => json({ title: 'Forbidden', status: 403 }, 403));
    const { result } = renderAdmin();
    await waitFor(() => expect(result.current.isForbidden).toBe(true));
  });
});
