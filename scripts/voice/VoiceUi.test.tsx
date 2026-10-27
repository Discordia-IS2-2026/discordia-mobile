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
const { CameraStage } = await import('../../src/components/voice/CameraStage');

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

  it('muestra el error de la camara', () => {
    voice.value = connected({ cameraError: 'No pudimos usar tu cámara. Revisá el permiso de la app.' });
    render(<VoiceBar />);
    expect(screen.getByRole('alert')).toHaveTextContent('No pudimos usar tu cámara');
  });
});

describe('CameraStage', () => {
  it('CA2: sin camaras encendidas no renderiza nada', () => {
    const { container } = render(<CameraStage />);
    expect(container).toBeEmptyDOMElement();
  });

  it('CA1: muestra la camara de otro con su pista, sin espejo', () => {
    voice.value = connected({ cameraShares: [camera('beto')] });
    render(<CameraStage />);
    expect(screen.getByLabelText('Cámara de Nombre beto')).toBeInTheDocument();
    expect(screen.getByTestId('video-track')).toHaveAttribute('data-track', 'camara-beto');
    expect(screen.getByTestId('video-track')).toHaveAttribute('data-mirror', 'false');
  });

  it('mi propia camara se muestra como vista previa espejada', () => {
    voice.value = connected({ cameraShares: [camera('me', true)] });
    render(<CameraStage />);
    expect(screen.getByText('Tu cámara')).toBeInTheDocument();
    expect(screen.getByTestId('video-track')).toHaveAttribute('data-mirror', 'true');
  });

  it('no interfiere con la pantalla compartida: son paneles distintos', () => {
    voice.value = connected({ screenShares: [share('beto')], cameraShares: [camera('ana')] });
    render(
      <>
        <ScreenShareStage />
        <CameraStage />
      </>,
    );
    expect(screen.getByText('Pantalla de Nombre beto')).toBeInTheDocument();
    expect(screen.getByText('Nombre ana')).toBeInTheDocument();
    expect(screen.getAllByTestId('video-track')).toHaveLength(2);
  });
});

beforeEach(() => {
  voice.value = base();
});

describe('VoiceBar — compartir pantalla', () => {
  it('ofrece compartir pantalla y llama a toggleScreenShare', async () => {
    voice.value = connected();
    render(<VoiceBar />);
    await userEvent.click(screen.getByRole('button', { name: 'Compartir pantalla' }));
    expect(voice.value.toggleScreenShare).toHaveBeenCalled();
  });

  it('compartiendo: el botón pasa a "Dejar de compartir pantalla"', () => {
    voice.value = connected({ isSharingScreen: true });
    render(<VoiceBar />);
    expect(screen.getByRole('button', { name: 'Dejar de compartir pantalla' })).toBeInTheDocument();
  });

  it('sin soporte (iOS) no se ofrece el botón', () => {
    voice.value = connected({ canShareScreen: false });
    render(<VoiceBar />);
    expect(screen.queryByRole('button', { name: /compartir pantalla/i })).not.toBeInTheDocument();
  });

  it('muestra el error de compartir pantalla', () => {
    voice.value = connected({ screenError: 'No pudimos compartir tu pantalla. Intentá de nuevo.' });
    render(<VoiceBar />);
    expect(screen.getByRole('alert')).toHaveTextContent('No pudimos compartir tu pantalla');
  });
});

describe('VoiceParticipantList — EN VIVO', () => {
  const people = [
    { userId: 'a', name: 'Ana', avatarUrl: null, muted: false, streaming: true, joinedAt: '' },
    { userId: 'b', name: 'Beto', avatarUrl: null, muted: false, joinedAt: '' },
  ];

  it('fuera de mi canal es solo un indicador', () => {
    render(<VoiceParticipantList participants={people} />);
    expect(screen.getByText('EN VIVO')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /ver pantalla/i })).not.toBeInTheDocument();
  });

  it('en mi canal es un botón que abre la pantalla (dato en vivo del SFU)', async () => {
    const onWatchScreen = vi.fn();
    render(<VoiceParticipantList liveStreaming={{ b: true }} onWatchScreen={onWatchScreen} participants={people} />);
    expect(screen.getAllByText('EN VIVO')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Ver pantalla de Beto' }));
    expect(onWatchScreen).toHaveBeenCalledWith('b');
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
