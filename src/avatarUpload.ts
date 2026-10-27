import { mediaApi } from '@discordia/core';

/** Mismos limites que discordia-media (config.py): 5 MB y JPG, PNG o WebP. */
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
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

  // Si el selector no informa el tamano, se mide el archivo antes de pedir la URL de subida.
  const sizeBytes = picked.fileSize ?? (await (await fetch(picked.uri)).blob()).size;
  if (sizeBytes > AVATAR_MAX_BYTES) throw new Error('La imagen supera los 5 MB.');

  const presign = await mediaApi.presignAvatar({ contentType, sizeBytes });
  // En React Native el cuerpo del PUT es { uri, type, name } (lo arma discordia-core).
  await mediaApi.uploadToPresignedUrl(
    presign,
    { uri: picked.uri, type: contentType, name: `avatar.${EXTENSIONS[contentType]}` },
    contentType,
  );
  return presign.public_url;
}
