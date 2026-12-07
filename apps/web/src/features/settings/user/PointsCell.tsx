import { useState } from 'react';
import {
  formatPoints,
  formatPrice,
  purchaseErrorMessage,
  usePointPackagesQuery,
  usePurchasePoints,
  useWalletQuery,
  type PointMovement,
  type PointPackage,
} from '@discordia/core';
import { ActionLink, BlockButton, Skeleton } from '../../../ui';
import { Feedback, SettingsCell } from '../SettingsScreen';
import { goToCheckout, useCheckoutReturn } from './checkoutReturn';
import styles from './UserSettingsScreen.module.css';

const HISTORY_LIMIT = 10;

const MOVEMENT_LABEL: Record<PointMovement['kind'], string> = {
  purchase: 'compra',
  boost: 'mejora de servidor',
  refund: 'devolución',
  adjustment: 'ajuste',
};

function movementDate(iso: string): string {
  return new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Puntos (historia Comprar puntos): saldo, paquetes e historial. Se paga en Mercado Pago (ADR-012 de Payments, con
 * usuarios de prueba: no se mueve dinero real) y al volver se sigue el pago hasta que se acredita.
 */
export function PointsCell() {
  const packages = usePointPackagesQuery();
  const wallet = useWalletQuery(HISTORY_LIMIT);
  const purchase = usePurchasePoints();
  const [selected, setSelected] = useState<PointPackage | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'default' | 'error'; text: string } | null>(null);
  const returned = useCheckoutReturn('points');

  const choose = (pack: PointPackage) => {
    setSelected(pack);
    setFeedback(null);
  };

  const pay = () => {
    if (!selected) return;
    setFeedback(null);
    purchase.mutate(
      { packageId: selected.id },
      {
        onSuccess: ({ checkoutUrl }) => {
          if (checkoutUrl) goToCheckout(checkoutUrl);
          else setFeedback({ tone: 'default', text: 'Esa compra ya se cerró. Revisá el historial.' });
        },
        onError: (err) => setFeedback({ tone: 'error', text: purchaseErrorMessage(err) }),
      }
    );
  };

  return (
    <SettingsCell title="Puntos" wide>
      {wallet.isPending ? (
        <Skeleton lines={1} label="Cargando saldo" />
      ) : (
        <p className={styles.points}>
          {formatPoints(wallet.data?.balance ?? 0)}
          <span className={styles.pointsUnit}> puntos</span>
        </p>
      )}
      <p className={styles.note}>/ Para mejoras de servidor: cada una cuesta 500 puntos.</p>

      {packages.isError ? (
        <Feedback tone="error">/ No se pudieron cargar los paquetes.</Feedback>
      ) : (
        <ul className={styles.packs} aria-label="Paquetes de puntos">
          {(packages.data ?? []).map((pack) => (
            <li key={pack.id}>
              <span>
                <strong>{formatPoints(pack.points)}</strong> puntos
              </span>
              <span className={styles.packAction}>
                {formatPrice(pack.priceCents, pack.currency)}{' '}
                <ActionLink onPress={() => choose(pack)} disabled={purchase.isPending}>
                  {selected?.id === pack.id ? 'elegido' : 'comprar'}
                </ActionLink>
              </span>
            </li>
          ))}
        </ul>
      )}

      {selected && (
        <div className={styles.form} role="group" aria-label="Pagar paquete de puntos">
          <p className={styles.planTitle}>
            {formatPoints(selected.points)} puntos · {formatPrice(selected.priceCents, selected.currency)}/
          </p>
          <p className={styles.note}>
            / Se paga en Mercado Pago, en pesos, con una cuenta de prueba: no se cobra dinero real.
          </p>
          <div className={styles.packAction}>
            <BlockButton onPress={pay} loading={purchase.isPending}>
              Pagar con Mercado Pago
            </BlockButton>
            <ActionLink onPress={() => setSelected(null)} disabled={purchase.isPending}>
              cancelar
            </ActionLink>
          </div>
        </div>
      )}
      {returned && <Feedback tone={returned.tone}>/ {returned.text}</Feedback>}
      {feedback && <Feedback tone={feedback.tone}>/ {feedback.text}</Feedback>}

      <p className={styles.planTitle}>historial/</p>
      {wallet.isError ? (
        <Feedback tone="error">/ No se pudo cargar el historial.</Feedback>
      ) : wallet.data && wallet.data.movements.length === 0 ? (
        <p className={styles.note}>/ Todavía no compraste puntos.</p>
      ) : (
        <ul className={styles.packs} aria-label="Historial de puntos">
          {(wallet.data?.movements ?? []).map((movement) => (
            <li key={movement.id}>
              <span>
                <strong>
                  {movement.amount > 0 ? '+' : '−'}
                  {formatPoints(Math.abs(movement.amount))}
                </strong>{' '}
                {MOVEMENT_LABEL[movement.kind]}
                {movement.priceCents != null && movement.currency && ` · ${formatPrice(movement.priceCents, movement.currency)}`}
              </span>
              <span className={styles.note}>{movementDate(movement.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </SettingsCell>
  );
}
