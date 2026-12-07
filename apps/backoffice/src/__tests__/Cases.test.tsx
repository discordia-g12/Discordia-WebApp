import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configureClient } from '@discordia/core';
import { CasesSection } from '../sections/CasesSection';

const SERVER_ID = '3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b';

const SOFI = {
  user_id: 'auth0|1',
  username: 'sofi',
  display_name: 'Sofi',
  email: 'sofi@mail.com',
  is_suspended: false,
  suspended_at: null,
  suspended_by: null,
  suspension_reason: null,
  created_at: '2026-03-01T00:00:00Z',
};

const HISTORY = {
  summary: { bans: 1, kicks: 2, mutes: 0, deletedMessages: 3 },
  items: [
    {
      id: 'a1',
      serverId: SERVER_ID,
      action: 'MEMBER_BAN_ADD',
      actorId: 'auth0|mod',
      targetId: 'auth0|1',
      reason: 'insultos',
      createdAt: '2026-11-20T10:00:00Z',
    },
  ],
  hasMore: false,
};

const REPORT = {
  id: 'r1',
  serverId: SERVER_ID,
  reporterId: 'auth0|2',
  targetType: 'message',
  targetUserId: 'auth0|1',
  message: { id: 'm1', channelId: 'c1', threadId: null, content: 'compren mi curso', attachmentCount: 0, createdAt: '2026-12-01T10:00:00Z' },
  reason: 'spam',
  status: 'pending',
  reviewedBy: null,
  reviewedAt: null,
  reviewNote: null,
  createdAt: '2026-12-01T10:05:00Z',
};

const REPORTS = { summary: { total: 3, pending: 1 }, items: [REPORT], hasMore: false };

const USER_CASE = {
  userId: 'auth0|1',
  generatedAt: '2026-12-06T12:00:00Z',
  partial: false,
  account: {
    userId: 'auth0|1',
    username: 'sofi',
    displayName: 'Sofi',
    email: 'sofi@mail.com',
    createdAt: '2026-03-01T00:00:00Z',
    isSuspended: false,
    suspendedAt: null,
    suspendedBy: null,
    suspensionReason: null,
  },
  servers: [
    {
      id: SERVER_ID,
      name: 'Los Pibes',
      iconUrl: null,
      isOwner: false,
      joinedAt: '2026-04-01T00:00:00Z',
      memberCount: 12,
      isSuspended: false,
    },
  ],
  activity: {
    from: '2026-11-06T12:00:00Z',
    to: '2026-12-06T12:00:00Z',
    messages: 1234,
    deletedMessages: 5,
    channels: 4,
    directMessages: 2,
    lastMessageAt: '2026-12-05T22:00:00Z',
  },
  moderation: HISTORY,
  reports: REPORTS,
};

const SERVER_CASE = {
  serverId: SERVER_ID,
  generatedAt: '2026-12-06T12:00:00Z',
  partial: false,
  server: {
    id: SERVER_ID,
    name: 'Los Pibes',
    description: null,
    ownerId: 'auth0|owner',
    iconUrl: null,
    memberCount: 12,
    boostLevel: 1,
    createdAt: '2026-03-01T00:00:00Z',
    isSuspended: true,
    suspendedAt: '2026-11-10T12:00:00Z',
    suspendedBy: 'auth0|staff',
    suspensionReason: 'estafas',
  },
  activity: { from: 'x', to: 'y', activeMembers: 7, messagesSent: 300, newMembers: 2, partial: false },
  moderation: HISTORY,
  reports: REPORTS,
};

function json(body: unknown, status = 200) {
  const type = status >= 400 ? 'application/problem+json' : 'application/json';
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': type } });
}

const problem = (status: number) => json({ type: 'about:blank', title: 'x', status, detail: 'x' }, status);

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <CasesSection />
    </QueryClientProvider>,
  );
}

