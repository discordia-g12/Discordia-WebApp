import React, { useState } from 'react'
import { View } from 'react-native'
import {
  boostErrorMessage,
  formatPoints,
  useBoostServer,
  useRemoveMyBoost,
  useServerBoostQuery,
  useWalletQuery,
  type ServerBoostInfo,
} from '@discordia/core'
import { makeStyles } from '../../../theme'
import { ActionLink, BlockButton, Text } from '../../../ui'
import { Feedback, SettingsCell } from '../SettingsScreen'

/** Avance hacia el próximo nivel (0 a 1), desde el umbral del nivel actual. */
function progress(info: ServerBoostInfo): number {
  if (info.nextLevel === null) return 1
  const next = info.levels.find(lvl => lvl.level === info.nextLevel)?.requiredBoosts ?? info.activeBoosts
  const current = info.levels.find(lvl => lvl.level === info.level)?.requiredBoosts ?? 0
  return next > current ? Math.min(1, (info.activeBoosts - current) / (next - current)) : 1
}

/**
 * MEJORAS (historias Usar puntos para boostear y Ver beneficios de servidor boosteado), como en la web: nivel,
 * progreso, boostear o retirar uno propio y los beneficios de cada nivel. Todo viene de Payments.
 */
export function BoostSection({ serverId }: { serverId: string }) {
  const styles = useStyles()
  const info = useServerBoostQuery(serverId)
  const wallet = useWalletQuery()
  const boost = useBoostServer(serverId)
  const remove = useRemoveMyBoost(serverId)
  const [message, setMessage] = useState<{ tone: 'default' | 'error'; text: string } | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)

  if (info.isPending) {
    return (
      <SettingsCell title="Nivel" index={0}>
        <Text variant="meta" tone="muted">
          / cargando…
        </Text>
      </SettingsCell>
    )
  }
  if (info.isError || !info.data) {
    return (
      <SettingsCell title="Nivel" index={0}>
        <Feedback tone="error">{boostErrorMessage(info.error)}</Feedback>
        <ActionLink onPress={() => void info.refetch()}>reintentar</ActionLink>
      </SettingsCell>
    )
  }

  const data = info.data
  const balance = wallet.data?.balance

  const onBoost = () => {
    setMessage(null)
    boost.mutate(undefined, {
      onSuccess: result =>
        setMessage({
          tone: 'default',
          text:
            result.server.level > data.level
              ? `¡El servidor subió al nivel ${result.server.level}! Te quedan ${formatPoints(result.balance)} puntos.`
              : `Gracias por mejorar el servidor. Te quedan ${formatPoints(result.balance)} puntos.`,
        }),
      onError: err => setMessage({ tone: 'error', text: boostErrorMessage(err) }),
    })
  }

  const onRemove = () => {
    setMessage(null)
    remove.mutate(undefined, {
      onSuccess: result => {
        setConfirmRemove(false)
        setMessage({
          tone: 'default',
          text: result.server.level < data.level ? `Retiraste una mejora: el servidor bajó al nivel ${result.server.level}.` : 'Retiraste una mejora.',
        })
      },
      onError: err => {
        setConfirmRemove(false)
        setMessage({ tone: 'error', text: boostErrorMessage(err) })
      },
    })
  }

  return (
    <>
      <SettingsCell title="Nivel" index={0}>
        <Text variant="display">{String(data.level)}</Text>
        <Text variant="meta" tone="muted">
          {`nivel · ${data.activeBoosts} ${data.activeBoosts === 1 ? 'mejora' : 'mejoras'}`}
        </Text>
        <View
          style={styles.meter}
          accessibilityRole="progressbar"
          accessibilityLabel={data.nextLevel ? `Mejoras para el nivel ${data.nextLevel}` : 'Nivel máximo'}
          accessibilityValue={{ min: 0, max: 100, now: Math.round(progress(data) * 100) }}
        >
          <View style={[styles.meterFill, { width: `${progress(data) * 100}%` }]} />
        </View>
        <Text variant="meta" tone="muted">
          {data.nextLevel
            ? `/ faltan ${data.boostsToNextLevel} ${data.boostsToNextLevel === 1 ? 'mejora' : 'mejoras'} para el nivel ${data.nextLevel}.`
            : '/ el servidor está en el nivel máximo.'}
        </Text>
        <Text variant="meta" tone="muted">
          {`/ cada mejora cuesta ${formatPoints(data.boostCostPoints)} puntos${balance !== undefined ? ` · tenés ${formatPoints(balance)}` : ''}${data.myActiveBoosts > 0 ? ` · le diste ${data.myActiveBoosts}` : ''}.`}
        </Text>
        <View style={styles.actions}>
          <BlockButton onPress={onBoost} loading={boost.isPending}>
            {`Mejorar (${formatPoints(data.boostCostPoints)} puntos)`}
          </BlockButton>
          {data.myActiveBoosts > 0 && !confirmRemove && <ActionLink onPress={() => setConfirmRemove(true)}>retirar una mejora</ActionLink>}
        </View>
        {confirmRemove && (
          <View style={styles.confirm}>
            <Text variant="meta">/ ¿Retirar una de tus mejoras? Los puntos no se devuelven.</Text>
            <View style={styles.actions}>
              <ActionLink onPress={onRemove} disabled={remove.isPending}>
                {remove.isPending ? 'retirando' : 'retirar'}
              </ActionLink>
              <ActionLink onPress={() => setConfirmRemove(false)} disabled={remove.isPending}>
                cancelar
              </ActionLink>
            </View>
          </View>
        )}
        {message && <Feedback tone={message.tone}>{message.text}</Feedback>}
      </SettingsCell>

      <SettingsCell title="Ventajas" index={1}>
        {data.levels.map(lvl => (
          <View key={lvl.level} style={styles.level}>
            <Text variant="label" tone={lvl.unlocked ? 'default' : 'muted'}>
              {`Nivel ${lvl.level} / ${lvl.requiredBoosts} mejoras${lvl.unlocked ? ' · desbloqueado' : ''}`}
            </Text>
            {lvl.benefits.map(benefit => (
              <Text key={benefit.id} variant="bodySmall" tone={lvl.unlocked ? 'default' : 'muted'}>
                {`/ ${benefit.name}: ${benefit.description}${benefit.upcoming ? ' (próximamente)' : ''}`}
              </Text>
            ))}
          </View>
        ))}
      </SettingsCell>
    </>
  )
}

const useStyles = makeStyles(t => ({
  meter: { height: t.space[2], borderWidth: t.lines.hairline, borderColor: t.colors.lineStrong, overflow: 'hidden' },
  meterFill: { height: '100%', backgroundColor: t.colors.inverseBackground },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: t.space[4] },
  confirm: { gap: t.space[2] },
  level: { gap: t.space[1], marginBottom: t.space[3] },
}))
