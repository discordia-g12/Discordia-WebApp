import { describe, it, expect } from 'vitest';
import { ApiError, PROBLEM_TYPES } from '../../api/errors';
import {
  GOOGLE_ACCOUNT_PASSWORD_MESSAGE,
  describePasswordChangeError,
  validatePasswordChange,
} from '../passwordChange';

describe('validatePasswordChange', () => {
  it('pide la actual, el largo mínimo, que sea distinta y que coincida', () => {
    expect(validatePasswordChange('', 'nueva-4567', 'nueva-4567')).toBe('Ingresá tu contraseña actual.');
    expect(validatePasswordChange('actual', 'corta', 'corta')).toMatch(/al menos 8/);
    expect(validatePasswordChange('actual', 'x'.repeat(129), 'x'.repeat(129))).toMatch(/128/);
    expect(validatePasswordChange('misma-1234', 'misma-1234', 'misma-1234')).toMatch(/distinta/);
    expect(validatePasswordChange('actual', 'nueva-4567', 'otra-4567')).toBe('Las contraseñas no coinciden.');
  });

  it('deja pasar un cambio válido', () => {
    expect(validatePasswordChange('actual-123', 'nueva-4567', 'nueva-4567')).toBeNull();
  });
});

describe('describePasswordChangeError', () => {
  const problem = (status: number, type?: string, retryAfterSeconds?: number) =>
    new ApiError({ status, type, retryAfterSeconds });

  it('explica cada caso en español', () => {
    expect(describePasswordChangeError(problem(400, PROBLEM_TYPES.INVALID_CURRENT_PASSWORD))).toBe(
      'La contraseña actual no es correcta.',
    );
    expect(describePasswordChangeError(problem(422, PROBLEM_TYPES.PASSWORD_REJECTED))).toMatch(/requisitos de seguridad/);
    expect(describePasswordChangeError(problem(422, PROBLEM_TYPES.PASSWORD_CHANGE_NOT_AVAILABLE))).toBe(
      GOOGLE_ACCOUNT_PASSWORD_MESSAGE,
    );
    expect(describePasswordChangeError(problem(422))).toMatch(/distinta de la actual/);
  });

  it('el 429 dice en cuántos minutos volver a probar', () => {
    expect(describePasswordChangeError(problem(429, PROBLEM_TYPES.PASSWORD_CHANGE_THROTTLED, 90))).toMatch(/2 minutos/);
    expect(describePasswordChangeError(problem(429, PROBLEM_TYPES.PASSWORD_CHANGE_THROTTLED, 30))).toMatch(/1 minuto\b/);
    expect(describePasswordChangeError(problem(429))).toMatch(/unos minutos/);
  });

  it('cualquier otra cosa es un mensaje genérico que no filtra el detalle del servidor', () => {
    const err = new ApiError({ status: 503, detail: 'auth0 said tenant dev-secret' });
    expect(describePasswordChangeError(err)).toBe('No pudimos cambiar la contraseña. Intentá de nuevo en unos minutos.');
    expect(describePasswordChangeError(new Error('boom'))).toMatch(/No pudimos/);
  });
});
