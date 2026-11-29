import React, { useState } from 'react'
import { View } from 'react-native'
import {
  formatPoints,
  formatPrice,
  purchaseErrorMessage,
  usePointPackagesQuery,
  usePurchasePoints,
  useWalletQuery,
  type PointMovement,
  type PointPackage,
} from '@discordia/core'
import { makeStyles } from '../../../theme'
import { ActionLink, BlockButton, Text, UnderlineInput } from '../../../ui'
import { Feedback, SettingsCell } from '../SettingsScreen'

const HISTORY_LIMIT = 10

const MOVEMENT_LABEL: Record<PointMovement['kind'], string> = {
  purchase: 'compra',
  boost: 'mejora de servidor',
  refund: 'devolución',
  adjustment: 'ajuste',
}

function movementDate(iso: string): string {
  return new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' })
}

/**
 * FACTURA → puntos (historia Comprar puntos), como en la web: saldo, paquetes, pago con la pasarela de prueba de
 * Payments e historial. No se cobra dinero real.
 */
export function PointsSection() {
  const styles = useStyles()
  const packages = usePointPackagesQuery()
  const wallet = useWalletQuery(HISTORY_LIMIT)
  const purchase = usePurchasePoints()
  const [selected, setSelected] = useState<PointPackage | null>(null)
  const [cardNumber, setCardNumber] = useState('')
  const [feedback, setFeedback] = useState<{ tone: 'default' | 'error'; text: string } | null>(null)

  const pay = () => {
    if (!selected) return
    setFeedback(null)
    purchase.mutate(
      { packageId: selected.id, cardNumber },
      {
        onSuccess: ({ purchase: done, balance }) => {
          setFeedback({ tone: 'default', text: `Se acreditaron ${formatPoints(done.points)} puntos. Saldo: ${formatPoints(balance)}.` })
          setSelected(null)
          setCardNumber('')
        },
        onError: err => setFeedback({ tone: 'error', text: purchaseErrorMessage(err) }),
      }
    )
  }

  return (
    <>
      <SettingsCell title="Puntos" index={0}>
        <Text variant="display">{wallet.isPending ? '…' : formatPoints(wallet.data?.balance ?? 0)}</Text>
        <Text variant="meta" tone="muted">
          / puntos para mejoras de servidor: cada una cuesta 500.
        </Text>

        {packages.isError ? (
          <Feedback tone="error">No se pudieron cargar los paquetes.</Feedback>
        ) : (
          (packages.data ?? []).map(pack => (
            <View key={pack.id} style={styles.row}>
              <Text variant="bodySmall">
                <Text variant="bodySmall" bold>
                  {formatPoints(pack.points)}
                </Text>{' '}
                puntos · {formatPrice(pack.priceCents, pack.currency)}
              </Text>
              <ActionLink
                onPress={() => {
                  setSelected(pack)
                  setFeedback(null)
                }}
                disabled={purchase.isPending}
              >
                {selected?.id === pack.id ? 'elegido' : 'comprar'}
              </ActionLink>
            </View>
          ))
        )}

        {selected && (
          <View style={styles.form}>
            <Text variant="bodySmall" bold>
              {`${formatPoints(selected.points)} puntos · ${formatPrice(selected.priceCents, selected.currency)}/`}
            </Text>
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
            <View style={styles.actions}>
              <BlockButton onPress={pay} loading={purchase.isPending} disabled={cardNumber.replace(/\D/g, '').length < 12}>
                Pagar
              </BlockButton>
              <ActionLink onPress={() => setSelected(null)} disabled={purchase.isPending}>
                cancelar
              </ActionLink>
            </View>
          </View>
        )}
        {feedback && <Feedback tone={feedback.tone}>{feedback.text}</Feedback>}
      </SettingsCell>

      <SettingsCell title="Historial" index={1}>
        {wallet.isError ? (
          <Feedback tone="error">No se pudo cargar el historial.</Feedback>
        ) : wallet.data && wallet.data.movements.length === 0 ? (
          <Text variant="meta" tone="muted">
            / Todavía no compraste puntos.
          </Text>
        ) : (
          (wallet.data?.movements ?? []).map(movement => (
            <View key={movement.id} style={styles.row}>
              <Text variant="bodySmall">
                <Text variant="bodySmall" bold>
                  {`${movement.amount > 0 ? '+' : '−'}${formatPoints(Math.abs(movement.amount))}`}
                </Text>{' '}
                {MOVEMENT_LABEL[movement.kind]}
                {movement.priceCents != null && movement.currency ? ` · ${formatPrice(movement.priceCents, movement.currency)}` : ''}
              </Text>
              <Text variant="meta" tone="muted">
                {movementDate(movement.createdAt)}
              </Text>
            </View>
          ))
        )}
      </SettingsCell>
    </>
  )
}

const useStyles = makeStyles(t => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.space[3],
    paddingVertical: t.space[2],
    borderBottomWidth: t.lines.hairline,
    borderBottomColor: t.colors.line,
  },
  form: { gap: t.space[3] },
  actions: { flexDirection: 'row', alignItems: 'center', gap: t.space[4] },
}))
