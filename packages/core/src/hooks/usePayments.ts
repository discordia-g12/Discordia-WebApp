import { useEffect, useMemo, useRef } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../auth/session';
import { getServerEmojis } from '../api/emojis';
import { usableCustomEmojis } from '../chat/customEmojis';
import type { CustomReactionEmoji } from '../chat/reactions';
import type { ServerEmoji } from '../types';
import { useServersQuery } from './useApi';
import {
  boostServer,
  cancelPremium,
  getMyBoosts,
  getMySubscription,
  getPayment,
  getPointPackages,
  getPremiumPlans,
  getServerBoostInfo,
  getUserPremium,
  getWallet,
  isOutcomeUnknown,
  newIdempotencyKey,
  purchasePoints,
  removeBoost,
  subscribePremium,
  type PremiumPlanId,
} from '../api/payments';

export const pointPackagesQueryKey = ['points', 'packages'] as const;
export const walletQueryKey = ['points', 'wallet'] as const;
export const serverBoostQueryKey = (serverId: string) => ['boosts', 'server', serverId] as const;
export const myBoostsQueryKey = (serverId: string) => ['boosts', 'mine', serverId] as const;
export const premiumPlansQueryKey = ['premium', 'plans'] as const;
export const mySubscriptionQueryKey = ['premium', 'subscription'] as const;
export const userPremiumQueryKey = (userId: string) => ['premium', 'user', userId] as const;

/**
 * Idempotency-Key por intento (ADR-001 de Payments §2.4). Si el intento anterior quedó en duda (sin red, 5xx) y
 * se repite el MISMO pedido, se reusa la clave: si el primero se cobró, Payments devuelve ese resultado en vez de
 * cobrar de nuevo. Con un resultado definitivo (éxito o error 4xx), el próximo intento usa una clave nueva.
 */
function useIdempotencyKeys() {
  const pending = useRef<{ request: string; key: string } | null>(null);
  return {
    keyFor(request: string): string {
      if (pending.current?.request === request) return pending.current.key;
      const key = newIdempotencyKey();
      pending.current = { request, key };
      return key;
    },
    settle(error: unknown) {
      if (!error || !isOutcomeUnknown(error)) pending.current = null;
    },
  };
}

// ── Puntos ──

export function usePointPackagesQuery() {
  const status = useSession((s) => s.status);
  return useQuery({
    queryKey: pointPackagesQueryKey,
    queryFn: getPointPackages,
    enabled: status === 'authenticated',
    staleTime: 60 * 60_000, // el catálogo cambia con un deploy
  });
}

/** Saldo e historial (la primera página; `limit` movimientos). */
export function useWalletQuery(limit = 20) {
  const status = useSession((s) => s.status);
  return useQuery({
    queryKey: [...walletQueryKey, limit],
    queryFn: () => getWallet({ limit }),
    enabled: status === 'authenticated',
  });
}

/**
 * Comprar un paquete (Comprar puntos, CA 1 y CA 2): devuelve el checkout de Mercado Pago. Los puntos se acreditan
 * cuando MP confirma el pago: usePaymentStatus lo sigue y refresca el saldo.
 */
export function usePurchasePoints() {
  const keys = useIdempotencyKeys();
  return useMutation({
    mutationFn: (input: { packageId: string }) => purchasePoints(input, keys.keyFor(`points:${input.packageId}`)),
    onSettled: (_data, error) => keys.settle(error),
  });
}

export const paymentQueryKey = (paymentId: string) => ['payments', paymentId] as const;

/**
 * Sigue un pago de Mercado Pago (al volver del checkout) cada 2 s hasta que deje de estar `pending`. Al cerrarse,
 * refresca el saldo y Premium. `paymentId` null: no consulta.
 */
export function usePaymentStatus(paymentId: string | null) {
  const status = useSession((s) => s.status);
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: paymentQueryKey(paymentId ?? ''),
    queryFn: () => getPayment(paymentId as string),
    enabled: status === 'authenticated' && !!paymentId,
    refetchInterval: (q) => (q.state.data?.status === 'pending' ? 2000 : false),
  });
  const settled = query.data && query.data.status !== 'pending';
  useEffect(() => {
    if (!settled) return;
    queryClient.invalidateQueries({ queryKey: walletQueryKey });
    queryClient.invalidateQueries({ queryKey: ['premium'] });
  }, [settled, queryClient]);
  return query;
}

// ── Premium ──

export function usePremiumPlansQuery() {
  const status = useSession((s) => s.status);
  return useQuery({
    queryKey: premiumPlansQueryKey,
    queryFn: getPremiumPlans,
    enabled: status === 'authenticated',
    staleTime: 60 * 60_000, // el catálogo cambia con un deploy
  });
}

/** Mi suscripción vigente, o null. */
export function useMySubscriptionQuery() {
  const status = useSession((s) => s.status);
  return useQuery({
    queryKey: mySubscriptionQueryKey,
    queryFn: getMySubscription,
    enabled: status === 'authenticated',
  });
}

