/**
 * Payments: puntos, mejoras (boosts) de servidor y Premium. ADRs en docs/ de Payments-Monetization-Service.
 *
 *   GET  /api/v1/points/packages            paquetes a la venta
 *   POST /api/v1/points/purchases           comprar (con Idempotency-Key): devuelve el checkout de Mercado Pago
 *   GET  /api/v1/payments/{id}              estado de un pago (al volver de Mercado Pago)
 *   GET  /api/v1/points/wallet              saldo e historial
 *   GET  /api/v1/boosts/servers/{id}        nivel, beneficios y progreso de un servidor
 *   POST /api/v1/boosts/servers/{id}        boostear (con Idempotency-Key)
 *   DELETE /api/v1/boosts/{boostId}         retirar un boost propio (sin reembolso)
 *   GET  /api/v1/boosts/mine                mis boosts vigentes
 *   GET  /api/v1/payments/premium/plans                 planes de Premium
 *   GET  /api/v1/payments/premium/subscription          mi suscripción
 *   POST /api/v1/payments/premium/subscription          suscribirse (con Idempotency-Key): checkout de Mercado Pago
 *   DELETE /api/v1/payments/premium/subscription        cancelar (sigue hasta el fin del período)
 *   GET  /api/v1/payments/premium/users/{id}            si un usuario tiene Premium (insignia)
 */
import { api } from './client';
import { ApiError, NetworkError, TimeoutError } from './errors';
import { getApiMock } from './mock';

// ── Tipos ──

export interface PointPackage {
  id: string;
  points: number;
  priceCents: number;
  currency: string;
}

export type PurchaseStatus = 'pending' | 'completed' | 'failed' | 'refunded';

/** Un pago con Mercado Pago (ADR-012 de Payments): se paga en `checkoutUrl` y se consulta con getPayment. */
export interface Checkout {
  paymentId: string;
  status: PurchaseStatus;
  /** null si ese pago ya se cerró (un reintento con la misma Idempotency-Key). */
  checkoutUrl: string | null;
}

export interface Payment {
  id: string;
  kind: 'points' | 'premium' | 'premium_renewal';
  status: PurchaseStatus;
  productId: string;
  /** cc_rejected_..., not_charged, preapproval_cancelled... (solo si quedó `failed`). */
  failureReason: string | null;
  createdAt: string;
  completedAt: string | null;
}

export type MovementKind = 'purchase' | 'boost' | 'refund' | 'adjustment';

export interface PointMovement {
  id: string;
  kind: MovementKind;
  /** Positivo si suma, negativo si gasta. */
  amount: number;
  balanceAfter: number;
  packageId: string | null;
  priceCents: number | null;
  currency: string | null;
  serverBoostId: string | null;
  createdAt: string;
}

export interface Wallet {
  balance: number;
  movements: PointMovement[];
  /** Para la página siguiente; null si no hay más. */
  nextCursor: string | null;
}

export interface Boost {
  id: string;
  serverId: string;
  pointsSpent: number;
  createdAt: string;
  removedAt: string | null;
}

export interface BoostBenefit {
  /** Estable: emoji_slots_20, animated_icon, server_banner, attachments_25mb, vanity_url, boosted_badge. */
  id: string;
  name: string;
  description: string;
  /** El nivel que lo desbloquea. */
  level: number;
  /** Payments lo lista, pero todavía no se puede usar (no hay backend): los clientes lo muestran como próximamente. */
  upcoming: boolean;
}

/**
 * Beneficios que todavía no aplica ningún servicio. Hoy ninguno: los 20 emojis del nivel 1 ya los aplica
 * Server-Roles (emoji_slots). Si Payments suma un beneficio antes que su backend, va acá.
 */
export const UPCOMING_BOOST_BENEFITS: ReadonlySet<string> = new Set();

export interface BoostLevelInfo {
  level: number;
  requiredBoosts: number;
  unlocked: boolean;
  benefits: BoostBenefit[];
}

export interface ServerBoostInfo {
  serverId: string;
  activeBoosts: number;
  level: number;
  /** null en el nivel máximo. */
  nextLevel: number | null;
  boostsToNextLevel: number;
  myActiveBoosts: number;
  boostCostPoints: number;
  unlockedBenefits: BoostBenefit[];
  levels: BoostLevelInfo[];
}

