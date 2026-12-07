import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Linking, Platform, listScrolls } from './nativeTestHost';
import { MessageAttachments, pendingAttachments, sentAttachments } from '../src/components/MessageAttachments';
import { exportAttachmentImage } from '../src/components/attachmentImageFiles';
import { boundImage, fitImage, moveImage } from '../src/components/attachmentImageGeometry';
import { ForwardedFrame } from '../src/components/ForwardedFrame';

const gestures = vi.hoisted(() => ({ handlers: null as import('react-native').PanResponderCallbacks | null }));
vi.mock('react-native', async () => ({
  ...await import('./nativeTestHost'),
  PanResponder: { create: (handlers: import('react-native').PanResponderCallbacks) => {
    gestures.handlers = handlers;
    return { panHandlers: {} };
  } },
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const files = vi.hoisted(() => ({ download: vi.fn(), copy: vi.fn(), share: vi.fn(), remove: vi.fn(), pick: vi.fn() }));
vi.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache' },
  Directory: class {
    uri: string;
    constructor(base: string, name: string) { this.uri = `${base}/${name}`; }
    create() {}
    delete = files.remove;
    static pickDirectoryAsync = files.pick;
  },
  File: class {
    uri: string;
    constructor(base: string | {uri: string}, name?: string) { this.uri = `${typeof base === 'string' ? base : base.uri}${name ? `/${name}` : ''}`; }
    copy = files.copy;
    static downloadFileAsync = files.download;
  },
}));
vi.mock('expo-sharing', () => ({ isAvailableAsync: async () => true, shareAsync: files.share }));

const photo = { url: 'https://storage.test/old/photo.jpeg', contentType: 'image/jpeg', name: 'foto.jpeg', sizeBytes: 3361609 };
beforeEach(() => {
  vi.clearAllMocks();
  Platform.OS = 'android';
  files.download.mockImplementation(async (_url, file) => ({ uri: file.uri, copy: files.copy }));
  files.pick.mockResolvedValue({ uri: 'content://downloads' });
  listScrolls.length = 0;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); Platform.OS = 'android'; });

