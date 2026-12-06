import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../auth/session';
import {
  boostServer,
  cancelPremium,
  getMyBoosts,
  getMySubscription,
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

/** Comprar un paquete (Comprar puntos, CA 1 y CA 2). Al acreditarse, refresca el saldo y el historial. */
export function usePurchasePoints() {
  const queryClient = useQueryClient();
  const keys = useIdempotencyKeys();
  return useMutation({
    mutationFn: (input: { packageId: string; cardNumber: string }) =>
      purchasePoints(input, keys.keyFor(`${input.packageId}:${input.cardNumber.replace(/\D/g, '')}`)),
    onSettled: (_data, error) => {
      keys.settle(error);
      queryClient.invalidateQueries({ queryKey: walletQueryKey });
    },
  });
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

/** Suscribirse a Premium. Al terminar (bien o mal), refresca mi suscripción y mi insignia. */
export function useSubscribePremium() {
  const queryClient = useQueryClient();
  const keys = useIdempotencyKeys();
  return useMutation({
    mutationFn: (input: { plan: PremiumPlanId; cardNumber: string }) =>
      subscribePremium(input, keys.keyFor(`${input.plan}:${input.cardNumber.replace(/\D/g, '')}`)),
    onSettled: (_data, error) => {
      keys.settle(error);
      queryClient.invalidateQueries({ queryKey: ['premium'] });
    },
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
