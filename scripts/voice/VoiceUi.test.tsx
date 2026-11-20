import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { VoiceContextValue } from '../../src/voice/VoiceContext';
import { configureDiscordia, createMemoryStorage } from '@discordia/core';

// VoiceBar consulta el aislamiento propio (useMyMemberTimeout), que lee la sesión
// guardada: en la app core siempre está configurado al arrancar.
configureDiscordia({
  apiUrl: 'https://example.invalid',
  messagingUrl: 'https://example.invalid',
  storage: createMemoryStorage(),
});

const vibration = vi.hoisted(() => ({ vibrate: vi.fn(), cancel: vi.fn() }));
vi.mock('react-native', async () => ({
  ...(await import('../nativeTestHost')),
  Vibration: vibration,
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
const { IncomingCallBanner } = await import('../../src/components/voice/IncomingCallBanner');

const base = (over: Partial<VoiceContextValue> = {}): VoiceContextValue => ({
  status: 'idle',
  activeChannel: null,
  isMuted: false,
  liveMuted: {},
  speaking: {},
  error: null,
  micError: null,
  canPublish: true,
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
  activeCall: null,
  incomingCall: null,
  callNotice: null,
  startCall: vi.fn().mockResolvedValue(undefined),
  acceptCall: vi.fn().mockResolvedValue(undefined),
  rejectCall: vi.fn().mockResolvedValue(undefined),
  dismissCallNotice: vi.fn(),
  locallyMuted: {},
  toggleLocalMute: vi.fn(),
  localVolumes: {},
  setLocalVolume: vi.fn(),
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

describe('IncomingCallBanner (CA1)', () => {
  const incoming = {
    id: 'call-9',
    conversationId: 'conv-9',
    caller: { id: 'beto', name: 'Beto', avatarUrl: null },
    expiresAt: '2026-11-06T12:00:30Z',
  };

  beforeEach(() => {
    vibration.vibrate.mockClear();
    vibration.cancel.mockClear();
  });

  it('muestra quién llama y vibra mientras suena', () => {
    voice.value = base({ incomingCall: incoming });
    render(<IncomingCallBanner />);
    expect(screen.getByLabelText('Llamada entrante de Beto')).toBeInTheDocument();
    expect(vibration.vibrate).toHaveBeenCalledWith([0, 600, 1200], true);
  });

  it('Atender y Rechazar llaman a las acciones del contexto', async () => {
    voice.value = base({ incomingCall: incoming });
    render(<IncomingCallBanner />);
    await userEvent.click(screen.getByLabelText('Atender la llamada de Beto'));
    expect(voice.value.acceptCall).toHaveBeenCalled();
    await userEvent.click(screen.getByLabelText('Rechazar la llamada de Beto'));
    expect(voice.value.rejectCall).toHaveBeenCalled();
  });

  it('sin llamada entrante no muestra nada ni vibra', () => {
    voice.value = base({ incomingCall: null });
    const { container } = render(<IncomingCallBanner />);
    expect(container).toBeEmptyDOMElement();
    expect(vibration.vibrate).not.toHaveBeenCalled();
  });

  it('deja de vibrar al cerrarse el aviso', () => {
    voice.value = base({ incomingCall: incoming });
    const { unmount } = render(<IncomingCallBanner />);
    unmount();
    expect(vibration.cancel).toHaveBeenCalled();
  });
});

describe('VoiceBar en una llamada privada', () => {
  const inCall = (phase: 'ringing' | 'active', role: 'caller' | 'callee' = 'caller', over: Partial<VoiceContextValue> = {}) =>
    connected({
      activeChannel: { id: 'call-1', name: 'Beto', serverId: null, callId: 'call-1' },
      activeCall: { id: 'call-1', conversationId: 'conv-1', peer: { id: 'beto', name: 'Beto', avatarUrl: null }, role, phase },
      ...over,
    });

  it('mientras suena dice "Llamando…" y el botón cancela', async () => {
    voice.value = inCall('ringing');
    render(<VoiceBar />);
    expect(screen.getByText('Llamando…')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Silenciar a Beto/)).toBeNull();
    await userEvent.click(screen.getByLabelText('Cancelar llamada'));
    expect(voice.value.leave).toHaveBeenCalled();
  });

  it('cuando atienden dice "Llamada en curso" y el botón cuelga (CA4)', async () => {
    voice.value = inCall('active');
    render(<VoiceBar />);
    expect(screen.getByText('Llamada en curso')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Colgar'));
    expect(voice.value.leave).toHaveBeenCalled();
  });

  it('ofrece silenciar a la otra persona solo para mí y revertirlo', async () => {
    voice.value = inCall('active');
    const { unmount } = render(<VoiceBar />);
    await userEvent.click(screen.getByLabelText('Silenciar a Beto (solo para vos)'));
    expect(voice.value.toggleLocalMute).toHaveBeenCalledWith('beto');
    unmount();

    voice.value = inCall('active', 'caller', { locallyMuted: { beto: true } });
    render(<VoiceBar />);
    expect(screen.getByLabelText('Dejar de silenciar a Beto')).toBeInTheDocument();
  });

  it('muestra el aviso de fin de llamada aunque ya no haya conexión, y se puede cerrar', async () => {
    voice.value = base({ callNotice: 'Beto rechazó la llamada.' });
    render(<VoiceBar />);
    expect(screen.getByText('Beto rechazó la llamada.')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Cerrar aviso de llamada'));
    expect(voice.value.dismissCallNotice).toHaveBeenCalled();
  });
});

describe('Silenciar localmente: lista de participantes', () => {
  const people = [
    { userId: 'me', name: 'Yo', avatarUrl: null, muted: false, joinedAt: '' },
    { userId: 'beto', name: 'Beto', avatarUrl: null, muted: false, joinedAt: '' },
  ];

  it('ofrece silenciar a los demás (no a uno mismo) y lo ejecuta', async () => {
    const toggle = vi.fn();
    render(<VoiceParticipantList locallyMuted={{}} onToggleLocalMute={toggle} participants={people} selfId="me" />);
    expect(screen.queryByLabelText(/Silenciar a Yo/)).toBeNull();
    await userEvent.click(screen.getByLabelText('Silenciar a Beto (solo para vos)'));
    expect(toggle).toHaveBeenCalledWith('beto');
  });

  it('un silenciado se ve marcado y el botón lo reactiva (CA2)', async () => {
    const toggle = vi.fn();
    render(<VoiceParticipantList locallyMuted={{ beto: true }} onToggleLocalMute={toggle} participants={people} selfId="me" />);
    expect(screen.getByLabelText(/Beto.*silenciado solo para vos/)).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Dejar de silenciar a Beto'));
    expect(toggle).toHaveBeenCalledWith('beto');
  });

  it('en canales donde no estoy conectado no se ofrece', () => {
    render(<VoiceParticipantList participants={people} />);
    expect(screen.queryByLabelText(/Silenciar a/)).toBeNull();
  });
});

describe('Silenciar localmente: tarjeta de la cuadrícula', () => {
  it('hay botón en las tarjetas de otros y no en la mía', async () => {
    voice.value = connected({
      cameraShares: [camera('beto')],
      callParticipants: [
        { identity: 'me', name: 'Yo', avatarUrl: null, isLocal: true, camera: null },
        { identity: 'beto', name: 'Beto', avatarUrl: null, isLocal: false, camera: camera('beto') },
      ],
    });
    render(<CameraGrid />);
    expect(screen.queryByLabelText(/Silenciar a Yo/)).toBeNull();
    await userEvent.click(screen.getByLabelText('Silenciar a Beto (solo para vos)'));
    expect(voice.value.toggleLocalMute).toHaveBeenCalledWith('beto');
  });
});

describe('Volumen por participante (usuarios y bot de música)', () => {
  const people = [
    { userId: 'me', name: 'Yo', avatarUrl: null, muted: false, joinedAt: '' },
    { userId: 'bot', name: 'MusicBot', avatarUrl: null, muted: false, joinedAt: '' },
  ];

  it('la lista ofrece el volumen de los demás (no el propio) y abre la hoja', async () => {
    const change = vi.fn();
    render(<VoiceParticipantList localVolumes={{ bot: 0.4 }} onVolumeChange={change} participants={people} selfId="me" />);
    expect(screen.queryByLabelText(/Volumen de Yo/)).toBeNull();
    expect(screen.getByText('40%')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Volumen de MusicBot: 40%'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Subir volumen de MusicBot'));
    expect(change).toHaveBeenCalledWith('bot', 0.5);
    await userEvent.click(screen.getByLabelText('Restablecer volumen'));
    expect(change).toHaveBeenLastCalledWith('bot', 1);
    await userEvent.click(screen.getByLabelText('Listo'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('en canales donde no estoy conectado no se ofrece', () => {
    render(<VoiceParticipantList participants={people} />);
    expect(screen.queryByLabelText(/Volumen de/)).toBeNull();
  });

  it('la cuadrícula ofrece el volumen en las tarjetas de otros', async () => {
    const bot = camera('bot');
    voice.value = connected({
      cameraShares: [bot],
      callParticipants: [
        { identity: 'bot', name: 'MusicBot', avatarUrl: null, isLocal: false, camera: bot },
        { identity: 'me', name: 'Yo', avatarUrl: null, isLocal: true, camera: null },
      ],
      localVolumes: { bot: 0.2 },
    });
    render(<CameraGrid />);
    expect(screen.queryByLabelText(/Volumen de Yo/)).toBeNull();
    await userEvent.click(screen.getByLabelText('Volumen de MusicBot: 20%'));
    await userEvent.click(screen.getByLabelText('Bajar volumen de MusicBot'));
    expect(voice.value.setLocalVolume).toHaveBeenCalledWith('bot', 0.1);
  });

  it('en una llamada privada, el toque largo en el parlante abre el volumen del otro', async () => {
    voice.value = connected({
      activeChannel: { id: 'call-1', name: 'Beto', serverId: null, callId: 'call-1' },
      activeCall: { id: 'call-1', conversationId: 'conv-1', peer: { id: 'beto', name: 'Beto', avatarUrl: null }, role: 'caller', phase: 'active' },
    });
    render(<VoiceBar />);
    fireEvent.contextMenu(screen.getByLabelText('Silenciar a Beto (solo para vos)'));
    await userEvent.click(screen.getByLabelText('Bajar volumen de Beto'));
    expect(voice.value.setLocalVolume).toHaveBeenCalledWith('beto', 0.9);
    expect(voice.value.toggleLocalMute).not.toHaveBeenCalled();
  });
});