it('renders historical camera photos without cropping, downsamples remote bitmaps and reserves the slot on load/error/retry', () => {
  render(<MessageAttachments attachments={sentAttachments([photo])} />);
  const tile = screen.getByRole('button', { name: 'Abrir foto.jpeg' });
  const image = screen.getByRole('img', { name: photo.name });
  expect(image).toHaveAttribute('src', photo.url);
  expect(image).toHaveAttribute('data-native-resize-mode', 'contain');
  expect(image).toHaveAttribute('data-native-resize-method', 'resize');
  const style = tile.getAttribute('data-native-pressable-style');
  expect(screen.getByRole('progressbar')).toBeInTheDocument();
  fireEvent.error(image);
  expect(screen.getByText('No se pudo cargar la imagen.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar foto.jpeg' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('img', { name: photo.name })).not.toBe(image);
  expect(tile.getAttribute('data-native-pressable-style')).toBe(style);
  fireEvent.load(screen.getByRole('img', { name: photo.name }));
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(tile.getAttribute('data-native-pressable-style')).toBe(style);
});

it('opens multiple forwarded attachments inside the app and closes without replacing thumbnails or scrolling history', () => {
  const external = vi.spyOn(Linking, 'openURL');
  render(<ForwardedFrame forwarded={{ source: null }}><MessageAttachments attachments={sentAttachments([
    photo, { ...photo, url: 'https://storage.test/animation.gif', name: 'baile.gif', contentType: 'image/gif', width: 200, height: 400 },
  ])} /></ForwardedFrame>);
  const thumbnail = screen.getByRole('img', { name: photo.name });
  fireEvent.click(screen.getByRole('button', { name: 'Abrir foto.jpeg' }));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  expect(within(screen.getByRole('dialog')).getByRole('img', { name: photo.name })).toHaveAttribute('src', photo.url);
  fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
  expect(within(screen.getByRole('dialog')).getByRole('img', { name: 'baile.gif' })).toHaveAttribute('src', 'https://storage.test/animation.gif');
  fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar visor' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('img', { name: photo.name })).toBe(thumbnail);
  expect(listScrolls).toEqual([]);
  expect(external).not.toHaveBeenCalled();
});

it('previews pending local photos without requesting an upload or opening the browser; other files remain external', () => {
  const external = vi.spyOn(Linking, 'openURL');
  const { unmount } = render(<MessageAttachments pending attachments={pendingAttachments([
    { id: 'pending', name: 'local.png', contentType: 'image/png', sizeBytes: 100, body: new Blob(), previewUrl: 'file:///photos/local.png' },
  ])} />);
  fireEvent.click(screen.getByRole('button', { name: 'Abrir local.png' }));
  expect(within(screen.getByRole('dialog')).getByRole('img')).toHaveAttribute('src', 'file:///photos/local.png');
  expect(files.download).not.toHaveBeenCalled();
  unmount();
  render(<MessageAttachments attachments={sentAttachments([{ ...photo, name: 'guia.pdf', contentType: 'application/pdf' }])} />);
  fireEvent.click(screen.getByRole('button', { name: /Abrir guia.pdf/ }));
  expect(external).toHaveBeenCalledWith(photo.url);
});

it('preserves dimensions for portrait/landscape/invalid metadata and bounds pinch/pan at all zoom levels', () => {
  expect(fitImage({ width: 4000, height: 2252 }, { width: 240, height: 200 })).toEqual({ width: 240, height: 135.12 });
  expect(fitImage({ width: 100, height: 400 }, { width: 240, height: 200 })).toEqual({ width: 50, height: 200 });
  expect(fitImage({ width: 0, height: 0 }, { width: 240, height: 200 })).toEqual({ width: 240, height: 200 });
  const box = { width: 300, height: 300 };
  const base = { scale: 1, x: 0, y: 0 };
  const zoomed = moveImage(base, [{ x: 100, y: 150 }, { x: 200, y: 150 }], [{ x: 50, y: 150 }, { x: 250, y: 150 }], box, box);
  expect(zoomed).toEqual({ scale: 2, x: 0, y: 0 });
  expect(moveImage(zoomed, [{ x: 150, y: 150 }], [{ x: 190, y: 180 }], box, box)).toEqual({ scale: 2, x: 40, y: 30 });
  expect(boundImage({ scale: 1, x: 800, y: -800 }, box, box)).toEqual(base);
  expect(boundImage({ scale: 20, x: 800, y: -800 }, box, box)).toEqual({ scale: 5, x: 600, y: -600 });
  expect(moveImage(zoomed, [{ x: 150, y: 150 }], [], box, box)).toEqual(zoomed);
});

it('wires native pinch and pan to the viewer and resets the transform', () => {
  render(<MessageAttachments attachments={sentAttachments([photo])} />);
  fireEvent.click(screen.getByRole('button', { name: 'Abrir foto.jpeg' }));
  const event = (...points: [number, number][]) => ({ nativeEvent: { touches: points.map(([pageX, pageY]) => ({ pageX, pageY })) } }) as import('react-native').GestureResponderEvent;
  const state = {} as import('react-native').PanResponderGestureState;
  const handlers = gestures.handlers!;
  expect(handlers.onStartShouldSetPanResponder!(event([100, 300]), state)).toBe(false);
  expect(handlers.onStartShouldSetPanResponder!(event([100, 300], [200, 300]), state)).toBe(true);
  act(() => handlers.onPanResponderGrant!(event([100, 300], [200, 300]), state));
  act(() => handlers.onPanResponderMove!(event([50, 300], [250, 300]), state));
  const transform = () => Array.from(screen.getByRole('dialog').querySelectorAll('[data-native-view-style]'))
    .map((node) => JSON.parse(node.getAttribute('data-native-view-style')!)).find((style) => style.transform)?.transform;
  expect(transform()).toContainEqual({ scale: 2 });
  expect(handlers.onMoveShouldSetPanResponder!(event([150, 300]), state)).toBe(true);
  act(() => handlers.onPanResponderMove!(event([150, 300]), state));
  act(() => handlers.onPanResponderMove!(event([180, 320]), state));
  expect(transform()).toContainEqual({ translateX: 75 });
  fireEvent.click(screen.getByRole('button', { name: 'Restablecer zoom' }));
  expect(transform()).toEqual([{ translateX: 0 }, { translateY: 0 }, { scale: 1 }]);
});

it.each(['save', 'share'] as const)('downloads public bytes without auth for %s and cleans its temporary files', async (action) => {
  await exportAttachmentImage({ ...photo, uri: photo.url }, action);
  expect(files.download).toHaveBeenCalledWith(photo.url, expect.objectContaining({ uri: expect.stringContaining('/foto.jpeg') }));
  if (action === 'save') {
    expect(files.copy).toHaveBeenCalledWith(expect.objectContaining({ uri: 'content://downloads/foto.jpeg' }));
    expect(files.share).not.toHaveBeenCalled();
  } else expect(files.share).toHaveBeenCalledWith(expect.stringContaining('/foto.jpeg'), expect.objectContaining({ mimeType: 'image/jpeg' }));
  expect(files.remove).toHaveBeenCalledOnce();
});

it('uses the iOS save sheet and reports download failures without opening the browser', async () => {
  Platform.OS = 'ios';
  await exportAttachmentImage({ ...photo, uri: photo.url }, 'save');
  expect(files.share).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ dialogTitle: 'Guardar imagen' }));
  files.download.mockRejectedValueOnce(new Error('offline'));
  render(<MessageAttachments attachments={sentAttachments([photo])} />);
  fireEvent.click(screen.getByRole('button', { name: 'Abrir foto.jpeg' }));
  const alert = vi.spyOn((await import('./nativeTestHost')).Alert, 'alert');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Descargar' })));
  await waitFor(() => expect(alert).toHaveBeenCalled());
  expect(files.remove).toHaveBeenCalledTimes(2);
});
