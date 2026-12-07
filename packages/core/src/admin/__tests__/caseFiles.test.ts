import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureClient } from '../../api/client';
import { ApiError, NetworkError } from '../../api/errors';
import {
  caseFileErrorMessage,
  getServerCaseFile,
  getUserCaseFile,
  serverCaseQueryKey,
  userCaseQueryKey,
} from '../caseFiles';
import { adminServersQueryKey } from '../serverSuspensions';
import { platformAccountsQueryKey } from '../userSuspensions';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('expedientes del backoffice', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    configureClient({ baseUrl: 'http://api.test', getToken: async () => 'token', onAuthFailure: () => {} });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('pide el expediente de un usuario con el id escapado y el período', async () => {
    fetchMock.mockResolvedValue(json({ userId: 'auth0|u1', partial: false }));

    await getUserCaseFile('auth0|u1', 7);

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe('/api/v1/admin/cases/users/auth0%7Cu1');
    expect(url.searchParams.get('days')).toBe('7');
  });

  it('pide el expediente de un servidor (30 días por defecto)', async () => {
    fetchMock.mockResolvedValue(json({ serverId: 's1', partial: false }));

    await getServerCaseFile('11111111-1111-4111-8111-111111111111');

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe('/api/v1/admin/cases/servers/11111111-1111-4111-8111-111111111111');
    expect(url.searchParams.get('days')).toBe('30');
  });

  it('las claves cuelgan de las de cuentas y servidores: suspender o eliminar las refresca', () => {
    expect(userCaseQueryKey('u1', 30).slice(0, platformAccountsQueryKey.length)).toEqual([...platformAccountsQueryKey]);
    expect(serverCaseQueryKey('s1', 30).slice(0, adminServersQueryKey.length)).toEqual([...adminServersQueryKey]);
  });

  it.each([
    [new ApiError({ status: 401, title: 'x', detail: 'x' }), 'user', 'Tu sesión venció, volvé a iniciar sesión.'],
    [
      new ApiError({ status: 403, title: 'x', detail: 'x' }),
      'user',
      'Tu cuenta no tiene permisos de staff: el servidor rechazó el pedido.',
    ],
    [new ApiError({ status: 404, title: 'x', detail: 'x' }), 'user', 'Esa cuenta no existe.'],
    [new ApiError({ status: 404, title: 'x', detail: 'x' }), 'server', 'Ese servidor no existe (o ya fue eliminado).'],
    [
      new ApiError({ status: 503, title: 'x', detail: 'x' }),
      'server',
      'El servicio de servidores no responde. Probá de nuevo en un rato.',
    ],
    [new NetworkError(), 'user', 'No pudimos conectar con el servidor. Revisá tu conexión y probá de nuevo.'],
    [new Error('x'), 'server', 'No pudimos abrir el expediente.'],
  ] as const)('mensaje de error %#', (error, target, message) => {
    expect(caseFileErrorMessage(error, target)).toBe(message);
  });
});
