import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const media = vi.hoisted(() => ({
  presignAvatar: vi.fn(),
  uploadToPresignedUrl: vi.fn(),
}));

vi.mock('@discordia/core', () => ({ mediaApi: media }));

const { avatarProblem, uploadAvatar, AVATAR_MAX_BYTES } = await import('../src/avatarUpload');

beforeEach(() => {
  media.presignAvatar.mockReset();
  media.uploadToPresignedUrl.mockReset();
  media.presignAvatar.mockResolvedValue({
    upload_url: 'https://bucket/put',
    public_url: 'https://cdn/avatar.png',
  });
  vi.stubGlobal('fetch', vi.fn(async () => ({ blob: async () => new Blob(['12345']) })));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('avatarProblem', () => {
  it('acepta JPG, PNG y WebP dentro de 5 MB', () => {
    expect(avatarProblem({ uri: 'a', mimeType: 'image/png', fileSize: 1000 })).toBeNull();
    expect(avatarProblem({ uri: 'a', mimeType: 'image/webp', fileSize: 1000 })).toBeNull();
    expect(avatarProblem({ uri: 'a', mimeType: 'image/jpg', fileSize: 1000 })).toBeNull();
  });

  it('rechaza otros formatos (GIF, HEIC)', () => {
    expect(avatarProblem({ uri: 'a', mimeType: 'image/gif', fileSize: 1000 })).toMatch(/JPG, PNG o WebP/);
    expect(avatarProblem({ uri: 'a', mimeType: 'image/heic', fileSize: 1000 })).toMatch(/JPG, PNG o WebP/);
  });

  it('rechaza imágenes de más de 5 MB', () => {
    expect(avatarProblem({ uri: 'a', mimeType: 'image/png', fileSize: AVATAR_MAX_BYTES + 1 })).toMatch(/5 MB/);
  });
});

describe('uploadAvatar', () => {
  it('pide la URL firmada, sube el archivo y devuelve la URL publica', async () => {
    const url = await uploadAvatar({ uri: 'file:///foto.png', mimeType: 'image/png', fileSize: 2048 });

    // Se declara el tamaño del blob que se sube (media lo firma), no el fileSize del picker.
    expect(media.presignAvatar).toHaveBeenCalledWith({ contentType: 'image/png', sizeBytes: 5 });
    expect(media.uploadToPresignedUrl).toHaveBeenCalledWith(
      { upload_url: 'https://bucket/put', public_url: 'https://cdn/avatar.png' },
      expect.any(Blob),
      'image/png',
    );
    expect(url).toBe('https://cdn/avatar.png');
  });

  it('manda el archivo como blob, no como objeto multipart', async () => {
    await uploadAvatar({ uri: 'file:///foto.png', mimeType: 'image/png', fileSize: 2048 });

    const [, body] = media.uploadToPresignedUrl.mock.calls[0];
    expect(body).toBeInstanceOf(Blob);
    expect((body as Blob).type).toBe('image/png');
  });

  it('no pide nada si el formato no sirve', async () => {
    await expect(uploadAvatar({ uri: 'x', mimeType: 'image/gif', fileSize: 10 })).rejects.toThrow(/JPG, PNG o WebP/);
    expect(media.presignAvatar).not.toHaveBeenCalled();
  });

  it('si el selector no informa el tamaño, lo mide antes de pedir la URL', async () => {
    await uploadAvatar({ uri: 'file:///x.jpg', mimeType: 'image/jpeg', fileSize: null });
    expect(media.presignAvatar).toHaveBeenCalledWith({ contentType: 'image/jpeg', sizeBytes: 5 });
  });
});
