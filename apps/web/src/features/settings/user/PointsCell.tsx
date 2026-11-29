import { useState, type FormEvent } from 'react';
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
import { ActionLink, BlockButton, Skeleton, UnderlineInput } from '../../../ui';
import { Feedback, SettingsCell } from '../SettingsScreen';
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
 * Puntos (historia Comprar puntos): saldo, paquetes e historial. El pago va por la pasarela simulada de Payments
 * (ADR-001 §2.5): no se cobra dinero real.
 */
export function PointsCell() {
  const packages = usePointPackagesQuery();
  const wallet = useWalletQuery(HISTORY_LIMIT);
  const purchase = usePurchasePoints();
  const [selected, setSelected] = useState<PointPackage | null>(null);
  const [cardNumber, setCardNumber] = useState('');
  const [feedback, setFeedback] = useState<{ tone: 'default' | 'error'; text: string } | null>(null);

  const choose = (pack: PointPackage) => {
    setSelected(pack);
    setFeedback(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    setFeedback(null);
    purchase.mutate(
      { packageId: selected.id, cardNumber },
      {
        onSuccess: ({ purchase: done, balance }) => {
          setFeedback({ tone: 'default', text: `Se acreditaron ${formatPoints(done.points)} puntos. Saldo: ${formatPoints(balance)}.` });
          setSelected(null);
          setCardNumber('');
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
        <form className={styles.form} onSubmit={submit} noValidate aria-label="Pagar paquete de puntos">
          <p className={styles.planTitle}>
            {formatPoints(selected.points)} puntos · {formatPrice(selected.priceCents, selected.currency)}/
          </p>
          <UnderlineInput
            label="número de tarjeta"
            inputMode="numeric"
            autoComplete="cc-number"
            placeholder="4242 4242 4242 4242"
            value={cardNumber}
            onChange={(e) => setCardNumber(e.target.value)}
          />
          <p className={styles.note}>
            / Pasarela de prueba: 4242 4242 4242 4242 se aprueba; 4000 0000 0000 0002 se rechaza. No se cobra dinero
            real.
          </p>
          <div className={styles.packAction}>
            <BlockButton type="submit" loading={purchase.isPending} disabled={cardNumber.replace(/\D/g, '').length < 12}>
              Pagar
            </BlockButton>
            <ActionLink onPress={() => setSelected(null)} disabled={purchase.isPending}>
              cancelar
            </ActionLink>
          </div>
        </form>
      )}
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
