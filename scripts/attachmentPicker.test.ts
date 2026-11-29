import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const pickers = vi.hoisted(() => ({
  requestMediaLibraryPermissionsAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
  getDocumentAsync: vi.fn(),
}));

vi.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: pickers.requestMediaLibraryPermissionsAsync,
  launchImageLibraryAsync: pickers.launchImageLibraryAsync,
}));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: pickers.getDocumentAsync }));

const { pickDocumentAttachments, pickImageAttachments } = await import('../src/attachmentPicker');

const MB = 1024 * 1024;
/** fetch(uri).blob() devuelve un blob del tamaño pedido por uri. */
const sizes: Record<string, number> = {};

beforeEach(() => {
  vi.resetAllMocks();
  pickers.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (uri: string) => ({ blob: async () => new Blob([new Uint8Array(sizes[uri] ?? 1)]) })),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('pickImageAttachments', () => {
  it('CA1: prepara cada imagen como Blob con el MIME y el tamaño reales', async () => {
    sizes['file:///a.png'] = 2048;
    pickers.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///a.png', fileName: 'a.png', mimeType: 'image/png', fileSize: 999 }],
    });

    const result = await pickImageAttachments(0);

    expect(result.problem).toBeNull();
    expect(result.files).toHaveLength(1);
    expect(result.files[0]).toMatchObject({
      name: 'a.png',
      contentType: 'image/png',
      // El del Blob (lo que se sube y media firma), no el fileSize del picker.
      sizeBytes: 2048,
      previewUrl: 'file:///a.png',
    });
    expect(result.files[0]!.body).toBeInstanceOf(Blob);
    expect((result.files[0]!.body as Blob).type).toBe('image/png');
  });

  it('CA2: rechaza un formato no permitido (HEIC) con un error descriptivo', async () => {
    pickers.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///b.heic', fileName: 'b.heic', mimeType: 'image/heic' }],
    });

    const result = await pickImageAttachments(0);

    expect(result.files).toEqual([]);
    expect(result.problem).toBe(
      'No se puede adjuntar "b.heic": solo se permiten imágenes JPG, PNG, WebP o GIF, videos MP4, WebM o MOV, y archivos PDF, TXT, ZIP, DOCX o XLSX.',
    );
  });

  it('acepta videos de la galería, sin vista previa', async () => {
    sizes['file:///clip.mov'] = 3 * MB;
    pickers.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///clip.mov', fileName: 'clip.mov', mimeType: 'video/quicktime', type: 'video' }],
    });

    const result = await pickImageAttachments(0);

    expect(pickers.launchImageLibraryAsync).toHaveBeenCalledWith(
      expect.objectContaining({ mediaTypes: ['images', 'videos'] }),
    );
    expect(result.files[0]).toMatchObject({ contentType: 'video/quicktime', sizeBytes: 3 * MB });
    expect(result.files[0]!.previewUrl).toBeUndefined();
  });

  it('CA3: un video de más de 10 MB se rechaza', async () => {
    sizes['file:///largo.mp4'] = 12 * MB;
    pickers.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///largo.mp4', fileName: 'largo.mp4', mimeType: 'video/mp4', type: 'video' }],
    });

    const result = await pickImageAttachments(0);

    expect(result.files).toEqual([]);
    expect(result.problem).toBe('"largo.mp4" pesa 12 MB: el máximo es 10 MB por archivo. Con Premium podés subir archivos de hasta 50 MB.');
  });

  it('sin permiso no abre la galería', async () => {
    pickers.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: false });

    expect(await pickImageAttachments(0)).toMatchObject({ files: [], denied: true });
    expect(pickers.launchImageLibraryAsync).not.toHaveBeenCalled();
  });
});

describe('pickDocumentAttachments', () => {
  it('CA3: rechaza un PDF de más de 10 MB y acepta el resto', async () => {
    sizes['file:///grande.pdf'] = 11 * MB;
    sizes['file:///chico.pdf'] = 1000;
    pickers.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///grande.pdf', name: 'grande.pdf', mimeType: 'application/pdf' },
        { uri: 'file:///chico.pdf', name: 'chico.pdf', mimeType: 'application/pdf' },
      ],
    });

    const result = await pickDocumentAttachments(0);

    expect(result.problem).toBe('"grande.pdf" pesa 11 MB: el máximo es 10 MB por archivo. Con Premium podés subir archivos de hasta 50 MB.');
    expect(result.files.map((file) => file.name)).toEqual(['chico.pdf']);
    expect(result.files[0]!.previewUrl).toBeUndefined();
  });

  it('CA3 Premium: un archivo de 20 MB entra con Premium y se rechaza sin él', async () => {
    sizes['file:///medio.pdf'] = 20 * MB;
    pickers.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///medio.pdf', name: 'medio.pdf', mimeType: 'application/pdf' }],
    });

    const free = await pickDocumentAttachments(0, false);
    expect(free.files).toHaveLength(0);
    expect(free.problem).toContain('Premium');

    const premium = await pickDocumentAttachments(0, true);
    expect(premium.problem).toBeNull();
    expect(premium.files.map((file) => file.name)).toEqual(['medio.pdf']);
  });

  it('CA3 Premium: más de 50 MB se rechaza incluso con Premium', async () => {
    sizes['file:///enorme.zip'] = 51 * MB;
    pickers.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///enorme.zip', name: 'enorme.zip', mimeType: 'application/zip' }],
    });

    const result = await pickDocumentAttachments(0, true);

    expect(result.files).toHaveLength(0);
    expect(result.problem).toContain('el máximo es 50 MB');
  });

  it('acepta los formatos extra por MIME o por extensión', async () => {
    pickers.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///a.txt', name: 'a.txt', mimeType: null },
        { uri: 'file:///b.docx', name: 'b.docx', mimeType: null },
        { uri: 'file:///c.xlsx', name: 'c.xlsx', mimeType: null },
        { uri: 'file:///d.zip', name: 'd.zip', mimeType: 'application/zip' },
      ],
    });

    const result = await pickDocumentAttachments(0);

    expect(result.problem).toBeNull();
    expect(result.files).toHaveLength(4);
  });

  it('CA2: un .exe se rechaza con el listado de formatos', async () => {
    pickers.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///v.exe', name: 'v.exe', mimeType: 'application/x-msdownload' }],
    });

    const result = await pickDocumentAttachments(0);

    expect(result.files).toHaveLength(0);
    expect(result.problem).toContain('No se puede adjuntar "v.exe"');
  });

  it('sin MIME deduce el tipo por la extensión', async () => {
    pickers.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///x.pdf', name: 'apunte.pdf', mimeType: null }],
    });

    const result = await pickDocumentAttachments(0);

    expect(result.files[0]).toMatchObject({ contentType: 'application/pdf' });
  });

  it('respeta el tope de 10 adjuntos por mensaje', async () => {
    pickers.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///1.pdf', name: '1.pdf', mimeType: 'application/pdf' },
        { uri: 'file:///2.pdf', name: '2.pdf', mimeType: 'application/pdf' },
      ],
    });

    const result = await pickDocumentAttachments(9);

    expect(result.files).toHaveLength(1);
    expect(result.problem).toBe('Podés adjuntar hasta 10 archivos por mensaje.');
  });
});
