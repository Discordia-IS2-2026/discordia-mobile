import { ApiError, mediaApi } from '@discordia/core';

/** Mismos limites que discordia-media (config.py): 5 MB y JPG, PNG o WebP. */
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
const UPLOAD_FAILED_MESSAGE =
  'No pudimos subir la foto. Revisá tu conexión e intentá de nuevo.';
export const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export interface PickedAvatar {
  uri: string;
  mimeType?: string | null;
  fileSize?: number | null;
}

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** Motivo por el que la foto no sirve (para avisar al elegirla), o null si sirve. */
export function avatarProblem(picked: PickedAvatar): string | null {
  if (!AVATAR_TYPES.includes(normalizedType(picked))) return 'Elegí una imagen JPG, PNG o WebP.';
  if (picked.fileSize && picked.fileSize > AVATAR_MAX_BYTES) return 'La imagen supera los 5 MB.';
  return null;
}

const normalizedType = (picked: PickedAvatar) =>
  picked.mimeType === 'image/jpg' ? 'image/jpeg' : (picked.mimeType ?? 'image/jpeg');

/**
 * Sube la foto elegida al almacenamiento (presign + PUT, igual que la web) y devuelve la URL
 * publica para guardarla en el perfil. Lanza un Error con el motivo si la foto no sirve.
 */
export async function uploadAvatar(picked: PickedAvatar): Promise<string> {
  const contentType = normalizedType(picked);
  const problem = avatarProblem(picked);
  if (problem) throw new Error(problem);

  // Un PUT directo a una URL firmada necesita el archivo como Blob: el objeto { uri, type, name }
  // es el formato de multipart y en un PUT no se envía bien en React Native.
  // El blob de un archivo local llega sin MIME type; React Native manda ese type como Content-Type
  // y tiene que coincidir con el que se firmó, o el almacenamiento responde SignatureDoesNotMatch.
  const file = await (await fetch(picked.uri)).blob();
  const blob = new Blob([file], { type: contentType });
  // media firma el tamaño declarado (ContentLength): tiene que ser el del body
  // que se sube, no el fileSize que informó el picker (puede no coincidir).
  const sizeBytes = blob.size;
  if (sizeBytes > AVATAR_MAX_BYTES) throw new Error('La imagen supera los 5 MB.');

  const presign = await mediaApi.presignAvatar({ contentType, sizeBytes });
  try {
    await mediaApi.uploadToPresignedUrl(presign, blob, contentType);
  } catch (caught) {
    if (caught instanceof ApiError) throw caught;
    throw new Error(UPLOAD_FAILED_MESSAGE);
  }
  return presign.public_url;
}
