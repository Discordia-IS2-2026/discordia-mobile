import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NotificationEventsContext } from '@discordia/core';
import type { NotificationEventListeners, PlatformStatusResponse } from '@discordia/core';
import { PlatformStatusButton, PlatformStatusProvider } from '../src/platformStatus';
import { setAppState } from './nativeTestHost';

vi.mock('react-native', () => import('./nativeTestHost'));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@discordia/core', async importOriginal => ({ ...await importOriginal<object>(), getPlatformStatus: mocks.get }));

let listeners: NotificationEventListeners;
const unsubscribe = vi.fn();
let result: PlatformStatusResponse;
function mount() {
  return render(<NotificationEventsContext.Provider value={{ subscribe: value => { listeners = value; return unsubscribe; } }}>
    <PlatformStatusProvider><PlatformStatusButton /></PlatformStatusProvider>
  </NotificationEventsContext.Provider>);
}
beforeEach(() => {
  vi.clearAllMocks();
  result = { status: 'degraded', incidents: ['Uno', 'Dos'].map((title, index) => ({
    id: String(index), title, description: `Descripción ${title}`, affectedServices: ['Mensajería'],
    status: 'degraded', createdAt: '2026-11-11T10:00:00Z', resolvedAt: null, resolvedBy: null,
  })) };
  mocks.get.mockImplementation(async () => result);
});
afterEach(cleanup);

it('muestra un aviso por vez, permite navegar y cerrar sin perder la consulta', async () => {
  mount();
  await screen.findByText('Uno');
  expect(screen.queryByText('Dos')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Incidente anterior' }));
  expect(screen.getByText('Dos')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Incidente siguiente' }));
  expect(screen.getByText('Uno')).toBeInTheDocument();
  expect(screen.getByText('Servicios afectados:')).toBeInTheDocument();
  expect(screen.getByText('Mensajería')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar avisos de incidentes' }));
  expect(screen.queryByText('Uno')).toBeNull();
  expect(screen.queryByText('Dos')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Estado de la plataforma' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText('Uno')).toBeInTheDocument();
  expect(within(dialog).getByText('Dos')).toBeInTheDocument();
  expect(within(dialog).getAllByText('Servicios afectados: Mensajería')).toHaveLength(2);
});

it('permite abrir el estado desde un botón de icono sin texto en la barra', async () => {
  result = { status: 'operational', incidents: [] };
  mount();
  const button = screen.getByRole('button', { name: 'Estado de la plataforma' });
  expect(button).not.toHaveTextContent('Estado de la plataforma');
  fireEvent.click(button);
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
  expect(await screen.findByText('No hay incidentes activos. Todos los servicios funcionan con normalidad.')).toBeInTheDocument();
  expect(screen.getByText('Estado actual')).toBeInTheDocument();
});

it('refresca con eventos, reconexión y primer plano, y limpia suscripciones', async () => {
  const view = mount();
  await screen.findByText('Uno');
  result = { status: 'operational', incidents: [] };
  await act(async () => { listeners.onPlatformStatusUpdated?.(); });
  expect(screen.queryByText('Uno')).toBeNull();
  await act(async () => { listeners.onConnect?.(); });
  await act(async () => { setAppState('active'); });
  expect(mocks.get).toHaveBeenCalledTimes(4);
  fireEvent.click(screen.getByRole('button', { name: 'Estado de la plataforma' }));
  await screen.findByText('Operativo');
  expect(screen.getByText('No hay incidentes activos. Todos los servicios funcionan con normalidad.')).toBeInTheDocument();
  view.unmount();
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it('muestra el error y permite reintentar sin afirmar que está operativo', async () => {
  mocks.get.mockRejectedValue(new Error('Sin conexión'));
  mount();
  await waitFor(() => expect(mocks.get).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole('button', { name: 'Estado de la plataforma' }));
  await screen.findByRole('alert');
  expect(screen.queryByText('Operativo')).toBeNull();
  mocks.get.mockResolvedValue({ status: 'maintenance', incidents: [] });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Actualizar' })).not.toHaveAttribute('aria-disabled', 'true'));
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
  await screen.findByText('En mantenimiento');
});
