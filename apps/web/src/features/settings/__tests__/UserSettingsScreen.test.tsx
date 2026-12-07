import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { ApiError, PROBLEM_TYPES, configureClient, setApiMock, useSession } from '@discordia/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UserSettingsScreen } from '../user/UserSettingsScreen';
import type { User } from '../../../types';
import { DEFAULT_PREFERENCES, usePreferences } from '../../../app/preferences';
import { goToCheckout } from '../user/checkoutReturn';

vi.mock('../user/checkoutReturn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../user/checkoutReturn')>()),
  goToCheckout: vi.fn(),
}));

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

  describe('Contraseña y seguridad', () => {
    const mockApi = (changePassword: (current: string, next: string) => Promise<void>) =>
      setApiMock({
        getMyProfile: vi.fn(),
        upsertMyProfile: vi.fn(),
        getUsersBulk: vi.fn(),
        requestPasswordReset: vi.fn(),
        changePassword,
      });

    const fillPasswords = (current: string, next: string, confirm: string) => {
      const region = screen.getByRole('region', { name: 'Contraseña y seguridad' });
      fireEvent.change(within(region).getByLabelText('contraseña actual'), { target: { value: current } });
      fireEvent.change(within(region).getByLabelText('contraseña nueva'), { target: { value: next } });
      fireEvent.change(within(region).getByLabelText('confirmar contraseña'), { target: { value: confirm } });
      return region;
    };

    afterEach(() => setApiMock(null));

    it('cambia la contraseña en el servidor y limpia el formulario', async () => {
      const changePassword = vi.fn().mockResolvedValue(undefined);
      mockApi(changePassword);
      renderSettings({ currentUser: { ...user, id: 'auth0|123' } as User });

      const region = fillPasswords('actual-123', 'nueva-4567', 'nueva-4567');
      expect(within(region).queryByText('próximamente')).toBeNull();
      fireEvent.click(within(region).getByRole('button', { name: 'Actualizar contraseña /' }));

      await waitFor(() => expect(within(region).getByText(/Contraseña actualizada\./)).toBeTruthy());
      expect(changePassword).toHaveBeenCalledWith('actual-123', 'nueva-4567');
      expect((within(region).getByLabelText('contraseña actual') as HTMLInputElement).value).toBe('');
      expect((within(region).getByLabelText('contraseña nueva') as HTMLInputElement).value).toBe('');
    });

    it('valida en el cliente y no llama al servidor si algo está mal', async () => {
      const changePassword = vi.fn().mockResolvedValue(undefined);
      mockApi(changePassword);
      renderSettings({ currentUser: { ...user, id: 'auth0|123' } as User });

      const region = fillPasswords('actual-123', 'nueva-4567', 'otra-45678');
      fireEvent.click(within(region).getByRole('button', { name: 'Actualizar contraseña /' }));

      expect(await within(region).findByText(/Las contraseñas no coinciden\./)).toBeTruthy();
      expect(changePassword).not.toHaveBeenCalled();
    });

    it('si la contraseña actual es incorrecta lo dice, y no dice que se actualizó', async () => {
      mockApi(
        vi.fn().mockRejectedValue(
          new ApiError({ status: 400, type: PROBLEM_TYPES.INVALID_CURRENT_PASSWORD, detail: 'The current password is incorrect.' }),
        ),
      );
      renderSettings({ currentUser: { ...user, id: 'auth0|123' } as User });

      const region = fillPasswords('mal-12345', 'nueva-4567', 'nueva-4567');
      fireEvent.click(within(region).getByRole('button', { name: 'Actualizar contraseña /' }));

      expect(await within(region).findByText(/La contraseña actual no es correcta\./)).toBeTruthy();
      expect(within(region).queryByText(/Contraseña actualizada/)).toBeNull();
    });

    it('una cuenta de Google no tiene contraseña: sin formulario, con la explicación', () => {
      renderSettings({ currentUser: { ...user, id: 'google-oauth2|123' } as User });

      const region = screen.getByRole('region', { name: 'Contraseña y seguridad' });
      expect(within(region).getByText(/entra con Google/)).toBeTruthy();
      expect(within(region).queryByLabelText('contraseña actual')).toBeNull();
    });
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
    let paymentResponse: () => Response;
    const payment = (kind: string, status: string, failure_reason: string | null = null) =>
      json({
        id: 'pay1',
        kind,
        status,
        product_id: kind === 'points' ? 'points_500' : 'premium_yearly',
        failure_reason,
        created_at: '2026-11-29T12:00:00Z',
        completed_at: status === 'completed' ? '2026-11-29T12:00:01Z' : null,
      });

    beforeEach(() => {
      balance = 0;
      subscription = null;
      vi.mocked(goToCheckout).mockClear();
      subscribeResponse = () => json({ payment_id: 'pay1', status: 'pending', checkout_url: 'https://mp/subscribe' }, 202);
      purchaseResponse = () => json({ payment_id: 'pay1', status: 'pending', checkout_url: 'https://mp/checkout' }, 202);
      paymentResponse = () => payment('points', 'completed');
      fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/points/packages')) {
          return json({ packages: [{ id: 'points_500', points: 500, price_cents: 499, currency: 'USD' }] });
        }
        if (url.includes('/points/purchases') && init?.method === 'POST') return purchaseResponse();
        if (url.includes('/payments/pay1')) return paymentResponse();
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

    afterEach(() => {
      useSession.setState({ status: 'bootstrapping' });
      window.history.replaceState(null, '', '/');
    });

    it('comprar un paquete va a Mercado Pago, sin tarjeta y con Idempotency-Key', async () => {
      renderSettings();
      fireEvent.click(screen.getByRole('button', { name: 'Factura' }));
      const points = within(screen.getByRole('region', { name: 'Puntos' }));
      fireEvent.click(await points.findByRole('button', { name: '_comprar' }));
      expect(points.queryByLabelText('número de tarjeta')).toBeNull();
      fireEvent.click(points.getByRole('button', { name: 'Pagar con Mercado Pago /' }));

      await waitFor(() => expect(goToCheckout).toHaveBeenCalledWith('https://mp/checkout'));
      const [, init] = fetchMock.mock.calls.find(([url, req]) => String(url).includes('/points/purchases') && req?.method === 'POST')!;
      expect(new Headers(init?.headers).get('Idempotency-Key')).toBeTruthy();
      expect(JSON.parse(String(init?.body))).toEqual({ package_id: 'points_500' });
    });

    it('al volver de Mercado Pago abre FACTURA, muestra que se acreditaron y limpia la URL', async () => {
      window.history.replaceState(null, '', '/?payment=pay1');
      renderSettings();

      const points = within(screen.getByRole('region', { name: 'Puntos' }));
      expect(await points.findByText(/Se acreditaron los puntos/)).toBeTruthy();
      await waitFor(() => expect(window.location.search).toBe(''));
    });

    it('un pago rechazado en Mercado Pago no acredita e informa el motivo', async () => {
      paymentResponse = () => payment('points', 'failed', 'cc_rejected_other_reason');
      window.history.replaceState(null, '', '/?payment=pay1');
      renderSettings();

      const points = within(screen.getByRole('region', { name: 'Puntos' }));
      expect(await points.findByText(/No se acreditaron puntos: el pago fue rechazado/)).toBeTruthy();
    });

    it('mientras Mercado Pago no confirma, avisa que espera', async () => {
      paymentResponse = () => payment('points', 'pending');
      window.history.replaceState(null, '', '/?payment=pay1');
      renderSettings();

      const points = within(screen.getByRole('region', { name: 'Puntos' }));
      expect(await points.findByText(/Esperando que Mercado Pago confirme el pago/)).toBeTruthy();
      expect(window.location.search).toBe('?payment=pay1');
    });

    it('se suscribe al plan anual en Mercado Pago con el mail de la cuenta e Idempotency-Key', async () => {
      renderSettings();
      fireEvent.click(screen.getByRole('button', { name: 'Factura' }));
      const premium = within(screen.getByRole('region', { name: 'Discordia Premium' }));
      fireEvent.click(await premium.findByRole('radio', { name: 'anual' }));
      fireEvent.change(premium.getByLabelText('mail de tu cuenta de Mercado Pago'), { target: { value: 'comprador@test.com' } });
      fireEvent.click(await premium.findByRole('button', { name: /Suscribirme · .*99,99 por año/ }));

      await waitFor(() => expect(goToCheckout).toHaveBeenCalledWith('https://mp/subscribe'));
      const [, init] = fetchMock.mock.calls.find(([url, req]) => String(url).includes('/premium/subscription') && req?.method === 'POST')!;
      expect(new Headers(init?.headers).get('Idempotency-Key')).toBeTruthy();
      expect(JSON.parse(String(init?.body))).toEqual({ plan: 'yearly', payer_email: 'comprador@test.com' });
    });

    it('al volver de autorizar la suscripción muestra Premium activo', async () => {
      paymentResponse = () => {
        subscription = sub('active');
        return payment('premium', 'completed');
      };
      window.history.replaceState(null, '', '/?payment=pay1');
      renderSettings();

      const premium = within(screen.getByRole('region', { name: 'Discordia Premium' }));
      expect(await premium.findByText(/Premium activo/)).toBeTruthy();
      expect(await premium.findByText('suscripción activa/')).toBeTruthy();
      expect(within(screen.getByRole('region', { name: 'Puntos' })).queryByText(/Se acreditaron/)).toBeNull();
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