export interface BoostResult {
  boost: Boost;
  server: { serverId: string; activeBoosts: number; level: number };
  balance: number;
}

export type PremiumPlanId = 'monthly' | 'yearly';

export interface PremiumPlan {
  /** premium_monthly, premium_yearly. */
  id: string;
  plan: PremiumPlanId;
  priceCents: number;
  currency: string;
  periodDays: number;
}

export interface PremiumSubscription {
  id: string;
  plan: PremiumPlanId;
  /** canceled: no se renueva, pero vale hasta `currentPeriodEnd`. past_due: se rechazó la renovación. */
  status: 'active' | 'past_due' | 'canceled' | 'expired';
  currentPeriodStart: string;
  /** Premium vale hasta acá (también si está cancelada). */
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
}

export interface UserPremium {
  premium: boolean;
  premiumUntil: string | null;
}

// ── Respuestas del backend (snake_case) ──

interface PackageRaw {
  id: string;
  points: number;
  price_cents: number;
  currency: string;
}

interface CheckoutRaw {
  payment_id: string;
  status: PurchaseStatus;
  checkout_url: string | null;
}

interface PaymentRaw {
  id: string;
  kind: Payment['kind'];
  status: PurchaseStatus;
  product_id: string;
  failure_reason: string | null;
  created_at: string;
  completed_at: string | null;
}

interface MovementRaw {
  id: string;
  kind: MovementKind;
  amount: number;
  balance_after: number;
  package_id: string | null;
  price_cents: number | null;
  currency: string | null;
  server_boost_id: string | null;
  created_at: string;
}

interface BoostRaw {
  id: string;
  server_id: string;
  points_spent: number;
  created_at: string;
  removed_at: string | null;
}

interface BenefitRaw {
  id: string;
  name: string;
  description: string;
  level: number;
}

interface ServerBoostInfoRaw {
  server_id: string;
  active_boosts: number;
  level: number;
  next_level: number | null;
  boosts_to_next_level: number;
  my_active_boosts: number;
  boost_cost_points: number;
  unlocked_benefits: BenefitRaw[];
  levels: { level: number; required_boosts: number; unlocked: boolean; benefits: BenefitRaw[] }[];
}

interface ServerStatusRaw {
  server_id: string;
  active_boosts: number;
  level: number;
}

interface PremiumPlanRaw {
  id: string;
  plan: PremiumPlanId;
  price_cents: number;
  currency: string;
  period_days: number;
}

interface SubscriptionRaw {
  id: string;
  plan: PremiumPlanId;
  status: PremiumSubscription['status'];
  current_period_start: string;
  current_period_end: string;
  cancel_at_period_end: boolean;
  canceled_at: string | null;
}

const mapSubscription = (raw: SubscriptionRaw): PremiumSubscription => ({
  id: raw.id,
  plan: raw.plan,
  status: raw.status,
  currentPeriodStart: raw.current_period_start,
  currentPeriodEnd: raw.current_period_end,
  cancelAtPeriodEnd: raw.cancel_at_period_end,
  canceledAt: raw.canceled_at,
});

const mapPackage = (raw: PackageRaw): PointPackage => ({
  id: raw.id,
  points: raw.points,
  priceCents: raw.price_cents,
  currency: raw.currency,
});

const mapCheckout = (raw: CheckoutRaw): Checkout => ({
  paymentId: raw.payment_id,
  status: raw.status,
  checkoutUrl: raw.checkout_url,
});

const mapMovement = (raw: MovementRaw): PointMovement => ({
  id: raw.id,
  kind: raw.kind,
  amount: raw.amount,
  balanceAfter: raw.balance_after,
  packageId: raw.package_id,
  priceCents: raw.price_cents,
  currency: raw.currency,
  serverBoostId: raw.server_boost_id,
  createdAt: raw.created_at,
});

const mapBoost = (raw: BoostRaw): Boost => ({
  id: raw.id,
  serverId: raw.server_id,
  pointsSpent: raw.points_spent,
  createdAt: raw.created_at,
  removedAt: raw.removed_at,
});

