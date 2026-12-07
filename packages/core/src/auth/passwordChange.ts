import { ApiError, PROBLEM_TYPES } from '../api/errors';

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export const PASSWORD_CHANGED_MESSAGE = 'Contraseña actualizada.';
export const GOOGLE_ACCOUNT_PASSWORD_MESSAGE =
  'Tu cuenta entra con Google, así que no usa una contraseña de Discordia. Cambiala desde tu cuenta de Google.';

/** Validación del formulario antes de llamar al backend. Devuelve el mensaje de error, o null si está bien. */
export function validatePasswordChange(current: string, next: string, confirm: string): string | null {
  if (!current) return 'Ingresá tu contraseña actual.';
  if (next.length < PASSWORD_MIN_LENGTH) return `La contraseña nueva debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`;
  if (next.length > PASSWORD_MAX_LENGTH) return `La contraseña nueva no puede superar los ${PASSWORD_MAX_LENGTH} caracteres.`;
  if (next === current) return 'La contraseña nueva tiene que ser distinta de la actual.';
  if (next !== confirm) return 'Las contraseñas no coinciden.';
  return null;
}

/** Mensaje para el formulario de cambio de contraseña (lo usan la web y mobile). */
export function describePasswordChangeError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.type === PROBLEM_TYPES.INVALID_CURRENT_PASSWORD) return 'La contraseña actual no es correcta.';
    if (err.type === PROBLEM_TYPES.PASSWORD_REJECTED) {
      return 'La contraseña nueva no cumple los requisitos de seguridad. Probá con una más larga y difícil de adivinar.';
    }
    if (err.type === PROBLEM_TYPES.PASSWORD_CHANGE_NOT_AVAILABLE) return GOOGLE_ACCOUNT_PASSWORD_MESSAGE;
    if (err.status === 429) {
      if (err.retryAfterSeconds) {
        const minutes = Math.max(1, Math.ceil(err.retryAfterSeconds / 60));
        return `Hiciste demasiados intentos. Probá de nuevo en ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}.`;
      }
      return 'Hiciste demasiados intentos. Probá de nuevo en unos minutos.';
    }
    if (err.status === 422) return 'La contraseña nueva no es válida. Tiene que ser distinta de la actual y tener entre 8 y 128 caracteres.';
  }
  return 'No pudimos cambiar la contraseña. Intentá de nuevo en unos minutos.';
}
