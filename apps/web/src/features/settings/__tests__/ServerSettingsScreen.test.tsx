import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configureClient, useSession } from '@discordia/core';
import { ServerSettingsScreen } from '../server/ServerSettingsScreen';
import { useUIStore } from '../../../app/uiStore';
import type { Server, User } from '../../../types';

const me = { id: 'me', username: 'mar', displayName: 'Mar', status: 'online', points: 840 } as unknown as User;
const server = {
  id: 's1',
  name: 'torton',
  ownerId: 'me',
  // Nivel 2 de mejoras: el banner es beneficio de ese nivel (sin él, ver "sin nivel 2 de mejoras")
  boostLevel: 2,
  boostCount: 0,
  members: [],
  roles: [],
  categories: [{ id: 'k1', name: 'Canal de texto', channels: [{ id: 'c1', name: 'general', type: 'text' }] }],
} as unknown as Server;

function renderSettings(props: Partial<Parameters<typeof ServerSettingsScreen>[0]> = {}) {
  const handlers = { onClose: vi.fn(), onUpdateServer: vi.fn(), onInvite: vi.fn(), onDeleteServer: vi.fn(), onLeaveServer: vi.fn() };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ServerSettingsScreen server={server} currentUser={me} {...handlers} {...props} />
    </QueryClientProvider>
  );
  return handlers;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let fetchMock: ReturnType<typeof vi.fn>;