const mapBenefit = (raw: BenefitRaw): BoostBenefit => ({ ...raw, upcoming: UPCOMING_BOOST_BENEFITS.has(raw.id) });

const mapServerStatus = (raw: ServerStatusRaw) => ({
  serverId: raw.server_id,
  activeBoosts: raw.active_boosts,
  level: raw.level,
});

// ── Puntos ──

export async function getPointPackages(): Promise<PointPackage[]> {
  const data = await api.get<{ packages: PackageRaw[] }>('/api/v1/points/packages');
  return data.packages.map(mapPackage);
}

/** Empieza la compra: los puntos se acreditan cuando Mercado Pago confirma el pago (ver getPayment). */
export async function purchasePoints(input: { packageId: string }, idempotencyKey: string): Promise<Checkout> {
  const raw = await api.post<CheckoutRaw>('/api/v1/points/purchases', { package_id: input.packageId }, { idempotencyKey });
  return mapCheckout(raw);
}

/** Estado de un pago propio. Mientras está `pending`, Payments le pregunta a Mercado Pago antes de responder. */
export async function getPayment(paymentId: string): Promise<Payment> {
  const raw = await api.get<PaymentRaw>(`/api/v1/payments/${encodeURIComponent(paymentId)}`);
  return {
    id: raw.id,
    kind: raw.kind,
    status: raw.status,
    productId: raw.product_id,
    failureReason: raw.failure_reason,
    createdAt: raw.created_at,
    completedAt: raw.completed_at,
  };
}

export async function getWallet(params: { limit?: number; before?: string | null } = {}): Promise<Wallet> {
  const data = await api.get<{ balance: number; movements: MovementRaw[]; next_cursor: string | null }>(
    '/api/v1/points/wallet',
    { query: { limit: params.limit, before: params.before ?? undefined } }
  );
  return { balance: data.balance, movements: data.movements.map(mapMovement), nextCursor: data.next_cursor };
}

// ── Mejoras (boosts) ──

export async function getServerBoostInfo(serverId: string): Promise<ServerBoostInfo> {
  const raw = await api.get<ServerBoostInfoRaw>(`/api/v1/boosts/servers/${serverId}`);
  return {
    serverId: raw.server_id,
    activeBoosts: raw.active_boosts,
    level: raw.level,
    nextLevel: raw.next_level,
    boostsToNextLevel: raw.boosts_to_next_level,
    myActiveBoosts: raw.my_active_boosts,
    boostCostPoints: raw.boost_cost_points,
    unlockedBenefits: raw.unlocked_benefits.map(mapBenefit),
    levels: raw.levels.map((lvl) => ({
      level: lvl.level,
      requiredBoosts: lvl.required_boosts,
      unlocked: lvl.unlocked,
      benefits: lvl.benefits.map(mapBenefit),
    })),
  };
}

export async function boostServer(serverId: string, idempotencyKey: string): Promise<BoostResult> {
  const raw = await api.post<{ boost: BoostRaw; server: ServerStatusRaw; balance: number }>(
    `/api/v1/boosts/servers/${serverId}`,
    undefined,
    { idempotencyKey }
  );
  return { boost: mapBoost(raw.boost), server: mapServerStatus(raw.server), balance: raw.balance };
}

export async function removeBoost(boostId: string): Promise<{ boost: Boost; server: BoostResult['server'] }> {
  const raw = await api.delete<{ boost: BoostRaw; server: ServerStatusRaw }>(`/api/v1/boosts/${boostId}`);
  return { boost: mapBoost(raw.boost), server: mapServerStatus(raw.server) };
}

export async function getMyBoosts(serverId?: string): Promise<Boost[]> {
  const data = await api.get<{ boosts: BoostRaw[] }>('/api/v1/boosts/mine', { query: { server_id: serverId } });
  return data.boosts.map(mapBoost);
}

// ── Premium ──

const PREMIUM = '/api/v1/payments/premium';

export async function getPremiumPlans(): Promise<PremiumPlan[]> {
  const data = await api.get<{ plans: PremiumPlanRaw[] }>(`${PREMIUM}/plans`);
  return data.plans.map((raw) => ({
    id: raw.id,
    plan: raw.plan,
    priceCents: raw.price_cents,
    currency: raw.currency,
    periodDays: raw.period_days,
  }));
}

