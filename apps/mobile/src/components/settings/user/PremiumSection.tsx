import React, { useState } from 'react'
import { Linking, View } from 'react-native'
import {
  checkoutResultMessage,
  formatPrice,
  premiumErrorMessage,
  useCancelPremium,
  useMySubscriptionQuery,
  usePaymentStatus,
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
 * FACTURA → Discordia Premium, como en la web (PremiumCell): alta con una suscripción de Mercado Pago (se autoriza
 * en el navegador; mientras tanto se sigue el pago hasta que se activa), estado y cancelación. Cancelar no corta
 * Premium: vale hasta el fin del período ya pago. Cuentas de prueba de MP: no se cobra dinero real.
 */
export function PremiumSection() {
  const styles = useStyles()
  const plans = usePremiumPlansQuery()
  const subscription = useMySubscriptionQuery()
  const subscribe = useSubscribePremium()
  const cancel = useCancelPremium()
  const [plan, setPlan] = useState<PremiumPlanId>('monthly')
  const [payerEmail, setPayerEmail] = useState('')
  const [paymentId, setPaymentId] = useState<string | null>(null)
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null)
  const payment = usePaymentStatus(paymentId).data
  // Volvió de MP sin autorizar: el botón reabre esa suscripción en vez de crear otra (MP cobraría las dos)
  const awaiting = !!checkoutUrl && (payment?.status ?? 'pending') === 'pending'
  const [confirming, setConfirming] = useState(false)
  const [feedback, setFeedback] = useState<{ tone: 'default' | 'error'; text: string } | null>(null)
  const result = feedback ?? (payment ? checkoutResultMessage(payment) : null)

  const current = subscription.data ?? null
  const selected = plans.data?.find(p => p.plan === plan)

  const pay = () => {
    setFeedback(null)
    if (awaiting && checkoutUrl) {
      void Linking.openURL(checkoutUrl)
      return
    }
    subscribe.mutate(
      { plan, payerEmail: payerEmail.trim() },
      {
        onSuccess: ({ paymentId: id, checkoutUrl: url }) => {
          setPaymentId(id)
          setCheckoutUrl(url)
          if (url) void Linking.openURL(url)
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
            label="mail de tu cuenta de Mercado Pago"
            keyboardType="email-address"
            autoComplete="off"
            autoCapitalize="none"
            value={payerEmail}
            onChangeText={setPayerEmail}
          />
          <Text variant="meta" tone="muted">
            / Se autoriza en Mercado Pago, que cobra en pesos cada período. Cuenta de prueba: usá el mail del comprador de prueba de Mercado Pago (no el de Discordia); no se cobra dinero real.
          </Text>
          <BlockButton onPress={pay} loading={subscribe.isPending} disabled={!awaiting && (!selected || !payerEmail.includes('@'))}>
            {awaiting
              ? 'Continuar en Mercado Pago'
              : selected
                ? `Suscribirme · ${formatPrice(selected.priceCents, selected.currency)} ${PERIOD_LABEL[plan]}`
                : 'Suscribirme'}
          </BlockButton>
        </View>
      )}
      {result && <Feedback tone={result.tone}>{result.text}</Feedback>}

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