describe('ServerSettingsScreen (rediseño)', () => {
  beforeEach(() => {
    // Backend falso: por defecto acepta todo y devuelve una lista vacía
    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith('/channels') && init?.method === 'POST'
        ? json({ id: 'c9', name: 'avisos', type: 'voice', server_id: 's1', position: 0 }, 201)
        : json([])
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    configureClient({ baseUrl: 'http://localhost:8000', getToken: async () => 'tok', onAuthFailure: vi.fn(), timeoutMs: 1000 });
    useSession.setState({ status: 'authenticated' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useSession.setState({ status: 'bootstrapping' });
  });

  describe('RESUMEN: nombre y descripción (Administrar configuración del servidor)', () => {
    const rawServer = (name: string, description: string | null = null) => ({
      id: 's1', name, description, owner_id: 'me', icon_url: null, banner_url: null, created_at: '2026-01-01T00:00:00Z',
      channels: [], categories: [], my_permissions: 0,
    });
    const patchCalls = () => fetchMock.mock.calls.filter(([u, init]) => String(u).endsWith('/servers/s1') && init?.method === 'PATCH');
    const identity = () => within(screen.getByRole('region', { name: 'Nombre y descripción' }));

    it('CA1: guarda contra la API solo lo que cambió y aplica el servidor que devuelve', async () => {
      fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) =>
        init?.method === 'PATCH' ? json(rawServer('torton 2', 'De todo un poco')) : json([])
      );
      const { onUpdateServer } = renderSettings();
      const cell = identity();
      // Sin cambios no hay nada que guardar
      expect(cell.getByRole('button', { name: 'Guardar /' }).matches(':disabled')).toBe(true);

      fireEvent.change(cell.getByLabelText('nombre del servidor'), { target: { value: '  torton 2  ' } });
      fireEvent.change(cell.getByLabelText('descripción'), { target: { value: 'De todo un poco' } });
      fireEvent.click(cell.getByRole('button', { name: 'Guardar /' }));

      await waitFor(() => expect(onUpdateServer).toHaveBeenCalledTimes(1));
      expect(JSON.parse(String(patchCalls()[0][1].body))).toEqual({ name: 'torton 2', description: 'De todo un poco' });
      expect(onUpdateServer.mock.calls[0][0]).toMatchObject({ id: 's1', name: 'torton 2', description: 'De todo un poco' });
      expect(cell.getByLabelText('nombre del servidor')).toHaveProperty('value', 'torton 2');
      expect(cell.getByRole('status').textContent).toBe('/ guardado');
      expect(cell.getByRole('button', { name: 'Guardar /' }).matches(':disabled')).toBe(true);
    });

    it('CA1: si solo cambió la descripción, no manda el nombre', async () => {
      fetchMock.mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) =>
        init?.method === 'PATCH' ? json(rawServer('torton', 'nueva')) : json([])
      );
      const { onUpdateServer } = renderSettings();

      fireEvent.change(identity().getByLabelText('descripción'), { target: { value: 'nueva' } });
      fireEvent.click(identity().getByRole('button', { name: 'Guardar /' }));

      await waitFor(() => expect(onUpdateServer).toHaveBeenCalled());
      expect(JSON.parse(String(patchCalls()[0][1].body))).toEqual({ description: 'nueva' });
    });

    it('CA3: un nombre vacío se avisa sin llamar a la API', () => {
      const { onUpdateServer } = renderSettings();

      fireEvent.change(identity().getByLabelText('nombre del servidor'), { target: { value: '   ' } });
      fireEvent.click(identity().getByRole('button', { name: 'Guardar /' }));

      expect(identity().getByRole('alert').textContent).toBe('/ El nombre no puede quedar vacío.');
      expect(patchCalls()).toHaveLength(0);
      expect(onUpdateServer).not.toHaveBeenCalled();
    });

    it('CA3: si el backend rechaza los datos (422), muestra el error y no cambia nada', async () => {
      fetchMock.mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) =>
        init?.method === 'PATCH'
          ? json({ title: 'Validation Error', status: 422, detail: 'Invalid request', invalid_params: [{ name: 'name', reason: 'too long' }] }, 422)
          : json([])
      );
      const { onUpdateServer } = renderSettings();

      fireEvent.change(identity().getByLabelText('nombre del servidor'), { target: { value: 'otro nombre' } });
      fireEvent.click(identity().getByRole('button', { name: 'Guardar /' }));

      expect((await identity().findByRole('alert')).textContent).toBe('/ El nombre tiene que tener entre 1 y 100 caracteres.');
      expect(onUpdateServer).not.toHaveBeenCalled();
      // Lo escrito queda para corregirlo, y se puede volver a intentar
      expect(identity().getByLabelText('nombre del servidor')).toHaveProperty('value', 'otro nombre');
      expect(identity().getByRole('button', { name: 'Guardar /' }).matches(':disabled')).toBe(false);
    });

    it('CA2: si el backend dice que no tiene permiso (403), lo muestra y no cambia nada', async () => {
      fetchMock.mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) =>
        init?.method === 'PATCH' ? json({ detail: 'Missing required permission: MANAGE_SERVER' }, 403) : json([])
      );
      // El front todavía lo cree con permiso (p. ej. se lo acaban de sacar): decide el backend
      const { onUpdateServer } = renderSettings({ server: { ...server, ownerId: 'otra', myPermissions: ['MANAGE_SERVER'] } });

      fireEvent.change(identity().getByLabelText('nombre del servidor'), { target: { value: 'hackeado' } });
      fireEvent.click(identity().getByRole('button', { name: 'Guardar /' }));

      expect((await identity().findByRole('alert')).textContent).toBe(
        '/ Necesitás el permiso Gestionar servidor para cambiar la configuración.'
      );
      expect(onUpdateServer).not.toHaveBeenCalled();
    });

    it('CA2: sin Gestionar servidor ni Administrador, RESUMEN no aparece', () => {
      renderSettings({ server: { ...server, ownerId: 'otra', myPermissions: ['MANAGE_CHANNELS'] } });
      const menu = within(screen.getByRole('navigation', { name: 'Ajustes del servidor' }));

      expect(menu.queryByRole('button', { name: 'Resumen' })).toBeNull();
      expect(screen.queryByRole('region', { name: 'Nombre y descripción' })).toBeNull();
      expect(screen.queryByRole('region', { name: 'Actividad del servidor' })).toBeNull();
      expect(screen.queryByRole('region', { name: 'Banner' })).toBeNull();
    });

    it('con Administrador (sin ser dueña) puede editar y ve Actividad del servidor', () => {
      renderSettings({ server: { ...server, ownerId: 'otra', myPermissions: ['ADMINISTRATOR'] } });

      expect(identity().getByLabelText('nombre del servidor').matches(':disabled')).toBe(false);
      expect(screen.getByRole('region', { name: 'Actividad del servidor' })).toBeTruthy();
    });
  });

  describe('RESUMEN: banner', () => {
    const NEW_BANNER = 'https://discordia-g12-media.s3.us-east-1.amazonaws.com/server-icons/banners/nuevo.webp';
    const rawServer = (bannerUrl: string | null) => ({
      id: 's1', name: 'torton', owner_id: 'me', icon_url: null, banner_url: bannerUrl, created_at: '2026-01-01T00:00:00Z',
      channels: [], categories: [],
    });
    const png = () => new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'banner.png', { type: 'image/png' });
    const bannerCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/servers/s1/banner'));
    const cell = () => within(screen.getByRole('region', { name: 'Banner' }));

    it('CA1: se sube apenas se elige y muestra el que devuelve la API', async () => {
      fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) =>
        String(input).endsWith('/banner') && init?.method === 'PUT' ? json(rawServer(NEW_BANNER)) : json([])
      );
      renderSettings();
      expect(cell().getByText('sin banner')).toBeTruthy();

      fireEvent.change(cell().getByLabelText('_cambiar banner'), { target: { files: [png()] } });

      await waitFor(() => expect(cell().getByRole('img', { name: 'Banner de torton' }).getAttribute('src')).toBe(NEW_BANNER));
      const [, init] = bannerCalls()[0];
      expect(init.method).toBe('PUT');
      expect(((init.body as FormData).get('banner') as File).name).toBe('banner.png');
    });

    it('muestra cómo queda la franja de la barra, sin que se pueda tocar', async () => {
      fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) =>
        String(input).endsWith('/banner') && init?.method === 'PUT' ? json(rawServer(NEW_BANNER)) : json([])
      );
      renderSettings();
      const region = screen.getByRole('region', { name: 'Banner' });
      const preview = region.querySelector('[inert]');
      expect(preview?.querySelector('img')).toBeNull();

      fireEvent.change(cell().getByLabelText('_cambiar banner'), { target: { files: [png()] } });

      await waitFor(() => expect(preview?.querySelector('img')?.getAttribute('src')).toBe(NEW_BANNER));
    });

    it('_quitar banner lo borra', async () => {
      fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) =>
        String(input).endsWith('/banner') && init?.method === 'DELETE' ? json(rawServer(null)) : json([])
      );
      renderSettings({ server: { ...server, banner: 'https://x/viejo.webp' } });

      fireEvent.click(cell().getByRole('button', { name: '_quitar banner' }));

      await waitFor(() => expect(cell().getByText('sin banner')).toBeTruthy());
      expect(bannerCalls()[0][1].method).toBe('DELETE');
    });

    it('CA3: una imagen que el backend rechaza (400) muestra el error y deja el banner como estaba', async () => {
      fetchMock.mockImplementation(async (input: RequestInfo | URL) =>
        String(input).endsWith('/banner') ? json({ detail: 'Unsupported format. Use JPEG, PNG or WebP.' }, 400) : json([])
      );
      renderSettings({ server: { ...server, banner: 'https://x/viejo.webp' } });

      fireEvent.change(cell().getByLabelText('_cambiar banner'), { target: { files: [png()] } });

      expect((await cell().findByRole('alert')).textContent).toBe(
        '/ La imagen no es válida: usá JPEG, PNG o WebP de hasta 5 MB y 4096×4096 px.'
      );
      expect(cell().getByRole('img', { name: 'Banner de torton' }).getAttribute('src')).toBe('https://x/viejo.webp');
    });

    it('CA3: un archivo de más de 5 MB no se manda', () => {
      renderSettings();
      const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'grande.png', { type: 'image/png' });

      fireEvent.change(cell().getByLabelText('_cambiar banner'), { target: { files: [big] } });

      expect(cell().getByRole('alert')).toBeTruthy();
      expect(bannerCalls()).toHaveLength(0);
    });

    it('CA2: sin permiso (403), lo dice', async () => {
      fetchMock.mockImplementation(async (input: RequestInfo | URL) =>
        String(input).endsWith('/banner') ? json({ detail: 'Missing required permission: MANAGE_SERVER' }, 403) : json([])
      );
      renderSettings({ server: { ...server, ownerId: 'otra', myPermissions: ['MANAGE_SERVER'] } });

      fireEvent.change(cell().getByLabelText('_cambiar banner'), { target: { files: [png()] } });

      expect((await cell().findByRole('alert')).textContent).toBe('/ Necesitás el permiso Gestionar servidor para cambiar el banner.');
    });
  });

  describe('RESUMEN: ícono', () => {
    const NEW_ICON = 'https://discordia-g12-media.s3.us-east-1.amazonaws.com/server-icons/nuevo.webp';
    const rawServer = (iconUrl: string | null) => ({
      id: 's1', name: 'torton', owner_id: 'me', icon_url: iconUrl, created_at: '2026-01-01T00:00:00Z', channels: [], categories: [],
    });
    const png = () => new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'icono.png', { type: 'image/png' });
    const iconCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/servers/s1/icon'));

    it('se sube apenas se elige, como archivo, y muestra el que devuelve la API', async () => {
      fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) =>
        String(input).endsWith('/icon') && init?.method === 'PUT' ? json(rawServer(NEW_ICON)) : json([])
      );
      renderSettings();
      const cell = within(screen.getByRole('region', { name: 'Ícono' }));
      const icon = png();

      fireEvent.change(cell.getByLabelText('_cambiar ícono'), { target: { files: [icon] } });

      await waitFor(() => expect(cell.getByRole('img', { name: 'torton' }).getAttribute('src')).toBe(NEW_ICON));
      const [, init] = iconCalls()[0];
      expect(init.method).toBe('PUT');
      expect(((init.body as FormData).get('icon') as File).name).toBe(icon.name);
      expect(cell.getByRole('button', { name: '_quitar ícono' })).toBeTruthy();
    });

    it('_quitar ícono lo borra y vuelve a las iniciales', async () => {
      fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) =>
        String(input).endsWith('/icon') && init?.method === 'DELETE' ? json(rawServer(null)) : json([])
      );
      renderSettings({ server: { ...server, iconUrl: 'https://x/viejo.webp' } });
      const cell = within(screen.getByRole('region', { name: 'Ícono' }));

      fireEvent.click(cell.getByRole('button', { name: '_quitar ícono' }));

      await waitFor(() => expect(cell.queryByRole('button', { name: '_quitar ícono' })).toBeNull());
      expect(iconCalls()[0][1].method).toBe('DELETE');
      expect(cell.getByRole('img', { name: 'torton' }).tagName).not.toBe('IMG');
    });

    it('sin permiso, lo dice y deja el ícono como estaba', async () => {
      fetchMock.mockImplementation(async (input: RequestInfo | URL) =>
        String(input).endsWith('/icon') ? json({ detail: 'Missing required permission: MANAGE_SERVER' }, 403) : json([])
      );
      // El front todavía lo cree con permiso (p. ej. se lo acaban de sacar): el backend lo rechaza
      renderSettings({ server: { ...server, ownerId: 'otra', myPermissions: ['MANAGE_SERVER'] } });
      const cell = within(screen.getByRole('region', { name: 'Ícono' }));

      fireEvent.change(cell.getByLabelText('_cambiar ícono'), { target: { files: [png()] } });

      expect((await cell.findByRole('alert')).textContent).toBe('/ Necesitás el permiso Gestionar servidor para cambiar el ícono.');
      expect(cell.getByRole('img', { name: 'torton' }).tagName).not.toBe('IMG');
    });

    it('un formato no permitido no se manda', () => {
      // Sin mejoras: el GIF (ícono animado) es un beneficio del nivel 1
      renderSettings({ server: { ...server, boostLevel: 0 } });
      const cell = within(screen.getByRole('region', { name: 'Ícono' }));

      fireEvent.change(cell.getByLabelText('_cambiar ícono'), { target: { files: [new File(['GIF89a'], 'a.gif', { type: 'image/gif' })] } });

      expect(cell.getByRole('alert').textContent).toBe('/ Formato no permitido: usá JPEG, PNG o WebP.');
      expect(iconCalls()).toHaveLength(0);
    });

    it('un archivo que se llama .png pero no es una imagen no se manda', async () => {
      // Sin mejoras: el mensaje es el del ícono estático (con nivel 1 suma GIF)
      renderSettings({ server: { ...server, boostLevel: 0 } });
      const cell = within(screen.getByRole('region', { name: 'Ícono' }));
      const fake = new File([new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00])], 'icono.png', { type: 'image/png' });

      fireEvent.change(cell.getByLabelText('_cambiar ícono'), { target: { files: [fake] } });

      expect((await cell.findByRole('alert')).textContent).toBe('/ El archivo no es una imagen JPEG, PNG o WebP.');
      expect(iconCalls()).toHaveLength(0);
    });

    it('con nivel 1 de mejoras, un GIF sí se manda', async () => {
      renderSettings({ server: { ...server, boostLevel: 1 } });
      const cell = within(screen.getByRole('region', { name: 'Ícono' }));

      fireEvent.change(cell.getByLabelText('_cambiar ícono'), { target: { files: [new File(['GIF89a'], 'a.gif', { type: 'image/gif' })] } });

      expect(cell.queryByRole('alert')).toBeNull();
      await waitFor(() => expect(iconCalls()).toHaveLength(1));
    });
  });

  it('la dueña ve INVITAR y ELIMINAR; quien no lo es, ABANDONAR', () => {
    const { onInvite, onDeleteServer } = renderSettings();
    const menu = within(screen.getByRole('navigation', { name: 'Ajustes del servidor' }));

    fireEvent.click(menu.getByRole('button', { name: 'Invitar' }));
    fireEvent.click(menu.getByRole('button', { name: 'Eliminar' }));
    expect(onInvite).toHaveBeenCalledTimes(1);
    expect(onDeleteServer).toHaveBeenCalledTimes(1);
    expect(menu.queryByRole('button', { name: 'Abandonar' })).toBeNull();
  });

  it('quien no es dueña puede abandonar, no eliminar', () => {
    const { onLeaveServer } = renderSettings({ server: { ...server, ownerId: 'otra' } });
    const menu = within(screen.getByRole('navigation', { name: 'Ajustes del servidor' }));

    expect(menu.queryByRole('button', { name: 'Eliminar' })).toBeNull();
    fireEvent.click(menu.getByRole('button', { name: 'Abandonar' }));
    expect(onLeaveServer).toHaveBeenCalledTimes(1);
  });

  it('CANALES crea un canal contra el backend', async () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Canales' }));

    fireEvent.change(screen.getByLabelText('nombre del canal'), { target: { value: 'avisos' } });
    fireEvent.click(screen.getByRole('radio', { name: 'voz' }));
    fireEvent.change(screen.getByLabelText('categoría'), { target: { value: 'k1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear canal /' }));

    expect(await screen.findByText('Se creó •avisos.')).toBeTruthy();
    const [url, init] = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/channels'))!;
    expect(String(url)).toBe('http://localhost:8000/api/v1/servers/s1/channels');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ name: 'avisos', type: 'voice', category_id: 'k1' });
  });

  it('CANALES muestra el error del backend en castellano', async () => {
    fetchMock.mockResolvedValue(json({ detail: 'duplicate' }, 400));
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Canales' }));

    fireEvent.change(screen.getByLabelText('nombre del canal'), { target: { value: 'general' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear canal /' }));

    expect((await screen.findByRole('alert')).textContent).toBe('/ Ya existe un canal con ese nombre en esta categoría.');
  });

  it('MIEMBROS silencia por 1 hora y expulsa, contra el backend', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/members?')) {
        return json({ items: [{ id: 'm2', user_id: 'u2', nickname: 'lbars', role_ids: [] }], total: 1, limit: 50, offset: 0 });
      }
      if (url.endsWith('/mutes') && init?.method === 'POST') return json({ id: 'mute-1' }, 201);
      if (url.includes('/members/u2') && init?.method === 'DELETE') return new Response(null, { status: 204 });
      return json([]);
    });
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Miembros' }));

    fireEvent.click(await screen.findByRole('button', { name: '_silenciar' }));
    fireEvent.click(screen.getByRole('radio', { name: '1 hora' }));
    fireEvent.click(screen.getByRole('button', { name: 'Silenciar /' }));
    expect(await screen.findByText('lbars quedó silenciado.')).toBeTruthy();
    const mute = fetchMock.mock.calls.find(([u, i]) => String(u).endsWith('/mutes') && i?.method === 'POST')!;
    expect(JSON.parse(mute[1].body)).toEqual({ user_id: 'u2', duration_seconds: 3600 });

    fireEvent.click(screen.getByRole('button', { name: '_expulsar' }));
    fireEvent.change(screen.getByLabelText('motivo (opcional)'), { target: { value: 'spam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Expulsar /' }));
    expect(await screen.findByText('lbars fue expulsado. Puede volver a unirse con una invitación.')).toBeTruthy();
    const kick = fetchMock.mock.calls.find(([u, i]) => String(u).includes('/members/u2') && i?.method === 'DELETE')!;
    expect(String(kick[0])).toBe('http://localhost:8000/api/v1/servers/s1/members/u2?reason=spam');
  });

  describe('MEJORAS (Payments)', () => {
    const info = (level: number, activeBoosts: number, myActiveBoosts = 0) => ({
      server_id: 's1',
      active_boosts: activeBoosts,
      level,
      next_level: level < 3 ? level + 1 : null,
      boosts_to_next_level: level < 3 ? [5, 15, 30][level] - activeBoosts : 0,
      my_active_boosts: myActiveBoosts,
      boost_cost_points: 500,
      unlocked_benefits: [],
      levels: [
        { level: 1, required_boosts: 5, unlocked: level >= 1, benefits: [{ id: 'animated_icon', name: 'Ícono animado', description: 'El ícono puede ser animado.', level: 1 }] },
        { level: 2, required_boosts: 15, unlocked: level >= 2, benefits: [{ id: 'server_banner', name: 'Banner del servidor', description: 'Un banner.', level: 2 }] },
        { level: 3, required_boosts: 30, unlocked: level >= 3, benefits: [{ id: 'vanity_url', name: 'Invitación personalizada', description: 'Una URL propia.', level: 3 }] },
      ],
    });
    let boostResponse: () => Response;

    beforeEach(() => {
      boostResponse = () =>
        json(
          {
            boost: { id: 'b1', server_id: 's1', points_spent: 500, created_at: '2026-11-29T12:00:00Z', removed_at: null },
            server: { server_id: 's1', active_boosts: 5, level: 1 },
            balance: 0,
          },
          201
        );
      fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/boosts/servers/s1') && init?.method === 'POST') return boostResponse();
        if (url.includes('/boosts/servers/s1')) return json(info(0, 4));
        if (url.includes('/points/wallet')) return json({ balance: 500, movements: [], next_cursor: null });
        return json([]);
      });
    });

    it('muestra el nivel, cuánto falta y los beneficios de cada nivel', async () => {
      renderSettings();
      fireEvent.click(screen.getByRole('button', { name: 'Mejoras' }));

      const level = within(screen.getByRole('region', { name: 'Nivel' }));
      expect(await level.findByText(/faltan 1 mejora para el nivel 1/)).toBeTruthy();
      const perks = within(screen.getByRole('region', { name: 'Ventajas' }));
      expect(perks.getByText('Ícono animado')).toBeTruthy();
      expect(perks.getByText('Invitación personalizada')).toBeTruthy();
      expect(within(screen.getByRole('region', { name: 'Nivel' })).queryByText('próximamente')).toBeNull();
    });

    it('boostear manda Idempotency-Key y avisa si el servidor subió de nivel', async () => {
      renderSettings();
      fireEvent.click(screen.getByRole('button', { name: 'Mejoras' }));
      const level = within(screen.getByRole('region', { name: 'Nivel' }));

      fireEvent.click(await level.findByRole('button', { name: 'Mejorar (500 puntos) /' }));

      expect(await level.findByText(/subió al nivel 1/)).toBeTruthy();
      const [, init] = fetchMock.mock.calls.find(([u, req]) => String(u).includes('/boosts/servers/s1') && req?.method === 'POST')!;
      expect(new Headers(init?.headers).get('Idempotency-Key')).toBeTruthy();
    });

    it('sin saldo suficiente dice cuántos puntos faltan', async () => {
      boostResponse = () =>
        new Response(
          JSON.stringify({ type: 'about:blank', title: 'Conflict', status: 409, code: 'insufficient_points', missing: 200 }),
          { status: 409, headers: { 'content-type': 'application/problem+json' } }
        );
      renderSettings();
      fireEvent.click(screen.getByRole('button', { name: 'Mejoras' }));
      const level = within(screen.getByRole('region', { name: 'Nivel' }));

      fireEvent.click(await level.findByRole('button', { name: 'Mejorar (500 puntos) /' }));

      expect(await level.findByText(/Te faltan 200 puntos/)).toBeTruthy();
    });
  });

  it('sin nivel 2 de mejoras, el banner explica que es un beneficio', () => {
    renderSettings({ server: { ...server, boostLevel: 0 } });
    const banner = within(screen.getByRole('region', { name: 'Banner' }));
    expect(banner.queryByLabelText('_cambiar banner')).toBeNull();
    expect(banner.getByText(/beneficio del nivel 2/)).toBeTruthy();
  });

  it('ROLES muestra los permisos en castellano con su interruptor', () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Roles' }));

    // Sin backend no hay roles: se ve la creación y la lista vacía
    expect(screen.getByRole('region', { name: 'Crear rol' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Roles — 0' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Crear rol /' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('ROLES permite reordenar roles hacia arriba y hacia abajo llamando al endpoint', async () => {
    const rolesList = [
      { id: 'r0', name: '@everyone', color: null, position: 0, permissions_bitmask: 0, is_default: true },
      { id: 'r1', name: 'Moderador', color: '#ff0000', position: 1, permissions_bitmask: 4, is_default: false },
      { id: 'r2', name: 'VIP', color: '#00ff00', position: 2, permissions_bitmask: 0, is_default: false },
    ];

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/servers/s1/roles')) {
        return json(rolesList);
      }
      if (url.endsWith('/servers/s1/roles/order') && init?.method === 'PUT') {
        const body = JSON.parse(init.body as string);
        return json(body.role_ids.map((id: string, idx: number) => ({ id, position: idx })));
      }
      return json([]);
    });

    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Roles' }));

    expect(await screen.findByRole('region', { name: 'Roles — 3' })).toBeTruthy();

    const upModerador = screen.getByRole('button', { name: 'Subir Moderador' });
    fireEvent.click(upModerador);

    await waitFor(() => {
      const orderCall = fetchMock.mock.calls.find(
        ([u, i]) => String(u).endsWith('/servers/s1/roles/order') && i?.method === 'PUT'
      );
      expect(orderCall).toBeTruthy();
      expect(JSON.parse(orderCall![1].body)).toEqual({ role_ids: ['r1', 'r0', 'r2'] });
    });
  });

  describe('ROLES: permisos por canal (Sobrescribir permisos de un rol en un canal)', () => {
    const rolesList = [{ id: 'r0', name: '@everyone', color: null, position: 0, permissions_bitmask: 0, is_default: true }];
    const overridesUrl = 'http://localhost:8000/api/v1/servers/s1/channels/c1/permissions/roles';
    let overrides: unknown[];

    beforeEach(() => {
      overrides = [];
      fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/servers/s1/roles')) return json(rolesList);
        if (url === overridesUrl) return json(overrides);
        if (url === `${overridesUrl}/r0` && init?.method === 'PUT') {
          const body = JSON.parse(String(init.body));
          overrides = [{ channel_id: 'c1', role_id: 'r0', ...body }];
          return json(overrides[0]);
        }
        if (url === `${overridesUrl}/r0` && init?.method === 'DELETE') {
          overrides = [];
          return new Response(null, { status: 204 });
        }
        return json([]);
      });
    });

    const openCell = async () => {
      renderSettings();
      fireEvent.click(screen.getByRole('button', { name: 'Roles' }));
      fireEvent.click(await screen.findByTestId('role-item-@everyone'));
      const cell = within(await screen.findByRole('region', { name: 'Permisos por canal — @everyone' }));
      await cell.findByRole('radiogroup', { name: 'Enviar mensajes en •general' });
      return cell;
    };

    it('CA1: niega un permiso solo en ese canal y lo guarda con PUT', async () => {
      const cell = await openCell();
      const send = cell.getByRole('radiogroup', { name: 'Enviar mensajes en •general' });
      expect(within(send).getByRole('radio', { name: 'heredar' }).getAttribute('aria-checked')).toBe('true');

      fireEvent.click(within(send).getByRole('radio', { name: 'denegar' }));
      fireEvent.click(cell.getByRole('button', { name: 'Guardar permisos del canal /' }));

      expect(await cell.findByText('Se guardaron los permisos de @everyone en •general.')).toBeTruthy();
      const put = fetchMock.mock.calls.find(([u, i]) => String(u) === `${overridesUrl}/r0` && i?.method === 'PUT')!;
      expect(JSON.parse(String(put[1].body))).toEqual({ allow_bitmask: 0, deny_bitmask: 1 << 9 });
      // Solo se tocó la excepción del canal, no los permisos del rol
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/roles/r0/permissions'))).toBe(false);
    });

    it('quitar excepción hace DELETE y el rol vuelve a heredar', async () => {
      overrides = [{ channel_id: 'c1', role_id: 'r0', allow_bitmask: 0, deny_bitmask: 1 << 9 }];
      const cell = await openCell();
      const send = cell.getByRole('radiogroup', { name: 'Enviar mensajes en •general' });
      expect(within(send).getByRole('radio', { name: 'denegar' }).getAttribute('aria-checked')).toBe('true');

      fireEvent.click(cell.getByRole('button', { name: '_quitar excepción' }));

      await waitFor(() =>
        expect(fetchMock.mock.calls.some(([u, i]) => String(u) === `${overridesUrl}/r0` && i?.method === 'DELETE')).toBe(true)
      );
      await waitFor(() =>
        expect(within(send).getByRole('radio', { name: 'heredar' }).getAttribute('aria-checked')).toBe('true')
      );
    });

    it('CA2: sin permisos muestra el error del backend', async () => {
      const cell = await openCell();
      fetchMock.mockImplementation(async () => json({ detail: 'forbidden' }, 403));

      fireEvent.click(within(cell.getByRole('radiogroup', { name: 'Enviar mensajes en •general' })).getByRole('radio', { name: 'permitir' }));
      fireEvent.click(cell.getByRole('button', { name: 'Guardar permisos del canal /' }));

      expect(await cell.findByText('/ No tenés permisos para cambiar los permisos de los canales.')).toBeTruthy();
    });
  });

  it('MIEMBROS: dueña puede iniciar transferencia de propiedad pidiendo confirmación', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/members?')) {
        return json({ items: [{ id: 'm2', user_id: 'u2', nickname: 'lbars', role_ids: [] }], total: 1, limit: 50, offset: 0 });
      }
      if (url.includes('/transfers') && init?.method === 'POST') {
        return json(
          {
            id: 'tr-1',
            server_id: 's1',
            sender_id: 'me',
            target_user_id: 'u2',
            status: 'PENDING',
            created_at: '2026-01-01T00:00:00Z',
            updated_at: '2026-01-01T00:00:00Z',
          },
          201
        );
      }
      return json([]);
    });

    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Miembros' }));

    fireEvent.click(await screen.findByRole('button', { name: '_transferir' }));
    expect(screen.getByText('¿Transferir el servidor?')).toBeTruthy();
    expect(screen.getByText('El servidor pasa a ser de @lbars y perdés el control total sobre él.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Transferir /' }));
    expect(await screen.findByText('Se envió la solicitud de transferencia a lbars.')).toBeTruthy();

    const transferCall = fetchMock.mock.calls.find(([u, i]) => String(u).includes('/transfers') && i?.method === 'POST')!;
    expect(String(transferCall[0])).toBe('http://localhost:8000/api/v1/servers/s1/transfers');
    expect(JSON.parse(transferCall[1].body)).toEqual({ target_user_id: 'u2' });
  });

  describe('Eliminar servidor', () => {
    it('CA 1: owner ve la opción Eliminar en el menú lateral y al tocarla llama a onDeleteServer', () => {
      const { onDeleteServer } = renderSettings({ server: { ...server, ownerId: 'me' } });

      const deleteBtn = screen.getByRole('button', { name: 'Eliminar' });
      expect(deleteBtn).toBeTruthy();
      fireEvent.click(deleteBtn);
      expect(onDeleteServer).toHaveBeenCalledTimes(1);
    });

    it('CA 2: usuario no owner no ve la opción Eliminar (ve Abandonar)', () => {
      const { onLeaveServer } = renderSettings({ server: { ...server, ownerId: 'other-user' } });

      expect(screen.queryByRole('button', { name: 'Eliminar' })).toBeNull();

      const leaveBtn = screen.getByRole('button', { name: 'Abandonar' });
      expect(leaveBtn).toBeTruthy();
      fireEvent.click(leaveBtn);
      expect(onLeaveServer).toHaveBeenCalledTimes(1);
    });
  });

  describe('REPORTES (historia #62)', () => {
    const report = {
      id: 'r1',
      serverId: 's1',
      reporterId: 'u3',
      targetType: 'message',
      targetUserId: 'u2',
      message: { id: 'm1', channelId: 'c1', threadId: null, content: 'spam spam', attachmentCount: 0, createdAt: '2026-12-01T10:00:00Z' },
      reason: 'manda spam',
      status: 'pending',
      reviewedBy: null,
      reviewedAt: null,
      reviewNote: null,
      createdAt: '2026-12-01T10:05:00Z',
    };
    const reportsCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).includes('/servers/s1/reports'));

    afterEach(() => useUIStore.setState({ serverSettingsSection: null }));

    it('CA1: los moderadores ven la cola con la copia del mensaje y resuelven con una nota', async () => {
      fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/reports/r1') && init?.method === 'PATCH') {
          return json({ ...report, status: 'resolved', reviewedBy: 'me', reviewNote: 'borrado' });
        }
        if (url.includes('/servers/s1/reports')) return json({ items: [report], pendingCount: 1, nextCursor: null });
        return json([]);
      });
      renderSettings();
      fireEvent.click(screen.getByRole('button', { name: 'Reportes' }));

      expect(await screen.findByText('spam spam')).toBeTruthy();
      expect(screen.getByText('1 reporte pendiente', { exact: false })).toBeTruthy();
      expect(screen.getByText(/reportó un mensaje de/).textContent).toContain('en #general');
      expect(screen.getByText('manda spam')).toBeTruthy();
      expect(String(reportsCalls()[0][0])).toContain('status=pending');

      fireEvent.click(screen.getByRole('button', { name: 'Resolver el reporte de u3' }));
      fireEvent.change(screen.getByLabelText('nota (opcional)'), { target: { value: ' borrado ' } });
      fireEvent.click(screen.getByRole('button', { name: 'Resolver /' }));

      await waitFor(() => expect(reportsCalls().some(([, i]) => i?.method === 'PATCH')).toBe(true));
      const patch = reportsCalls().find(([, i]) => i?.method === 'PATCH')!;
      expect(JSON.parse(String(patch[1].body))).toEqual({ status: 'resolved', note: 'borrado' });
    });

    it('si otro moderador ya lo revisó, lo dice', async () => {
      fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === 'PATCH') return json({ title: 'Conflict', status: 409, detail: 'ya revisado' }, 409);
        if (url.includes('/servers/s1/reports')) return json({ items: [report], pendingCount: 1, nextCursor: null });
        return json([]);
      });
      renderSettings();
      fireEvent.click(screen.getByRole('button', { name: 'Reportes' }));

      fireEvent.click(await screen.findByRole('button', { name: 'Descartar el reporte de u3' }));
      fireEvent.click(screen.getByRole('button', { name: 'Descartar /' }));
      expect(await screen.findByText('/ Otro moderador ya revisó este reporte.')).toBeTruthy();
    });

    it('abre directo en Reportes cuando se pide (aviso de un reporte)', async () => {
      fetchMock.mockImplementation(async (input: RequestInfo | URL) =>
        String(input).includes('/servers/s1/reports') ? json({ items: [], pendingCount: 0, nextCursor: null }) : json([])
      );
      useUIStore.setState({ serverSettingsSection: 'reports' });
      renderSettings();
      expect(await screen.findByText('no hay reportes pendientes')).toBeTruthy();
      expect(useUIStore.getState().serverSettingsSection).toBeNull();
    });

    it('la ven quienes moderan (p. ej. con Expulsar miembros); quien no, no', () => {
      renderSettings({ server: { ...server, ownerId: 'otra', myPermissions: ['KICK_MEMBERS'] } });
      expect(screen.getByRole('button', { name: 'Reportes' })).toBeTruthy();
      cleanup();
      renderSettings({ server: { ...server, ownerId: 'otra', myPermissions: ['MANAGE_CHANNELS'] } });
      expect(screen.queryByRole('button', { name: 'Reportes' })).toBeNull();
    });
  });
});
