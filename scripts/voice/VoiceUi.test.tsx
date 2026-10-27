import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { VoiceContextValue } from '../../src/voice/VoiceContext';

vi.mock('react-native', async () => ({
  ...(await import('../nativeTestHost')),
  // El arrastre real necesita un dispositivo: aca solo hace falta que exista.
  PanResponder: { create: () => ({ panHandlers: {} }) },
  Keyboard: { addListener: () => ({ remove: () => undefined }) },
}));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
// <VideoTrack> es una vista nativa (RTCView): en jsdom, un marcador con la pista que recibe.
vi.mock('@livekit/react-native', () => ({
  VideoTrack: ({ trackRef, mirror }: { trackRef: { publication: { id: string } }; mirror?: boolean }) => (
    <div data-testid="video-track" data-track={trackRef.publication.id} data-mirror={String(!!mirror)} />
  ),
}));

const voice = vi.hoisted(() => ({ value: {} as VoiceContextValue }));
vi.mock('../../src/voice/useVoice', () => ({ useVoice: () => voice.value }));

const { VoiceBar } = await import('../../src/components/voice/VoiceBar');
const { VoiceParticipantList } = await import('../../src/components/voice/VoiceParticipantList');
const { ScreenShareStage, clampPosition } = await import('../../src/components/voice/ScreenShareStage');
const { CameraGrid } = await import('../../src/components/voice/CameraGrid');

const base = (over: Partial<VoiceContextValue> = {}): VoiceContextValue => ({
  status: 'idle',
  activeChannel: null,
  isMuted: false,
  liveMuted: {},
  speaking: {},
  error: null,
  micError: null,
  canShareScreen: true,
  isSharingScreen: false,
  screenShares: [],
  liveStreaming: {},
  screenError: null,
  closedScreenShares: {},
  screenFocus: null,
  isCameraOn: false,
  cameraShares: [],
  cameraError: null,
  callParticipants: [],
  join: vi.fn(),
  leave: vi.fn().mockResolvedValue(undefined),
  toggleMute: vi.fn().mockResolvedValue(undefined),
  toggleCamera: vi.fn().mockResolvedValue(undefined),
  toggleScreenShare: vi.fn().mockResolvedValue(undefined),
  closeScreenShare: vi.fn(),
  watchScreenShare: vi.fn(),
  dismissError: vi.fn(),
  ...over,
});
const connected = (over: Partial<VoiceContextValue> = {}) =>
  base({ status: 'connected', activeChannel: { id: 'c', name: 'General', serverId: 's' }, ...over });

const share = (identity: string, isLocal = false) =>
  ({
    identity,
    name: `Nombre ${identity}`,
    isLocal,
    trackRef: { participant: {}, publication: { id: `pista-${identity}` }, source: 'screen_share' },
  }) as unknown as VoiceContextValue['screenShares'][number];

const camera = (identity: string, isLocal = false) =>
  ({
    identity,
    name: `Nombre ${identity}`,
    isLocal,
    trackRef: { participant: {}, publication: { id: `camara-${identity}` }, source: 'camera' },
  }) as unknown as VoiceContextValue['cameraShares'][number];