/** Mi suscripción vigente (cancelada incluida, mientras no venza), o null. */
export async function getMySubscription(): Promise<PremiumSubscription | null> {
  const data = await api.get<{ premium: boolean; subscription: SubscriptionRaw | null }>(`${PREMIUM}/subscription`);
  return data.subscription ? mapSubscription(data.subscription) : null;
}

/**
 * Empieza la suscripción: se autoriza en Mercado Pago con la cuenta de `payerEmail` (MP la rechaza si no es la
 * misma) y Premium se activa cuando MP la confirma (ver getPayment).
 */
export async function subscribePremium(
  input: { plan: PremiumPlanId; payerEmail: string },
  idempotencyKey: string
): Promise<Checkout> {
  const raw = await api.post<CheckoutRaw>(
    `${PREMIUM}/subscription`,
    { plan: input.plan, payer_email: input.payerEmail },
    { idempotencyKey }
  );
  return mapCheckout(raw);
}

/** Cancela la renovación: Premium sigue hasta el fin del período ya pago. */
export async function cancelPremium(): Promise<PremiumSubscription> {
  return mapSubscription(await api.delete<SubscriptionRaw>(`${PREMIUM}/subscription`));
}

/** Si un usuario tiene Premium, para la insignia de su perfil. */
export async function getUserPremium(userId: string): Promise<UserPremium> {
  const mock = getApiMock();
  if (mock?.getUserPremium) return mock.getUserPremium(userId);
  const data = await api.get<{ premium: boolean; premium_until: string | null }>(
    `${PREMIUM}/users/${encodeURIComponent(userId)}`
  );
  return { premium: data.premium, premiumUntil: data.premium_until };
}

// ── Idempotencia y textos ──

/** Clave nueva para un intento de compra o de boost (UUID). */
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * ¿El resultado del pedido quedó en duda? (se cortó la red, venció el tiempo o el servidor falló). Entonces el
 * reintento tiene que usar la MISMA Idempotency-Key: si el primero se cobró, no se cobra dos veces.
 */
export function isOutcomeUnknown(err: unknown): boolean {
  if (err instanceof NetworkError || err instanceof TimeoutError) return true;
  return err instanceof ApiError && err.status >= 500;
}

