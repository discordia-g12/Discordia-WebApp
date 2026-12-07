import { api } from './client';
import { getApiMock } from './mock';

/**
 * Cambia la contraseña de la cuenta (POST /api/v1/users/me/password). Auth-User verifica la actual con Auth0 y
 * pone la nueva, responde 204. Las contraseñas viajan solo en el cuerpo, por HTTPS, y no se guardan ni se loguean.
 *
 * Errores posibles (ApiError):
 *  - 400 (type INVALID_CURRENT_PASSWORD): la contraseña actual es incorrecta.
 *  - 422 (type PASSWORD_REJECTED): la politica de Auth0 rechazo la nueva.
 *  - 422 (type PASSWORD_CHANGE_NOT_AVAILABLE): la cuenta entra con Google, no tiene contraseña.
 *  - 422 sin type: la nueva es igual a la actual, o no cumple el largo (8 a 128).
 *  - 429 (type PASSWORD_CHANGE_THROTTLED): demasiados intentos; trae retryAfterSeconds.
 *  - 503: Auth0 no disponible.
 */
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const mock = getApiMock();
  if (mock?.changePassword) return mock.changePassword(currentPassword, newPassword);

  await api.post<void>('/api/v1/users/me/password', {
    current_password: currentPassword,
    new_password: newPassword,
  });
}
