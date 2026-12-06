import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { configureClient, setApiMock, useSession } from '@discordia/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UserSettingsScreen } from '../user/UserSettingsScreen';
import type { User } from '../../../types';
import { DEFAULT_PREFERENCES, usePreferences } from '../../../app/preferences';

const user = { id: 'me', username: 'mar', displayName: 'Mar', status: 'online', bio: '' } as unknown as User;

const renderSettings = (props: Partial<Parameters<typeof UserSettingsScreen>[0]> = {}) => {
  const handlers = { onClose: vi.fn(), onUpdateUser: vi.fn(), onLogout: vi.fn() };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <UserSettingsScreen currentUser={user} {...handlers} {...props} />
    </QueryClientProvider>,
  );
  return handlers;
};

describe('UserSettingsScreen (rediseño)', () => {
  afterEach(() => {
    localStorage.removeItem('discordia_theme');
    localStorage.removeItem('discordia_preferences');
    usePreferences.setState(DEFAULT_PREFERENCES);
    delete document.documentElement.dataset.theme;
    vi.restoreAllMocks();
  });

  it('abre en CUENTA con su índice y cambia de sección con el menú gigante', () => {
    renderSettings();

    expect(screen.getByRole('button', { name: 'Cuenta' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('•Contraseña y seguridad')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Voz' }));
    expect(screen.getByRole('region', { name: 'Voz' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Prueba de micrófono' })).toBeTruthy();
  });

  it('guarda el perfil con el nombre y el estado elegidos', () => {
    const { onUpdateUser } = renderSettings();

    fireEvent.change(screen.getByLabelText('nombre visible'), { target: { value: 'Mar M.' } });
    fireEvent.click(screen.getByRole('radio', { name: 'No molestar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar /' }));

    expect(onUpdateUser).toHaveBeenCalledWith(expect.objectContaining({ displayName: 'Mar M.', status: 'dnd' }));
    // Sin "guardado/" inmediato: lo confirma el aviso de la app cuando responde el backend
    expect(screen.queryByText('guardado/')).toBeNull();
  });

  it('lo que no se guarda en el servidor queda deshabilitado con "próximamente"', () => {
    renderSettings();

    const password = screen.getByRole('region', { name: 'Contraseña y seguridad' });
    expect(within(password).getByText('próximamente')).toBeTruthy();
    // Deshabilitados por el fieldset (la propiedad .disabled de cada control no lo refleja; :disabled sí)
    expect(within(password).getByRole('button', { name: 'Actualizar contraseña /' }).matches(':disabled')).toBe(true);
    expect(within(password).getByLabelText('contraseña actual').matches(':disabled')).toBe(true);
  });

  describe('FACTURA → Premium y Puntos (Payments)', () => {
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
      });
    let balance = 0;
    let purchaseResponse: () => Response;
    let fetchMock: ReturnType<typeof vi.fn>;
    const sub = (status: string) => ({
      id: 'sub1',
      plan: 'yearly',
      status,
      current_period_start: '2026-12-05T12:00:00Z',
      current_period_end: '2027-12-05T12:00:00Z',
      cancel_at_period_end: status === 'canceled',
      canceled_at: status === 'canceled' ? '2026-12-06T12:00:00Z' : null,
    });
    let subscription: ReturnType<typeof sub> | null;
    let subscribeResponse: () => Response;

    beforeEach(() => {
      balance = 0;
      subscription = null;
      subscribeResponse = () => {
        subscription = sub('active');
        return json(subscription, 201);
      };
      purchaseResponse = () => {
        balance += 500;
        return json(
          {
            purchase: {
              id: 'p1',
              status: 'completed',
              package_id: 'points_500',
              points: 500,
              price_cents: 499,
              currency: 'USD',
              created_at: '2026-11-29T12:00:00Z',
              completed_at: '2026-11-29T12:00:01Z',
            },
            balance,
          },
          201
        );
      };
      fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/points/packages')) {
          return json({ packages: [{ id: 'points_500', points: 500, price_cents: 499, currency: 'USD' }] });
        }
        if (url.includes('/points/purchases') && init?.method === 'POST') return purchaseResponse();
        if (url.includes('/points/wallet')) return json({ balance, movements: [], next_cursor: null });
        if (url.includes('/premium/plans')) {
          return json({
            plans: [
              { id: 'premium_monthly', plan: 'monthly', price_cents: 999, currency: 'USD', period_days: 30 },
              { id: 'premium_yearly', plan: 'yearly', price_cents: 9999, currency: 'USD', period_days: 365 },
            ],
          });
        }
        if (url.includes('/premium/subscription')) {
          if (init?.method === 'POST') return subscribeResponse();
          if (init?.method === 'DELETE') {
            subscription = sub('canceled');
            return json(subscription);
          }
          return json({ premium: subscription !== null, subscription });
        }
        return json({});
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      configureClient({ baseUrl: 'http://localhost:8000', getToken: async () => 'tok', onAuthFailure: vi.fn(), timeoutMs: 1000 });
      useSession.setState({ status: 'authenticated' });
    });

    afterEach(() => useSession.setState({ status: 'bootstrapping' }));

    async function buy() {
      renderSettings();
      fireEvent.click(screen.getByRole('button', { name: 'Factura' }));
      const points = within(screen.getByRole('region', { name: 'Puntos' }));
      fireEvent.click(await points.findByRole('button', { name: '_comprar' }));
      fireEvent.change(points.getByLabelText('número de tarjeta'), { target: { value: '4242 4242 4242 4242' } });
      fireEvent.click(points.getByRole('button', { name: 'Pagar /' }));
      return points;
    }

    it('compra un paquete: acredita los puntos y manda Idempotency-Key', async () => {
      const points = await buy();

      expect(await points.findByText(/Se acreditaron 500 puntos/)).toBeTruthy();
      const [, init] = fetchMock.mock.calls.find(([url, req]) => String(url).includes('/points/purchases') && req?.method === 'POST')!;
      expect(new Headers(init?.headers).get('Idempotency-Key')).toBeTruthy();
      expect(JSON.parse(String(init?.body))).toEqual({ package_id: 'points_500', card_number: '4242 4242 4242 4242' });
    });

    it('un pago rechazado no acredita e informa el motivo', async () => {
      purchaseResponse = () =>
        json({ type: 'about:blank', title: 'Payment Required', status: 402, code: 'payment_declined', reason: 'card_declined' }, 402);

      const points = await buy();

      expect(await points.findByText(/No se acreditaron puntos: la tarjeta fue rechazada/)).toBeTruthy();
    });

    async function subscribeYearly() {
      renderSettings();
      fireEvent.click(screen.getByRole('button', { name: 'Factura' }));
      const premium = within(screen.getByRole('region', { name: 'Discordia Premium' }));
      fireEvent.click(await premium.findByRole('radio', { name: 'anual' }));
      fireEvent.change(premium.getByLabelText('número de tarjeta'), { target: { value: '4242 4242 4242 4242' } });
      fireEvent.click(await premium.findByRole('button', { name: /Suscribirme · .*99,99 por año/ }));
      return premium;
    }

    it('se suscribe al plan anual con Idempotency-Key y muestra la suscripción activa', async () => {
      const premium = await subscribeYearly();

      expect(await premium.findByText(/Premium activo hasta el/)).toBeTruthy();
      expect(await premium.findByText('suscripción activa/')).toBeTruthy();
      const [, init] = fetchMock.mock.calls.find(([url, req]) => String(url).includes('/premium/subscription') && req?.method === 'POST')!;
      expect(new Headers(init?.headers).get('Idempotency-Key')).toBeTruthy();
      expect(JSON.parse(String(init?.body))).toEqual({ plan: 'yearly', card_number: '4242 4242 4242 4242' });
    });

    it('una tarjeta rechazada no activa Premium e informa el motivo', async () => {
      subscribeResponse = () =>
        json({ type: 'about:blank', title: 'Payment Required', status: 402, code: 'payment_declined', reason: 'card_declined' }, 402);

      const premium = await subscribeYearly();

      expect(await premium.findByText(/No se activó Premium: la tarjeta fue rechazada/)).toBeTruthy();
      expect(premium.queryByText('suscripción activa/')).toBeNull();
    });

    it('cancelar pide confirmación y Premium sigue hasta el fin del período', async () => {
      subscription = sub('active');
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      renderSettings();
      fireEvent.click(screen.getByRole('button', { name: 'Factura' }));
      const premium = within(screen.getByRole('region', { name: 'Discordia Premium' }));

      fireEvent.click(await premium.findByRole('button', { name: 'Cancelar premium /' }));

      expect(await premium.findByText(/Cancelada: Premium sigue hasta el/)).toBeTruthy();
      expect(premium.queryByRole('button', { name: 'Cancelar premium /' })).toBeNull();
      expect(fetchMock.mock.calls.some(([url, req]) => String(url).includes('/premium/subscription') && req?.method === 'DELETE')).toBe(true);
    });
  });

  it('EXPERIENCIA cambia el tema de la app y lo recuerda', () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Experiencia' }));

    fireEvent.click(screen.getByRole('radio', { name: 'Oscuro' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('discordia_theme')).toBe('dark');

    fireEvent.click(screen.getByRole('radio', { name: 'Claro' }));
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it('NOTIFICACIÓN: los interruptores se guardan en este navegador', () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Notificación' }));

    const sounds = screen.getByRole('switch', { name: 'Sonidos' });
    expect(sounds.getAttribute('aria-checked')).toBe('true');
    expect(sounds.matches(':disabled')).toBe(false);
    fireEvent.click(sounds);

    expect(screen.getByRole('switch', { name: 'Sonidos' }).getAttribute('aria-checked')).toBe('false');
    expect(JSON.parse(localStorage.getItem('discordia_preferences') ?? '{}').sounds).toBe(false);
    expect(within(screen.getByRole('region', { name: 'Notificaciones de la app' })).queryByText('próximamente')).toBeNull();
  });

  it('NOTIFICACIÓN: sin avisos del sistema en el navegador, el de escritorio queda apagado y explica por qué', () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Notificación' }));

    const desktop = screen.getByRole('switch', { name: 'Notificaciones de escritorio' });
    expect(desktop.getAttribute('aria-checked')).toBe('false');
    expect(desktop.matches(':disabled')).toBe(true);
    expect(screen.getByText(/no muestra avisos del sistema/)).toBeTruthy();
  });

  it('EXPERIENCIA: el modo compacto y el tamaño de letra se guardan y se aplican', () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Experiencia' }));

    fireEvent.click(screen.getByRole('radio', { name: 'compacto' }));
    expect(usePreferences.getState().messageMode).toBe('compact');

    fireEvent.change(screen.getByLabelText(/tamaño del chat/), { target: { value: '18' } });
    expect(usePreferences.getState().chatFontSize).toBe(18);
    expect(JSON.parse(localStorage.getItem('discordia_preferences') ?? '{}')).toMatchObject({ messageMode: 'compact', chatFontSize: 18 });
  });

  it('VOZ: sin acceso a los dispositivos del navegador, queda "El del sistema"', () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Voz' }));

    const mic = screen.getByLabelText('micrófono') as HTMLSelectElement;
    expect(mic.value).toBe('default');
    expect(within(mic).getByRole('option', { name: 'El del sistema' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Entrada' })).queryByText('próximamente')).toBeNull();
  });

  it('NOTIFICACIÓN: sin Web Push en el navegador, el interruptor de push queda apagado y explica por qué', () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Notificación' }));

    const push = screen.getByRole('switch', { name: 'Notificaciones push' });
    expect(push.getAttribute('aria-checked')).toBe('false');
    expect(push.matches(':disabled')).toBe(true);
    expect(screen.getByText(/pantalla de inicio/)).toBeTruthy();
  });

  it('el buscador filtra el menú por lo que hay adentro de cada sección', () => {
    renderSettings();

    fireEvent.change(screen.getByLabelText('Buscar en ajustes'), { target: { value: 'puntos' } });
    const menu = screen.getByRole('navigation', { name: 'Ajustes de usuario' });
    expect(within(menu).getByRole('button', { name: 'Factura' })).toBeTruthy();
    expect(within(menu).queryByRole('button', { name: 'Voz' })).toBeNull();
  });

  it('se cierra con la × y con Escape; cerrar sesión pide confirmación', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { onClose, onLogout } = renderSettings();

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar ajustes de usuario' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it('desactivación de 2FA para usuario con contraseña pide contraseña actual', async () => {
    setApiMock({
      getMyProfile: vi.fn(),
      upsertMyProfile: vi.fn(),
      getUsersBulk: vi.fn(),
      requestPasswordReset: vi.fn(),
      getTwoFactorStatus: vi.fn().mockResolvedValue({ enabled: true, has_recovery_codes: true, remaining_recovery_codes: 8 }),
      disableTwoFactor: vi.fn().mockResolvedValue({ success: true }),
    });

    renderSettings({ currentUser: { id: 'auth0|123', username: 'mar', displayName: 'Mar', status: 'online', bio: '' } as unknown as User });

    await waitFor(() => {
      expect(screen.getByText('activada/')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: '_desactivar 2fa' }));

    const tfaSection = screen.getByRole('region', { name: 'Autenticación de dos factores' });
    expect(within(tfaSection).getByLabelText(/contraseña actual/i)).toBeTruthy();
    expect(within(tfaSection).queryByLabelText(/código de verificación o recuperación/i)).toBeNull();
  });

  it('desactivación de 2FA para usuario de Google OAuth pide código de verificación o recuperación sin contraseña', async () => {
    const disableTwoFactorMock = vi.fn().mockResolvedValue({ success: true });
    setApiMock({
      getMyProfile: vi.fn(),
      upsertMyProfile: vi.fn(),
      getUsersBulk: vi.fn(),
      requestPasswordReset: vi.fn(),
      getTwoFactorStatus: vi.fn().mockResolvedValue({ enabled: true, has_recovery_codes: true, remaining_recovery_codes: 8 }),
      disableTwoFactor: disableTwoFactorMock,
    });

    renderSettings({ currentUser: { id: 'google-oauth2|101677372773846085321', username: 'santi', displayName: 'Santi', status: 'online', bio: '' } as unknown as User });

    await waitFor(() => {
      expect(screen.getByText('activada/')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: '_desactivar 2fa' }));

    const tfaSection = screen.getByRole('region', { name: 'Autenticación de dos factores' });
    // No debe pedir contraseña en la sección de 2FA
    expect(within(tfaSection).queryByLabelText(/contraseña actual/i)).toBeNull();
    // Debe pedir código de verificación o recuperación
    const codeInput = within(tfaSection).getByLabelText(/código de verificación o recuperación/i);
    expect(codeInput).toBeTruthy();
    expect(within(tfaSection).getByText(/Al haber ingresado con Google tu cuenta no usa contraseña/i)).toBeTruthy();

    // Validar código vacío
    fireEvent.click(within(tfaSection).getByRole('button', { name: 'Confirmar desactivación /' }));
    expect(within(tfaSection).getByText(/Ingresá el código de verificación o de recuperación/i)).toBeTruthy();

    // Confirmar con código
    fireEvent.change(codeInput, { target: { value: '123456' } });
    fireEvent.click(within(tfaSection).getByRole('button', { name: 'Confirmar desactivación /' }));

    await waitFor(() => {
      expect(disableTwoFactorMock).toHaveBeenCalledWith('123456');
    });
  });
});