/** "USD 4,99". */
export function formatPrice(cents: number, currency: string): string {
  return `${currency} ${(cents / 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "1.500". */
export function formatPoints(points: number): string {
  return points.toLocaleString('es-AR');
}

const DECLINE_REASONS: Record<string, string> = {
  card_declined: 'la tarjeta fue rechazada',
  insufficient_funds: 'la tarjeta no tiene fondos suficientes',
  cc_rejected_insufficient_amount: 'la tarjeta no tiene fondos suficientes',
  not_charged: 'no se llegó a pagar a tiempo',
  preapproval_cancelled: 'se canceló la suscripción en Mercado Pago',
};

const declineReason = (reason: unknown) => DECLINE_REASONS[String(reason)] ?? 'el pago fue rechazado';

/**
 * Lo que se muestra de un pago de Mercado Pago al volver del checkout, mientras se confirma y cuando se cierra.
 * `tone: 'error'` si no se acreditó.
 */
export function checkoutResultMessage(payment: Payment): { tone: 'default' | 'error'; text: string } {
  const premium = payment.kind !== 'points';
  switch (payment.status) {
    case 'pending':
      return { tone: 'default', text: 'Esperando que Mercado Pago confirme el pago…' };
    case 'completed':
      return { tone: 'default', text: premium ? 'Premium activo.' : 'Se acreditaron los puntos.' };
    case 'refunded':
      return {
        tone: 'error',
        text: premium
          ? 'No pudimos activar Premium, así que devolvimos el pago.'
          : 'No pudimos acreditar los puntos, así que devolvimos el pago.',
      };
    default:
      return {
        tone: 'error',
        text: `${premium ? 'No se activó Premium' : 'No se acreditaron puntos'}: ${declineReason(payment.failureReason)}.`,
      };
  }
}

/** Mensaje para mostrar si una compra no se acreditó (CA 2 de Comprar puntos). */
/** 429 del gateway (límite por minuto): el pedido no llegó a Payments, así que no se cobró ni se gastó nada. */
const TOO_MANY_REQUESTS = 'Hiciste muchos pedidos seguidos. Esperá un minuto y probá de nuevo.';

export function purchaseErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'payment_declined': {
        return `No se acreditaron puntos: ${declineReason(err.extensions.reason)}.`;
      }
      case 'payment_pending':
        return 'No pudimos confirmar el pago. Si se cobró, los puntos se acreditan en unos minutos; si no, no se cobra nada.';
      case 'purchase_refunded':
        return 'No pudimos acreditar los puntos, así que devolvimos el pago. Probá de nuevo en un rato.';
      case 'purchase_in_progress':
        return 'Esa compra todavía se está procesando.';
      case 'unknown_package':
        return 'Ese paquete ya no está a la venta.';
      case 'payment_gateway_unavailable':
        return 'No pudimos iniciar el pago en Mercado Pago. No se cobró nada; probá de nuevo en un rato.';
      case 'validation_error':
        return 'Revisá los datos del pago.';
    }
  }
  if (err instanceof ApiError && err.status === 429) return TOO_MANY_REQUESTS;
  if (isOutcomeUnknown(err)) return 'No pudimos confirmar la compra. Probá de nuevo: no se cobra dos veces.';
  return 'No se pudo hacer la compra. Probá de nuevo.';
}

/** Mensaje para mostrar si no se pudo suscribir o cancelar Premium. */
export function premiumErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'payment_declined': {
        return `No se activó Premium: ${declineReason(err.extensions.reason)}.`;
      }
      case 'payment_pending':
        return 'No pudimos confirmar el pago. Si se cobró, Premium se activa en unos minutos; si no, no se cobra nada.';
      case 'purchase_refunded':
        return 'No pudimos activar Premium, así que devolvimos el pago. Probá de nuevo en un rato.';
      case 'purchase_in_progress':
        return 'Tu suscripción todavía se está procesando.';
      case 'already_premium':
        return 'Ya tenés Premium.';
      case 'not_premium':
        return 'No tenés una suscripción Premium activa.';
      case 'payment_gateway_unavailable':
        return 'No pudimos iniciar el pago en Mercado Pago. No se cobró nada; probá de nuevo en un rato.';
      case 'payer_email_required':
      case 'validation_error':
        return 'Revisá el mail de tu cuenta de Mercado Pago.';
    }
  }
  if (err instanceof ApiError && err.status === 429) return TOO_MANY_REQUESTS;
  if (isOutcomeUnknown(err)) return 'No pudimos confirmar la suscripción. Probá de nuevo: no se cobra dos veces.';
  return 'No se pudo completar. Probá de nuevo.';
}

/** Código de Chat para una reacción con un emoji animado o de otro servidor sin Premium. */
export const PREMIUM_REQUIRED_CODE = 'PREMIUM_REQUIRED';
export const PREMIUM_REQUIRED_MESSAGE = 'Los emojis animados y los de otros servidores son un beneficio de Premium.';

/** Mensaje para mostrar si no se pudo boostear o retirar (CA 2: incluye el saldo faltante). */
export function boostErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'insufficient_points': {
        const missing = Number(err.extensions.missing);
        return Number.isFinite(missing)
          ? `Te faltan ${formatPoints(missing)} puntos para boostear. Comprá más en Ajustes → Factura.`
          : 'No te alcanzan los puntos para boostear.';
      }
      case 'not_a_member':
        return 'Solo los miembros pueden boostear el servidor.';
      case 'server_not_found':
        return 'El servidor ya no existe.';
      case 'membership_unavailable':
        return 'No pudimos verificar que seas miembro. Probá de nuevo en un rato.';
      case 'boost_not_found':
        return 'Ese boost ya no está.';
      case 'boost_already_removed':
        return 'Ese boost ya lo retiraste.';
    }
  }
  if (err instanceof ApiError && err.status === 429) return TOO_MANY_REQUESTS;
  if (isOutcomeUnknown(err)) return 'No pudimos confirmar el boost. Probá de nuevo: no se cobra dos veces.';
  return 'No se pudo completar. Probá de nuevo.';
}
