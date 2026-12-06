import { useState, type FormEvent } from 'react';
import {
  formatPrice,
  premiumErrorMessage,
  useCancelPremium,
  useMySubscriptionQuery,
  usePremiumPlansQuery,
  useSubscribePremium,
  type PremiumPlanId,
  type PremiumSubscription,
} from '@discordia/core';
import { BlockButton, Skeleton, UnderlineInput } from '../../../ui';
import { Choice, Feedback, SettingsCell } from '../SettingsScreen';
import styles from './UserSettingsScreen.module.css';

// Lo que aplican Server-Roles y Chat (ADR-011 de Payments)
const PREMIUM_FEATURES = [
  'adjuntos de hasta 50 MB en cualquier servidor',
  'emojis animados en mensajes y reacciones',
  'emojis de cualquiera de tus servidores, en todos ellos',
  'insignia de Premium en tu perfil',
];

const PERIOD_LABEL: Record<PremiumPlanId, string> = { monthly: 'por mes', yearly: 'por año' };

function day(iso: string): string {
  return new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });
}

function statusLine(subscription: PremiumSubscription): string {
  const until = day(subscription.currentPeriodEnd);
  if (subscription.status === 'canceled') return `Cancelada: Premium sigue hasta el ${until} y no se renueva.`;
  if (subscription.status === 'past_due') return `No se pudo cobrar la renovación: Premium vence el ${until}.`;
  return `Se renueva el ${until}.`;
}

/**
 * Discordia Premium: alta, estado y cancelación. El cobro va por la pasarela simulada de Payments (ADR-010): no
 * se cobra dinero real. Cancelar no corta Premium: vale hasta el fin del período ya pago.
 */
export function PremiumCell() {
  const plans = usePremiumPlansQuery();
  const subscription = useMySubscriptionQuery();
  const subscribe = useSubscribePremium();
  const cancel = useCancelPremium();
  const [plan, setPlan] = useState<PremiumPlanId>('monthly');
  const [cardNumber, setCardNumber] = useState('');
  const [feedback, setFeedback] = useState<{ tone: 'default' | 'error'; text: string } | null>(null);

  const current = subscription.data ?? null;
  const selected = plans.data?.find((p) => p.plan === plan);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    subscribe.mutate(
      { plan, cardNumber },
      {
        onSuccess: (done) => {
          setFeedback({ tone: 'default', text: `Premium activo hasta el ${day(done.currentPeriodEnd)}.` });
          setCardNumber('');
        },
        onError: (err) => setFeedback({ tone: 'error', text: premiumErrorMessage(err) }),
      }
    );
  };

  const cancelRenewal = () => {
    if (!window.confirm('¿Cancelar Discordia Premium? Lo vas a tener hasta el fin del período ya pago.')) return;
    setFeedback(null);
    cancel.mutate(undefined, {
      onSuccess: (done) => setFeedback({ tone: 'default', text: `Cancelada. Premium sigue hasta el ${day(done.currentPeriodEnd)}.` }),
      onError: (err) => setFeedback({ tone: 'error', text: premiumErrorMessage(err) }),
    });
  };

  return (
    <SettingsCell title="Discordia Premium">
      <ul className={styles.features}>
        {PREMIUM_FEATURES.map((f) => (
          <li key={f}>/ {f}</li>
        ))}
      </ul>

      {subscription.isPending ? (
        <Skeleton lines={1} label="Cargando suscripción" />
      ) : subscription.isError ? (
        <Feedback tone="error">/ No se pudo cargar tu suscripción.</Feedback>
      ) : current ? (
        <div>
          <p className={styles.planTitle}>{current.status === 'active' ? 'suscripción activa/' : 'premium hasta el fin del período/'}</p>
          <p className={styles.note}>/ {statusLine(current)}</p>
          {current.status === 'active' && (
            <BlockButton tone="danger" onPress={cancelRenewal} loading={cancel.isPending}>
              Cancelar premium
            </BlockButton>
          )}
        </div>
      ) : plans.isError ? (
        <Feedback tone="error">/ No se pudieron cargar los planes.</Feedback>
      ) : (
        <form className={styles.form} onSubmit={submit} noValidate aria-label="Suscribirme a Premium">
          <p className={styles.planTitle}>plan gratis/</p>
          <Choice
            label="Ciclo de facturación"
            options={[
              { value: 'monthly', label: 'mensual' },
              { value: 'yearly', label: 'anual' },
            ]}
            value={plan}
            onChange={setPlan}
          />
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
            <BlockButton
              type="submit"
              loading={subscribe.isPending}
              disabled={!selected || cardNumber.replace(/\D/g, '').length < 12}
            >
              {selected ? `Suscribirme · ${formatPrice(selected.priceCents, selected.currency)} ${PERIOD_LABEL[plan]}` : 'Suscribirme'}
            </BlockButton>
          </div>
        </form>
      )}
      {feedback && <Feedback tone={feedback.tone}>/ {feedback.text}</Feedback>}
    </SettingsCell>
  );
}