describe('VoiceBar — camara', () => {
  it('CA1: el botón enciende la camara', async () => {
    voice.value = connected();
    render(<VoiceBar />);
    await userEvent.click(screen.getByRole('button', { name: 'Encender cámara' }));
    expect(voice.value.toggleCamera).toHaveBeenCalled();
  });

  it('CA2: con la camara encendida el botón la apaga y no toca el micrófono', async () => {
    voice.value = connected({ isCameraOn: true });
    render(<VoiceBar />);
    await userEvent.click(screen.getByRole('button', { name: 'Apagar cámara' }));
    expect(voice.value.toggleCamera).toHaveBeenCalled();
    expect(voice.value.toggleMute).not.toHaveBeenCalled();
  });

  it('el botón de micrófono sigue presente al silenciar y desilenciar (solo icono)', () => {
    voice.value = connected();
    const { rerender } = render(<VoiceBar />);
    expect(screen.getByRole('button', { name: 'Silenciar micrófono' })).toBeInTheDocument();

    voice.value = connected({ isMuted: true });
    rerender(<VoiceBar />);
    expect(screen.getByRole('button', { name: 'Activar micrófono' })).toBeInTheDocument();

    voice.value = connected({ isMuted: false });
    rerender(<VoiceBar />);
    expect(screen.getByRole('button', { name: 'Silenciar micrófono' })).toBeInTheDocument();
  });

  it('muestra el error de la camara', () => {
    voice.value = connected({ cameraError: 'No pudimos usar tu cámara. Revisá el permiso de la app.' });
    render(<VoiceBar />);
    expect(screen.getByRole('alert')).toHaveTextContent('No pudimos usar tu cámara');
  });
});

