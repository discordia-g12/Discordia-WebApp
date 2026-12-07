import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { configureClient } from '../client';
import { ApiError, PROBLEM_TYPES } from '../errors';
import { changePassword } from '../passwordChange';

describe('changePassword', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    configureClient({
      baseUrl: 'http://localhost:8000',
      getToken: vi.fn().mockResolvedValue('tok'),
      onAuthFailure: vi.fn(),
      timeoutMs: 500,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('manda las dos contraseñas en el cuerpo, con el token, y no devuelve nada en el 204', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));

    await expect(changePassword('actual-123', 'nueva-4567')).resolves.toBeUndefined();

    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:8000/api/v1/users/me/password');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ current_password: 'actual-123', new_password: 'nueva-4567' });
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    // Nunca van en la URL
    expect(url).not.toContain('actual-123');
  });

  it('una contraseña actual incorrecta llega como ApiError 400 con su type, sin cerrar la sesión', async () => {
    const onAuthFailure = vi.fn();
    configureClient({ baseUrl: 'http://localhost:8000', getToken: vi.fn().mockResolvedValue('tok'), onAuthFailure });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ type: PROBLEM_TYPES.INVALID_CURRENT_PASSWORD, title: 'Bad Request', status: 400 }), {
        status: 400,
        headers: { 'content-type': 'application/problem+json' },
      }),
    );

    const err = await changePassword('mal', 'nueva-4567').catch((e) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(400);
    expect((err as ApiError).type).toBe(PROBLEM_TYPES.INVALID_CURRENT_PASSWORD);
    expect(onAuthFailure).not.toHaveBeenCalled();
  });

  it('usa el mock de la app cuando está registrado', async () => {
    const { setApiMock } = await import('../mock');
    const changePasswordMock = vi.fn().mockResolvedValue(undefined);
    setApiMock({ changePassword: changePasswordMock } as never);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await changePassword('a', 'b-12345678');

    expect(changePasswordMock).toHaveBeenCalledWith('a', 'b-12345678');
    expect(fetchSpy).not.toHaveBeenCalled();
    setApiMock(null);
  });
});