describe('Expedientes de investigación', () => {
  const fetchMock = vi.fn();
  let routes: Record<string, () => Response>;

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    configureClient({ baseUrl: 'http://api.test', getToken: async () => 'token', onAuthFailure: () => {} });
    routes = {
      '/api/v1/admin/users': () => json({ items: [SOFI], total: 1, page: 1, page_size: 25 }),
      '/api/v1/admin/cases/users/auth0%7C1': () => json(USER_CASE),
      [`/api/v1/admin/cases/servers/${SERVER_ID}`]: () => json(SERVER_CASE),
      '/api/v1/admin/servers': () => json({ items: [], total: 0, page: 1, page_size: 25 }),
    };
    fetchMock.mockImplementation(async (url: string) => {
      const path = new URL(url).pathname;
      return routes[path]?.() ?? problem(404);
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  const openSofi = async () => {
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir el expediente de Sofi (@sofi)' }));
  };

  it('sin expediente abierto, invita a buscar', async () => {
    renderSection();

    expect(screen.getByText('ningún expediente abierto')).toBeTruthy();
    expect(screen.queryByText('próximamente')).toBeNull();
  });

  it('abre el expediente de un usuario con cuenta, actividad, servidores, sanciones y reportes', async () => {
    await openSofi();

    const file = await screen.findByRole('region', { name: 'Expediente de Sofi (@sofi)' });
    expect(within(file).getByText('sofi@mail.com')).toBeTruthy();
    expect(within(file).getByText('activo')).toBeTruthy();
    expect(within(file).getByText((1234).toLocaleString('es-AR'))).toBeTruthy();

    const servers = screen.getByRole('list', { name: 'Servidores de Sofi (@sofi)' });
    expect(within(servers).getByText('Los Pibes')).toBeTruthy();
    expect(within(servers).getByText(/miembro · desde el/)).toBeTruthy();

    const sanctions = screen.getByRole('region', { name: 'Sanciones recibidas' });
    expect(within(sanctions).getByText(/^baneo ·/)).toBeTruthy();
    expect(within(sanctions).getByText(/en Los Pibes · por auth0\|mod · motivo: insultos/)).toBeTruthy();

    const reports = screen.getByRole('region', { name: 'Reportes recibidos' });
    expect(within(reports).getByText('3')).toBeTruthy();
    expect(within(reports).getByText(/^mensaje · pendiente ·/)).toBeTruthy();
    expect(
      within(reports).getByText('en Los Pibes · reportó auth0|2 · motivo: spam · mensaje: "compren mi curso"'),
    ).toBeTruthy();
  });

  it('"suspender" desde el expediente abre el formulario con la cuenta completada', async () => {
    await openSofi();

    fireEvent.click(await screen.findByRole('button', { name: 'Suspender a Sofi (@sofi)' }));

    const form = await screen.findByRole('region', { name: 'Suspender usuario' });
    expect((within(form).getByLabelText(/^usuario/i) as HTMLInputElement).value).toBe('auth0|1');
  });

  it('avisa cuando el expediente salió incompleto', async () => {
    routes['/api/v1/admin/cases/users/auth0%7C1'] = () =>
      json({ ...USER_CASE, partial: true, activity: null, servers: null, moderation: null, reports: null });
    await openSofi();

    expect(await screen.findByText(/Algunos servicios no respondieron/)).toBeTruthy();
    expect(screen.getByText('No pudimos traer sus servidores.')).toBeTruthy();
    expect(screen.getByText('No pudimos leer el registro de moderación.')).toBeTruthy();
    expect(screen.getByText('No pudimos leer los reportes.')).toBeTruthy();
    expect(screen.getAllByText('sin datos').length).toBeGreaterThan(0);
  });

  it('del usuario salta al expediente de su servidor, con suspensión, actividad y acciones', async () => {
    await openSofi();

    fireEvent.click(await screen.findByRole('button', { name: 'Abrir el expediente de Los Pibes' }));

    const file = await screen.findByRole('region', { name: 'Expediente de Los Pibes' });
    expect(within(file).getByText('suspendido')).toBeTruthy();
    expect(within(file).getByText(/por auth0\|staff · estafas/)).toBeTruthy();
    expect(within(file).getByText('300')).toBeTruthy();
    expect(within(file).getByRole('button', { name: 'Levantar la suspensión de Los Pibes' })).toBeTruthy();
    expect(within(file).getByRole('button', { name: 'Eliminar Los Pibes' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Moderación en el servidor' })).toBeTruthy();
    const reports = screen.getByRole('region', { name: 'Reportes en el servidor' });
    expect(within(reports).getByText(/^a auth0\|1 · reportó auth0\|2 · motivo: spam/)).toBeTruthy();

    // Desde el reporte, al expediente del reportado
    fireEvent.click(within(reports).getByRole('button', { name: 'Abrir el expediente de auth0|1' }));
    expect(await screen.findByRole('region', { name: 'Expediente de Sofi (@sofi)' })).toBeTruthy();
  });

  it('403: dice que no es staff y no ofrece reintentar', async () => {
    routes['/api/v1/admin/cases/users/auth0%7C1'] = () => problem(403);
    await openSofi();

    expect(await screen.findByText('Tu cuenta no tiene permisos de staff: el servidor rechazó el pedido.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Reintentar/ })).toBeNull();
  });

  it('error del servidor: lo dice y deja reintentar', async () => {
    routes['/api/v1/admin/cases/users/auth0%7C1'] = () => problem(500);
    await openSofi();

    expect(await screen.findByText('No pudimos abrir el expediente.')).toBeTruthy();
    routes['/api/v1/admin/cases/users/auth0%7C1'] = () => json(USER_CASE);
    fireEvent.click(screen.getByRole('button', { name: /^Reintentar/ }));

    await waitFor(() => expect(screen.getByRole('region', { name: 'Expediente de Sofi (@sofi)' })).toBeTruthy());
  });
});
