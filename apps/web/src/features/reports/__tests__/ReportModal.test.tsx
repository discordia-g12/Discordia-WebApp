import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configureClient, useSession } from '@discordia/core';
import { useUIStore } from '../../../app/uiStore';
import { ReportModal } from '../ReportModal';
import type { ReportTarget } from '../../../app/uiStore';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const MESSAGE: ReportTarget = {
  serverId: 's1',
  targetType: 'message',
  messageId: 'm1',
  label: 'el mensaje de lbars',
  preview: 'compren mi curso',
};
const USER: ReportTarget = { serverId: 's1', targetType: 'user', userId: 'u2', label: 'a lbars' };

let fetchMock: ReturnType<typeof vi.fn>;

function renderModal(target: ReportTarget) {
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReportModal target={target} onClose={onClose} />
    </QueryClientProvider>
  );
  return onClose;
}

const reportBody = () => JSON.parse(String(fetchMock.mock.calls[0][1].body));

describe('ReportModal (historia #62)', () => {
  beforeEach(() => {
    fetchMock = vi.fn(async () => json({ id: 'r1', status: 'pending' }, 201));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    configureClient({ baseUrl: 'http://localhost:8000', getToken: async () => 'tok', onAuthFailure: vi.fn(), timeoutMs: 1000 });
    useSession.setState({ status: 'authenticated' });
    useUIStore.setState({ toast: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useSession.setState({ status: 'bootstrapping' });
  });

  it('CA1: reporta un mensaje con el motivo, avisa y se cierra', async () => {
    const onClose = renderModal(MESSAGE);
    expect(screen.getByRole('dialog', { name: 'Reportar mensaje' })).toBeTruthy();
    expect(screen.getByText('compren mi curso')).toBeTruthy();
    // Sin motivo no se puede enviar
    expect(screen.getByRole('button', { name: 'Reportar /' }).matches(':disabled')).toBe(true);

    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: '  spam  ' } });
    expect(screen.getByText('7/500')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reportar /' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/v1/servers/s1/reports');
    expect(reportBody()).toEqual({ targetType: 'message', messageId: 'm1', reason: 'spam' });
    expect(useUIStore.getState().toast?.message).toBe('Reporte enviado. Los moderadores del servidor lo van a revisar.');
  });

  it('CA1: reporta a un usuario', async () => {
    const onClose = renderModal(USER);
    expect(screen.getByRole('dialog', { name: 'Reportar usuario' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'acoso' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reportar /' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(reportBody()).toEqual({ targetType: 'user', userId: 'u2', reason: 'acoso' });
  });

  it('CA2: si ya tiene uno pendiente sobre lo mismo, se lo dice y no cierra', async () => {
    fetchMock.mockImplementation(async () => json({ title: 'Conflict', status: 409, detail: 'duplicado' }, 409));
    const onClose = renderModal(MESSAGE);
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'spam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reportar /' }));

    expect((await screen.findByRole('alert')).textContent).toBe('/ Ya tenés un reporte pendiente sobre este mensaje.');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('CA2: también para un usuario', async () => {
    fetchMock.mockImplementation(async () => json({ title: 'Conflict', status: 409, detail: 'duplicado' }, 409));
    renderModal(USER);
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'acoso' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reportar /' }));

    expect((await screen.findByRole('alert')).textContent).toBe('/ Ya tenés un reporte pendiente sobre este usuario.');
  });

  it('muestra el error de validación del backend (reportar el propio mensaje)', async () => {
    fetchMock.mockImplementation(async () =>
      json({ title: 'Bad Request', status: 400, errors: [{ field: 'messageId', message: 'No podés reportar tu propio mensaje' }] }, 400)
    );
    renderModal(MESSAGE);
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reportar /' }));

    expect((await screen.findByRole('alert')).textContent).toBe('/ No podés reportar tu propio mensaje.');
  });
});