/** Si un usuario tiene Premium (insignia de su perfil). */
export function useUserPremiumQuery(userId: string | null | undefined) {
  const status = useSession((s) => s.status);
  return useQuery({
    queryKey: userPremiumQueryKey(userId ?? ''),
    queryFn: () => getUserPremium(userId as string),
    enabled: status === 'authenticated' && !!userId,
    staleTime: 5 * 60_000,
  });
}

/** Suscribirse a Premium: devuelve el checkout de Mercado Pago. Premium se activa cuando MP lo confirma. */
export function useSubscribePremium() {
  const keys = useIdempotencyKeys();
  return useMutation({
    mutationFn: (input: { plan: PremiumPlanId; payerEmail: string }) =>
      subscribePremium(input, keys.keyFor(`premium:${input.plan}:${input.payerEmail}`)),
    onSettled: (_data, error) => keys.settle(error),
  });
}

/** Cancelar Premium (Cancelar Premium, CA 1): no se renueva, pero sigue hasta el fin del período. */
export function useCancelPremium() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: cancelPremium,
    onSettled: () => queryClient.invalidateQueries({ queryKey: mySubscriptionQueryKey }),
  });
}

// ── Mejoras (boosts) ──

/** Nivel, beneficios y progreso del servidor (Ver beneficios de servidor boosteado). Solo para miembros. */
export function useServerBoostQuery(serverId: string | null | undefined) {
  const status = useSession((s) => s.status);
  return useQuery({
    queryKey: serverBoostQueryKey(serverId ?? ''),
    queryFn: () => getServerBoostInfo(serverId!),
    enabled: status === 'authenticated' && !!serverId,
  });
}

/** Lo que cambia al boostear o retirar: el servidor (nivel), mis boosts, el saldo y la lista de servidores. */
function invalidateBoosts(queryClient: ReturnType<typeof useQueryClient>, serverId: string) {
  queryClient.invalidateQueries({ queryKey: serverBoostQueryKey(serverId) });
  queryClient.invalidateQueries({ queryKey: myBoostsQueryKey(serverId) });
  queryClient.invalidateQueries({ queryKey: walletQueryKey });
  // El nivel nuevo llega a la lista de servidores por server.updated; esto lo adelanta si el evento tarda
  queryClient.invalidateQueries({ queryKey: ['servers'] });
}

/** Boostear (500 puntos). Saldo insuficiente: ApiError con code insufficient_points y `missing`. */
export function useBoostServer(serverId: string) {
  const queryClient = useQueryClient();
  const keys = useIdempotencyKeys();
  return useMutation({
    mutationFn: () => boostServer(serverId, keys.keyFor(`boost:${serverId}`)),
    onSettled: (_data, error) => {
      keys.settle(error);
      invalidateBoosts(queryClient, serverId);
    },
  });
}

/** Retira uno de mis boosts del servidor (el más reciente), sin reembolso. */
export function useRemoveMyBoost(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const [latest] = await getMyBoosts(serverId);
      if (!latest) throw new Error('No tenés boosts en este servidor.');
      return removeBoost(latest.id);
    },
    onSettled: () => invalidateBoosts(queryClient, serverId),
  });
}

export interface ServerEmojiGroup {
  serverId: string;
  serverName?: string;
  emojis: ServerEmoji[];
}

/**
 * Los emojis personalizados para escribir o reaccionar en un canal de `serverId` (null: no se piden). Sin Premium,
 * el grupo del servidor del canal; con Premium, también uno por cada otro servidor del que es miembro. `usable` son
 * los que Server-Roles acepta (isEmojiLocked dice cuáles mostrar bloqueados). Comparte caché con useServerEmojisQuery.
 */
export function useUsableServerEmojis(serverId: string | null): {
  premium: boolean;
  groups: ServerEmojiGroup[];
  usable: CustomReactionEmoji[];
} {
  const status = useSession((s) => s.status);
  // La suscripción vigente (cancelada incluida, hasta que vence) es tener Premium
  const premium = Boolean(useMySubscriptionQuery().data);
  const servers = useServersQuery().data;
  const ids = useMemo(
    () =>
      serverId
        ? [serverId, ...(premium ? (servers ?? []).map((server) => server.id).filter((id) => id !== serverId) : [])]
        : [],
    [serverId, premium, servers]
  );
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['server-emojis', id],
      queryFn: () => getServerEmojis(id),
      enabled: status === 'authenticated',
    })),
  });
  // useQueries devuelve un arreglo nuevo en cada render: se recalcula solo cuando cambian los datos
  const dataKey = results.map((result) => result.dataUpdatedAt).join();
  return useMemo(() => {
    const groups = ids.map((id, index) => ({
      serverId: id,
      serverName: servers?.find((server) => server.id === id)?.name,
      emojis: results[index]?.data?.emojis ?? [],
    }));
    return { premium, groups, usable: usableCustomEmojis(groups, premium) };
  }, [dataKey, ids, premium, servers]); // eslint-disable-line react-hooks/exhaustive-deps
}
