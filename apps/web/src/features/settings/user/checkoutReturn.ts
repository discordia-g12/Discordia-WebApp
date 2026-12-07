import { useEffect, useState } from 'react';
import { checkoutResultMessage, usePaymentStatus } from '@discordia/core';

/** El pago con el que se volvió de Mercado Pago (la back_url es /?payment=<id>), o null. */
export function checkoutReturnId(): string | null {
  return new URLSearchParams(window.location.search).get('payment');
}

/** Va al checkout de Mercado Pago (la página se va: al volver, la back_url trae ?payment=). */
export function goToCheckout(url: string): void {
  window.location.assign(url);
}

/** Saca ?payment= de la URL: recargar no vuelve a mostrar el resultado. */
function clearCheckoutReturn(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('payment')) return;
  url.searchParams.delete('payment');
  window.history.replaceState(window.history.state, '', url);
}

/**
 * Al volver de Mercado Pago: sigue el pago hasta que se cierre y devuelve qué mostrar (null si no se volvió de
 * un pago de este tipo). Puntos y Premium leen el mismo ?payment=; cada uno muestra solo el suyo.
 */
export function useCheckoutReturn(kind: 'points' | 'premium') {
  const [paymentId] = useState(checkoutReturnId);
  const payment = usePaymentStatus(paymentId).data;
  const mine = payment && (payment.kind === 'points') === (kind === 'points') ? payment : null;
  const settled = !!mine && mine.status !== 'pending';
  useEffect(() => {
    if (settled) clearCheckoutReturn();
  }, [settled]);
  return mine ? checkoutResultMessage(mine) : null;
}
