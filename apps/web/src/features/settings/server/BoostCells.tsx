import { useState } from 'react';
import {
  boostErrorMessage,
  formatPoints,
  useBoostServer,
  useRemoveMyBoost,
  useServerBoostQuery,
  useWalletQuery,
  type ServerBoostInfo,
} from '@discordia/core';
import { ActionLink, BlockButton, Skeleton } from '../../../ui';
import { Feedback, SettingsCell } from '../SettingsScreen';
import styles from './ServerSettingsScreen.module.css';

type Message = { tone: 'default' | 'error'; text: string };

/** Avance hacia el próximo nivel (0 a 1): desde el umbral del nivel actual hasta el del siguiente. */
function progress(info: ServerBoostInfo): number {
  if (info.nextLevel === null) return 1;
  const next = info.levels.find((lvl) => lvl.level === info.nextLevel)?.requiredBoosts ?? info.activeBoosts;
  const current = info.levels.find((lvl) => lvl.level === info.level)?.requiredBoosts ?? 0;
  return next > current ? (info.activeBoosts - current) / (next - current) : 1;
}

/**
 * Mejoras del servidor (historias Usar puntos para boostear y Ver beneficios de servidor boosteado): nivel,
 * progreso al siguiente, boostear y retirar uno propio, y los beneficios de cada nivel. Todo viene de Payments.
 */
export function BoostCells({ serverId }: { serverId: string }) {
  const info = useServerBoostQuery(serverId);
  const wallet = useWalletQuery();
  const boost = useBoostServer(serverId);
  const remove = useRemoveMyBoost(serverId);
  const [message, setMessage] = useState<Message | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  if (info.isPending) {
    return (
      <SettingsCell title="Nivel" wide>
        <Skeleton lines={3} label="Cargando las mejoras del servidor" />
      </SettingsCell>
    );
  }
  if (info.isError || !info.data) {
    return (
      <SettingsCell title="Nivel" wide>
        <Feedback tone="error">/ {boostErrorMessage(info.error)}</Feedback>
        <ActionLink onPress={() => void info.refetch()}>reintentar</ActionLink>
      </SettingsCell>
    );
  }

  const data = info.data;
  const balance = wallet.data?.balance;

  const onBoost = () => {
    setMessage(null);
    boost.mutate(undefined, {
      onSuccess: (result) => {
        const leveledUp = result.server.level > data.level;
        setMessage({
          tone: 'default',
          text: leveledUp
            ? `¡El servidor subió al nivel ${result.server.level}! Te quedan ${formatPoints(result.balance)} puntos.`
            : `Gracias por mejorar el servidor. Te quedan ${formatPoints(result.balance)} puntos.`,
        });
      },
      onError: (err) => setMessage({ tone: 'error', text: boostErrorMessage(err) }),
    });
  };

  const onRemove = () => {
    setMessage(null);
    remove.mutate(undefined, {
      onSuccess: (result) => {
        setConfirmRemove(false);
        setMessage({
          tone: 'default',
          text:
            result.server.level < data.level
              ? `Retiraste una mejora: el servidor bajó al nivel ${result.server.level}.`
              : 'Retiraste una mejora.',
        });
      },
      onError: (err) => {
        setConfirmRemove(false);
        setMessage({ tone: 'error', text: boostErrorMessage(err) });
      },
    });
  };

  return (
    <>
      <SettingsCell title="Nivel" wide>
        <p className={styles.bigNumber}>
          {data.level}
          <span className={styles.bigUnit}>
            {' '}
            nivel · {data.activeBoosts} {data.activeBoosts === 1 ? 'mejora' : 'mejoras'}
          </span>
        </p>
        <div
          className={styles.meter}
          role="meter"
          aria-label={data.nextLevel ? `Mejoras para el nivel ${data.nextLevel}` : 'Nivel máximo'}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress(data) * 100)}
        >
          <span className={styles.meterFill} style={{ transform: `scaleX(${Math.min(1, progress(data))})` }} />
        </div>
        <p className={styles.meta}>
          /{' '}
          {data.nextLevel
            ? `faltan ${data.boostsToNextLevel} ${data.boostsToNextLevel === 1 ? 'mejora' : 'mejoras'} para el nivel ${data.nextLevel}.`
            : 'el servidor está en el nivel máximo.'}
        </p>
        <p className={styles.meta}>
          / cada mejora cuesta {formatPoints(data.boostCostPoints)} puntos
          {balance !== undefined && ` · tenés ${formatPoints(balance)}`}
          {data.myActiveBoosts > 0 && ` · le diste ${data.myActiveBoosts}`}.
        </p>
        <span className={styles.links}>
          <BlockButton onPress={onBoost} loading={boost.isPending}>
            {`Mejorar (${formatPoints(data.boostCostPoints)} puntos)`}
          </BlockButton>
          {data.myActiveBoosts > 0 && !confirmRemove && (
            <ActionLink onPress={() => setConfirmRemove(true)}>retirar una mejora</ActionLink>
          )}
        </span>
        {confirmRemove && (
          <p className={styles.meta}>
            / ¿Retirar una de tus mejoras? Los puntos no se devuelven.{' '}
            <ActionLink onPress={onRemove} disabled={remove.isPending}>
              {remove.isPending ? 'retirando' : 'retirar'}
            </ActionLink>{' '}
            <ActionLink onPress={() => setConfirmRemove(false)} disabled={remove.isPending}>
              cancelar
            </ActionLink>
          </p>
        )}
        {message && <Feedback tone={message.tone}>/ {message.text}</Feedback>}
      </SettingsCell>

      <SettingsCell title="Ventajas" wide>
        {data.levels.map((lvl) => (
          <div key={lvl.level} className={lvl.unlocked ? undefined : styles.locked}>
            <p className={styles.fieldLabel}>
              Nivel {lvl.level} / {lvl.requiredBoosts} mejoras {lvl.unlocked && '· desbloqueado'}
            </p>
            <ul className={styles.perks}>
              {lvl.benefits.map((benefit) => (
                <li key={benefit.id}>
                  / <strong>{benefit.name}</strong>: {benefit.description}
                  {benefit.upcoming && <span className={styles.meta}> (próximamente)</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </SettingsCell>
    </>
  );
}
