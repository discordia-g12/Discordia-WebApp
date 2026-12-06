import { describe, it, expect } from 'vitest';
import { ApiError, NetworkError, parseErrorResponse } from '../errors';
import {
  boostErrorMessage,
  checkoutResultMessage,
  formatPoints,
  formatPrice,
  isOutcomeUnknown,
  newIdempotencyKey,
  purchaseErrorMessage,
  UPCOMING_BOOST_BENEFITS,
} from '../payments';

const problem = (status: number, body: Record<string, unknown>) =>
  new ApiError({ status, code: body.code as string, extensions: body });

describe('payments: textos e idempotencia', () => {
  it('formatea precios y puntos en castellano', () => {
    expect(formatPrice(499, 'USD')).toBe('USD 4,99');
    expect(formatPoints(15000)).toBe('15.000');
  });

  it('ningún beneficio queda próximamente: los emojis ya los aplica Server-Roles', () => {
    expect([...UPCOMING_BOOST_BENEFITS]).toEqual([]);
  });

  it('un 429 del gateway pide esperar, sin decir que se cobró', () => {
    expect(boostErrorMessage(new ApiError({ status: 429 }))).toMatch(/Esperá un minuto/);
    expect(purchaseErrorMessage(new ApiError({ status: 429 }))).toMatch(/Esperá un minuto/);
  });

  it('cada intento tiene una Idempotency-Key distinta', () => {
    expect(newIdempotencyKey()).not.toBe(newIdempotencyKey());
  });

  it('el resultado queda en duda sin red o con un 5xx (el reintento reusa la clave), no con un 4xx', () => {
    expect(isOutcomeUnknown(new NetworkError())).toBe(true);
    expect(isOutcomeUnknown(new ApiError({ status: 503 }))).toBe(true);
    expect(isOutcomeUnknown(new ApiError({ status: 402 }))).toBe(false);
    expect(isOutcomeUnknown(new ApiError({ status: 409 }))).toBe(false);
  });

  it('un pago rechazado dice el motivo (CA 2 de Comprar puntos)', () => {
    expect(purchaseErrorMessage(problem(402, { code: 'payment_declined', reason: 'insufficient_funds' }))).toBe(
      'No se acreditaron puntos: la tarjeta no tiene fondos suficientes.'
    );
    expect(purchaseErrorMessage(problem(503, { code: 'purchase_refunded' }))).toMatch(/devolvimos el pago/);
  });

  it('el resultado de un pago de Mercado Pago dice si se acreditó y por qué no', () => {
    const base = { id: 'p1', productId: 'points_500', createdAt: '', completedAt: null };
    expect(checkoutResultMessage({ ...base, kind: 'points', status: 'pending', failureReason: null }).text).toMatch(/Esperando/);
    expect(checkoutResultMessage({ ...base, kind: 'points', status: 'completed', failureReason: null })).toEqual({
      tone: 'default',
      text: 'Se acreditaron los puntos.',
    });
    expect(checkoutResultMessage({ ...base, kind: 'premium', status: 'failed', failureReason: 'not_charged' })).toEqual({
      tone: 'error',
      text: 'No se activó Premium: no se llegó a pagar a tiempo.',
    });
    expect(checkoutResultMessage({ ...base, kind: 'points', status: 'refunded', failureReason: null }).text).toMatch(/devolvimos/);
  });

  it('saldo insuficiente dice cuántos puntos faltan (CA 2 de Usar puntos para boostear)', () => {
    expect(boostErrorMessage(problem(409, { code: 'insufficient_points', missing: 1200, balance: 300 }))).toBe(
      'Te faltan 1.200 puntos para boostear. Comprá más en Ajustes → Factura.'
    );
    expect(boostErrorMessage(problem(403, { code: 'not_a_member' }))).toMatch(/miembros/);
  });
});

describe('parseErrorResponse: extensiones del problem', () => {
  it('conserva los campos que no son los estándar (missing, reason...)', async () => {
    const response = new Response(
      JSON.stringify({ type: 'about:blank', title: 'Conflict', status: 409, detail: 'x', code: 'insufficient_points', missing: 200 }),
      { status: 409, headers: { 'content-type': 'application/problem+json' } }
    );

    const error = await parseErrorResponse(response);

    expect(error.code).toBe('insufficient_points');
    expect(error.extensions).toEqual({ missing: 200 });
  });
});
