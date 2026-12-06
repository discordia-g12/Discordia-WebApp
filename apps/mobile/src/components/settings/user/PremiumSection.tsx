import React, { useState } from 'react'
import { View } from 'react-native'
import {
  formatPrice,
  premiumErrorMessage,
  useCancelPremium,
  useMySubscriptionQuery,
  usePremiumPlansQuery,
  useSubscribePremium,
  type PremiumPlanId,
  type PremiumSubscription,
} from '@discordia/core'
import { makeStyles } from '../../../theme'
import { BlockButton, Choice, Skeleton, Text, UnderlineInput } from '../../../ui'
import ConfirmModal from '../../shared/ConfirmModal'
import { Feedback, SettingsCell } from '../SettingsScreen'

// Lo que aplican Server-Roles y Chat (ADR-011 de Payments)
const PREMIUM_FEATURES = [
  'adjuntos de hasta 50 MB en cualquier servidor',
  'emojis animados en mensajes y reacciones',
  'emojis de cualquiera de tus servidores, en todos ellos',
  'insignia de Premium en tu perfil',
]

const PERIOD_LABEL: Record<PremiumPlanId, string> = { monthly: 'por mes', yearly: 'por año' }

function day(iso: string): string {
  return new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' })
}

function statusLine(subscription: PremiumSubscription): string {
  const until = day(subscription.currentPeriodEnd)
  if (subscription.status === 'canceled') return `Cancelada: Premium sigue hasta el ${until} y no se renueva.`
  if (subscription.status === 'past_due') return `No se pudo cobrar la renovación: Premium vence el ${until}.`
  return `Se renueva el ${until}.`
}

/**
 * FACTURA → Discordia Premium, como en la web (PremiumCell): alta con la pasarela de prueba de Payments, estado y
 * cancelación. Cancelar no corta Premium: vale hasta el fin del período ya pago. No se cobra dinero real.
 */
export function PremiumSection() {
  const styles = useStyles()
  const plans = usePremiumPlansQuery()
  const subscription = useMySubscriptionQuery()
  const subscribe = useSubscribePremium()
  const cancel = useCancelPremium()
  const [plan, setPlan] = useState<PremiumPlanId>('monthly')
  const [cardNumber, setCardNumber] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [feedback, setFeedback] = useState<{ tone: 'default' | 'error'; text: string } | null>(null)

  const current = subscription.data ?? null
  const selected = plans.data?.find(p => p.plan === plan)

  const pay = () => {
    setFeedback(null)
    subscribe.mutate(
      { plan, cardNumber },
      {
        onSuccess: done => {
          setFeedback({ tone: 'default', text: `Premium activo hasta el ${day(done.currentPeriodEnd)}.` })
          setCardNumber('')
        },
        onError: err => setFeedback({ tone: 'error', text: premiumErrorMessage(err) }),
      }
    )
  }

  const cancelRenewal = async () => {
    setFeedback(null)
    try {
      const done = await cancel.mutateAsync()
      setFeedback({ tone: 'default', text: `Cancelada. Premium sigue hasta el ${day(done.currentPeriodEnd)}.` })
    } catch (err) {
      setFeedback({ tone: 'error', text: premiumErrorMessage(err) })
    } finally {
      setConfirming(false)
    }
  }

  return (
    <SettingsCell title="Discordia Premium" index={0}>
      {PREMIUM_FEATURES.map(feature => (
        <Text key={feature} variant="bodySmall">
          / {feature}
        </Text>
      ))}

      {subscription.isPending ? (
        <Skeleton lines={1} label="Cargando suscripción" />
      ) : subscription.isError ? (
        <Feedback tone="error">No se pudo cargar tu suscripción.</Feedback>
      ) : current ? (
        <View style={styles.form}>
          <Text variant="bodySmall" bold>
            {current.status === 'active' ? 'suscripción activa/' : 'premium hasta el fin del período/'}
          </Text>
          <Text variant="meta" tone="muted">
            / {statusLine(current)}
          </Text>
          {current.status === 'active' && (
            <BlockButton tone="danger" onPress={() => setConfirming(true)} loading={cancel.isPending}>
              Cancelar premium
            </BlockButton>
          )}
        </View>
      ) : plans.isError ? (
        <Feedback tone="error">No se pudieron cargar los planes.</Feedback>
      ) : (
        <View style={styles.form}>
          <Text variant="bodySmall" bold>
            plan gratis/
          </Text>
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
            keyboardType="number-pad"
            autoComplete="cc-number"
            placeholder="4242 4242 4242 4242"
            value={cardNumber}
            onChangeText={setCardNumber}
          />
          <Text variant="meta" tone="muted">
            / Pasarela de prueba: 4242 4242 4242 4242 se aprueba; 4000 0000 0000 0002 se rechaza. No se cobra dinero real.
          </Text>
          <BlockButton
            onPress={pay}
            loading={subscribe.isPending}
            disabled={!selected || cardNumber.replace(/\D/g, '').length < 12}
          >
            {selected ? `Suscribirme · ${formatPrice(selected.priceCents, selected.currency)} ${PERIOD_LABEL[plan]}` : 'Suscribirme'}
          </BlockButton>
        </View>
      )}
      {feedback && <Feedback tone={feedback.tone}>{feedback.text}</Feedback>}

      <ConfirmModal
        visible={confirming}
        title="Cancelar Premium"
        message="No se va a renovar. Lo vas a tener hasta el fin del período ya pago."
        confirmLabel="Cancelar premium"
        tone="danger"
        onCancel={() => setConfirming(false)}
        onConfirm={cancelRenewal}
      />
    </SettingsCell>
  )
}

const useStyles = makeStyles(t => ({
  form: { gap: t.space[3] },
}))
