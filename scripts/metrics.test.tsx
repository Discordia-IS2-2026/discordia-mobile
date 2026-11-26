import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Alert } from 'react-native';
import { ServerActivityMetricsPanel } from '../src/components/ServerActivityMetricsPanel';

vi.mock('react-native', () => import('./nativeTestHost'));
const mocks = vi.hoisted(() => ({
  metrics: vi.fn(),
  growth: vi.fn(),
  write: vi.fn(),
  share: vi.fn(),
  available: vi.fn(),
  file: vi.fn(),
}));
vi.mock('@discordia/core', async (original) => ({
  ...(await original<object>()),
  serversApi: { getActivityMetrics: mocks.metrics, getMemberGrowth: mocks.growth },
}));
vi.mock('expo-file-system', () => ({
  Paths: { cache: 'cache' },
  File: class {
    uri = 'cache/metrics.csv';
    constructor(...args: unknown[]) {
      mocks.file(...args);
    }
    write = mocks.write;
  },
}));
vi.mock('expo-sharing', () => ({ isAvailableAsync: mocks.available, shareAsync: mocks.share }));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.available.mockResolvedValue(true);
  mocks.growth.mockResolvedValue({ points: [{ date: '2026-11-11', members: 3 }] });
  mocks.metrics.mockImplementation(async (_id, period) => ({
    serverId: 'id',
    period,
    from: '2026-11-01',
    to: '2026-11-12',
    activeMembers: 3,
    messagesSent: 8,
    newMembers: 2,
    hasActivity: true,
    daily: Array.from({ length: Number(period.slice(0, -1)) }, (_, index) => ({
      date: new Date(Date.UTC(2026, 9, index + 1)).toISOString().slice(0, 10),
      activeMembers: 3,
      messagesSent: period === '7d' ? 8 : 15,
      newMembers: 2,
    })),
  }));
});

it('shows all three charts, selects a day and reloads the period', async () => {
  render(<ServerActivityMetricsPanel serverId="id" serverName="Mi servidor" />);
  await screen.findByText('Mensajes por día');
  expect(screen.getByText('Evolución de miembros')).toBeInTheDocument();
  expect(screen.getByText('Nuevos miembros por día')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Mensajes por día: 01/10/2026, 8' }));
  expect(screen.getByText('01/10/2026 · Mensajes: 8')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Ver actividad de los últimos 30 días' }));
  expect(
    await screen.findByRole('button', { name: 'Mensajes por día: 01/10/2026, 15' }),
  ).toBeInTheDocument();
});

it('announces both pending requests and replaces their indicators when the period changes', async () => {
  mocks.metrics.mockImplementationOnce(() => new Promise(() => {}));
  mocks.growth.mockImplementationOnce(() => new Promise(() => {}));
  render(<ServerActivityMetricsPanel serverId="id" serverName="Mi servidor" />);
  expect(screen.getByRole('progressbar', { name: 'Cargando métricas...' })).toBeInTheDocument();
  expect(screen.getByRole('progressbar', { name: 'Cargando evolución de miembros...' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Exportar métricas a CSV' })).toHaveAttribute('aria-disabled', 'true');
  const metricsSignal = mocks.metrics.mock.calls[0][2] as AbortSignal;
  const growthSignal = mocks.growth.mock.calls[0][2] as AbortSignal;

  fireEvent.click(screen.getByRole('button', { name: 'Ver actividad de los últimos 30 días' }));
  await screen.findByText('Mensajes por día');
  expect(metricsSignal.aborted).toBe(true);
  expect(growthSignal.aborted).toBe(true);
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  expect(screen.getByText('Evolución de miembros')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Exportar métricas a CSV' })).not.toHaveAttribute('aria-disabled');
});

it('shows progress and disables export until sharing finishes', async () => {
  let finish!: () => void;
  mocks.share.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  const alert = vi.spyOn(Alert, 'alert');
  render(<ServerActivityMetricsPanel serverId="id" serverName="Mi servidor" />);
  await screen.findByText('Mensajes por día');
  const button = screen.getByRole('button', { name: 'Exportar métricas a CSV' });
  fireEvent.click(button);
  const buttons = alert.mock.calls.at(-1)![2]!;
  await act(async () => buttons.find((item) => item.text === 'Exportar')!.onPress!());
  await waitFor(() => expect(mocks.share).toHaveBeenCalled());
  expect(screen.getByRole('progressbar', { name: 'Generando CSV…' })).toBeInTheDocument();
  expect(button).toHaveAttribute('aria-disabled', 'true');
  await act(async () => finish());
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  expect(button).not.toHaveAttribute('aria-disabled');
});

it.each(['7d', '30d', '90d'])(
  'saves and shares the selected %s daily CSV after confirmation',
  async (period) => {
    const alert = vi.spyOn(Alert, 'alert');
    render(<ServerActivityMetricsPanel serverId="id" serverName="Mi servidor" />);
    await screen.findByText('Mensajes por día');
    fireEvent.click(
      screen.getByRole('button', {
        name: `Ver actividad de los últimos ${period.slice(0, -1)} días`,
      }),
    );
    await waitFor(() =>
      expect(mocks.metrics).toHaveBeenLastCalledWith('id', period, expect.any(AbortSignal)),
    );
    await screen.findByText('Mensajes por día');
    fireEvent.click(screen.getByRole('button', { name: 'Exportar métricas a CSV' }));
    expect(mocks.write).not.toHaveBeenCalled();
    const buttons = alert.mock.calls.at(-1)![2]!;
    await act(async () => buttons.find((button) => button.text === 'Exportar')!.onPress!());
    await waitFor(() => expect(mocks.share).toHaveBeenCalled());
    const csv = mocks.write.mock.calls[0]![0] as string;
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1).split('\r\n')[0]).toBe(
      'Servidor,Fecha,Miembros activos,Mensajes enviados,Nuevos miembros',
    );
    expect(csv.trim().split('\r\n')).toHaveLength(Number(period.slice(0, -1)) + 1);
    expect(csv).toContain('Miembros activos');
    expect(csv).toContain('Mi servidor');
    expect(mocks.file).toHaveBeenCalledWith('cache', expect.stringContaining('Mi-servidor'));
  },
);

it('keeps aggregate metrics and the real growth chart when Servers omits the daily breakdown', async () => {
  mocks.metrics.mockResolvedValue({
    serverId: 'id',
    period: '7d',
    from: '2026-11-01',
    to: '2026-11-12',
    activeMembers: 3,
    messagesSent: 8,
    newMembers: 2,
    hasActivity: true,
  });
  const alert = vi.spyOn(Alert, 'alert');
  render(<ServerActivityMetricsPanel serverId="id" serverName="Mi servidor" />);
  expect(await screen.findByText('El desglose diario no está disponible.')).toBeInTheDocument();
  expect(screen.getByText('Mensajes enviados: 8')).toBeInTheDocument();
  expect(screen.getByText('Evolución de miembros')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Exportar métricas a CSV' }));
  const buttons = alert.mock.calls.at(-1)![2]!;
  await act(async () => buttons.find((button) => button.text === 'Exportar')!.onPress!());
  expect(await screen.findByRole('alert')).toHaveTextContent('detalle diario');
  expect(mocks.share).not.toHaveBeenCalled();
  expect(mocks.write).not.toHaveBeenCalled();
});