describe('CameraGrid', () => {
  const person = (identity: string, over: Partial<VoiceContextValue['callParticipants'][number]> = {}) => ({
    identity,
    name: `Nombre ${identity}`,
    avatarUrl: null,
    isLocal: false,
    camera: null,
    ...over,
  });

  it('CA2: sin camaras encendidas no renderiza nada', () => {
    voice.value = connected({ callParticipants: [person('beto')] });
    const { container } = render(<CameraGrid />);
    expect(container).toBeEmptyDOMElement();
  });

  it('CA1: muestra la camara de otro con su pista, sin espejo', () => {
    const beto = camera('beto');
    voice.value = connected({ cameraShares: [beto], callParticipants: [person('beto', { camera: beto })] });
    render(<CameraGrid />);
    expect(screen.getByLabelText('Nombre beto')).toBeInTheDocument();
    expect(screen.getByTestId('video-track')).toHaveAttribute('data-track', 'camara-beto');
    expect(screen.getByTestId('video-track')).toHaveAttribute('data-mirror', 'false');
  });

  it('mi propia camara se muestra espejada, con mi nombre como "Tú"', () => {
    const me = camera('me', true);
    voice.value = connected({ cameraShares: [me], callParticipants: [person('me', { isLocal: true, camera: me })] });
    render(<CameraGrid />);
    expect(screen.getByText('Tú')).toBeInTheDocument();
    expect(screen.getByTestId('video-track')).toHaveAttribute('data-mirror', 'true');
  });

  it('una tarjeta por persona: video si tiene camara, avatar o inicial si no', () => {
    const beto = camera('beto');
    voice.value = connected({
      cameraShares: [beto],
      callParticipants: [person('beto', { camera: beto }), person('caro', { avatarUrl: 'http://x/caro.png' }), person('ana')],
    });
    render(<CameraGrid />);
    expect(screen.getAllByTestId('video-track')).toHaveLength(1);
    expect(screen.getByLabelText('Nombre caro')).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre ana')).toBeInTheDocument();
    expect(screen.getByText('N')).toBeInTheDocument(); // inicial de "Nombre ana"
  });

  it('se puede minimizar: queda la barra con el conteo, y se vuelve a abrir', async () => {
    const beto = camera('beto');
    voice.value = connected({ cameraShares: [beto], callParticipants: [person('beto', { camera: beto }), person('ana')] });
    render(<CameraGrid />);

    await userEvent.click(screen.getByRole('button', { name: 'Minimizar cámaras' }));
    expect(screen.queryByLabelText('Cámaras')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mostrar cámaras' })).toHaveTextContent('Cámaras · 2');

    await userEvent.click(screen.getByRole('button', { name: 'Mostrar cámaras' }));
    expect(screen.getByLabelText('Cámaras')).toBeInTheDocument();
  });

  it('marca a quien habla (aro) y a quien tiene el micrófono silenciado', () => {
    const beto = camera('beto');
    voice.value = connected({
      cameraShares: [beto],
      callParticipants: [person('beto', { camera: beto }), person('ana')],
      speaking: { beto: true },
      liveMuted: { ana: true },
    });
    render(<CameraGrid />);
    expect(screen.getByLabelText('Nombre beto, hablando')).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre ana, micrófono silenciado')).toBeInTheDocument();
  });
});

describe('ScreenShareStage', () => {
  it('CA2: sin pantallas compartidas no renderiza nada', () => {
    const { container } = render(<ScreenShareStage />);
    expect(container).toBeEmptyDOMElement();
  });

  it('CA1: muestra la pantalla de otro con su pista', () => {
    voice.value = connected({ screenShares: [share('beto')] });
    render(<ScreenShareStage />);
    expect(screen.getByText('Pantalla de Nombre beto')).toBeInTheDocument();
    expect(screen.getByTestId('video-track')).toHaveAttribute('data-track', 'pista-beto');
  });

  it('mi propia pantalla no se muestra como video (espejo infinito): ofrece dejar de compartir', async () => {
    voice.value = connected({ screenShares: [share('me', true)] });
    render(<ScreenShareStage />);
    expect(screen.getByText('Estás compartiendo tu pantalla')).toBeInTheDocument();
    expect(screen.queryByTestId('video-track')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Dejar de compartir pantalla' }));
    expect(voice.value.toggleScreenShare).toHaveBeenCalled();
  });

  it('con varias pantallas prefiere la de otro y deja elegir', async () => {
    voice.value = connected({ screenShares: [share('me', true), share('beto'), share('ana')] });
    render(<ScreenShareStage />);
    expect(screen.getByText('Pantalla de Nombre beto')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Ver pantalla de Nombre ana' }));
    expect(screen.getByTestId('video-track')).toHaveAttribute('data-track', 'pista-ana');
  });

  it('se puede cerrar; si todas están cerradas no hay tarjeta', async () => {
    voice.value = connected({ screenShares: [share('beto')] });
    const { rerender, container } = render(<ScreenShareStage />);
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar pantalla de Nombre beto' }));
    expect(voice.value.closeScreenShare).toHaveBeenCalledWith('beto');

    voice.value = connected({ screenShares: [share('beto')], closedScreenShares: { beto: true } });
    rerender(<ScreenShareStage />);
    expect(container).toBeEmptyDOMElement();
  });

  it('se minimiza sin dejar de recibirla, y pedir verla la despliega', async () => {
    const shares = [share('beto')];
    voice.value = connected({ screenShares: shares });
    const { rerender } = render(<ScreenShareStage />);

    await userEvent.click(screen.getByRole('button', { name: 'Minimizar pantalla compartida' }));
    expect(screen.queryByTestId('video-track')).not.toBeInTheDocument();

    voice.value = connected({ screenShares: shares, screenFocus: { identity: 'beto' } });
    rerender(<ScreenShareStage />);
    expect(screen.getByTestId('video-track')).toBeInTheDocument();
  });

  it('pantalla completa abre la pantalla en un modal y se cierra', async () => {
    voice.value = connected({ screenShares: [share('beto')] });
    render(<ScreenShareStage />);

    await userEvent.click(screen.getByRole('button', { name: 'Pantalla completa' }));
    expect(screen.getByRole('dialog')).toContainElement(screen.getAllByTestId('video-track')[1]);

    await userEvent.click(screen.getByRole('button', { name: 'Salir de pantalla completa' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('clampPosition (arrastre de la tarjeta)', () => {
  const card = { width: 300, height: 200 };
  const area = { width: 390, top: 40, bottom: 800 };

  it('deja la tarjeta donde se suelta si entra en la pantalla', () => {
    expect(clampPosition({ x: 50, y: 300 }, card, area)).toEqual({ x: 50, y: 300 });
  });

  it('nunca la deja fuera de la pantalla ni debajo de la barra de estado', () => {
    expect(clampPosition({ x: -100, y: 0 }, card, area)).toEqual({ x: 8, y: 48 });
    expect(clampPosition({ x: 999, y: 999 }, card, area)).toEqual({ x: 82, y: 592 });
  });
});
