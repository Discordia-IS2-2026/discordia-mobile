import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { serversApi } from '@discordia/core';
import { afterEach, expect, it, vi } from 'vitest';
import { ServerMemberGrowthChart } from '../src/components/ServerMemberGrowthChart';

vi.mock('react-native', () => import('./nativeTestHost'));

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('renders daily member values and loads the selected period', async () => {
  const getMemberGrowth = vi.spyOn(serversApi, 'getMemberGrowth').mockImplementation(async (serverId, period) => ({
    serverId, period, from: '2026-10-24T00:00:00.000Z', to: '2026-10-30T12:00:00.000Z',
    points: [
      { date: '2026-10-29', members: 3 },
      { date: '2026-10-30', members: period === '7d' ? 2 : 4 },
    ],
  }));
  const { rerender } = render(<ServerMemberGrowthChart serverId="server" period="7d" />);
  expect(await screen.findByRole('img', { name: /Gráfico de evolución diaria/ })).toBeInTheDocument();
  expect(screen.getByRole('img', { name: '2026-10-30: 2 miembros' })).toBeInTheDocument();
  rerender(<ServerMemberGrowthChart serverId="server" period="30d" />);
  expect(await screen.findByRole('img', { name: '2026-10-30: 4 miembros' })).toBeInTheDocument();
  expect(getMemberGrowth).toHaveBeenLastCalledWith('server', '30d', expect.any(AbortSignal));
});
