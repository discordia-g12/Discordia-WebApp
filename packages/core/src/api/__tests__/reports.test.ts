import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureClient } from '../client';
import { ApiError, NetworkError } from '../errors';
import { createReport, listServerReports, reportErrorMessage, reportQueueErrorMessage, reviewReport } from '../reports';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const SERVER = '11111111-1111-4111-8111-111111111111';

describe('reportes', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    configureClient({ baseUrl: 'http://api.test', getToken: async () => 'token', onAuthFailure: () => {} });
    // Una respuesta nueva por pedido: el cuerpo de una Response se lee una sola vez
    fetchMock.mockImplementation(async () => json({}));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  const lastCall = () => {
    const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
    return { url: new URL(url), method: init.method, body: init.body ? JSON.parse(String(init.body)) : undefined };
  };

  it('reporta un mensaje con el motivo sin espacios de más', async () => {
    await createReport(SERVER, { targetType: 'message', messageId: 'm1', reason: '  insultos  ' });

    const call = lastCall();
    expect(call.method).toBe('POST');
    expect(call.url.pathname).toBe(`/api/v1/servers/${SERVER}/reports`);
    expect(call.body).toEqual({ targetType: 'message', messageId: 'm1', reason: 'insultos' });
  });

  it('lista la cola por estado y revisa un reporte (la nota vacía no se manda)', async () => {
    await listServerReports(SERVER, 'all');
    expect(lastCall().url.searchParams.get('status')).toBe('all');

    await reviewReport(SERVER, 'r1', { status: 'dismissed', note: '   ' });
    const call = lastCall();
    expect(call.method).toBe('PATCH');
    expect(call.url.pathname).toBe(`/api/v1/servers/${SERVER}/reports/r1`);
    expect(call.body).toEqual({ status: 'dismissed' });
  });

  it('CA 2: el 409 dice que ya hay un reporte pendiente', () => {
    const conflict = new ApiError({ status: 409, title: 'Conflict', detail: 'x' });
    expect(reportErrorMessage(conflict, 'message')).toBe('Ya tenés un reporte pendiente sobre este mensaje.');
    expect(reportErrorMessage(conflict, 'user')).toBe('Ya tenés un reporte pendiente sobre este usuario.');
  });

  it('el 400 usa el motivo que da el backend', () => {
    const bad = new ApiError({
      status: 400,
      title: 'Bad Request',
      detail: 'x',
      invalidParams: [{ name: 'messageId', msg: 'No podés reportar tu propio mensaje' }],
    });
    expect(reportErrorMessage(bad, 'message')).toBe('No podés reportar tu propio mensaje.');
  });

  it('otros errores al reportar y en la cola', () => {
    expect(reportErrorMessage(new ApiError({ status: 404, title: 'x' }), 'message')).toBe('Ese mensaje ya no existe.');
    expect(reportErrorMessage(new ApiError({ status: 403, title: 'x' }), 'user')).toBe(
      'Solo los miembros del servidor pueden reportar.',
    );
    expect(reportErrorMessage(new NetworkError(), 'user')).toMatch(/No pudimos conectar/);
    expect(reportErrorMessage(new ApiError({ status: 429, title: 'x' }), 'message')).toMatch(/muchos reportes seguidos/);
    expect(reportQueueErrorMessage(new ApiError({ status: 409, title: 'x' }), 'review')).toBe(
      'Otro moderador ya revisó este reporte.',
    );
    expect(reportQueueErrorMessage(new ApiError({ status: 403, title: 'x' }), 'list')).toBe(
      'No tenés permisos de moderación en este servidor.',
    );
  });
});
