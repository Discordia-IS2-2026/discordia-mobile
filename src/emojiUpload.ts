import {
  ApiError,
  EMOJI_RULES,
  MediaUploadRejectedError,
  emojiFileProblem,
  suggestEmojiName,
  uploadServerEmoji,
} from '@discordia/core';
import type { ServerEmoji } from '@discordia/core';

/** Imagen elegida con expo-image-picker. */
export interface PickedEmoji {
  uri: string;
  mimeType?: string | null;
  fileSize?: number | null;
  fileName?: string | null;
}

const UPLOAD_FAILED_MESSAGE = 'No pudimos subir el emoji. Revisá tu conexión e intentá de nuevo.';

/** El picker de Android a veces informa `image/jpg`; el resto sale de la extensión. */
export function pickedEmojiType(picked: PickedEmoji): string {
  if (picked.mimeType) return picked.mimeType === 'image/jpg' ? 'image/jpeg' : picked.mimeType;
  const extension = (picked.fileName ?? picked.uri).split('.').pop()?.toLowerCase();
  if (extension === 'gif') return 'image/gif';
  if (extension === 'webp') return 'image/webp';
  if (extension === 'png') return 'image/png';
  return 'application/octet-stream';
}

/** CA2: formato o tamaño inválidos se avisan al elegir, sin subir nada. */
export function pickedEmojiProblem(picked: PickedEmoji): string | null {
  return emojiFileProblem({ contentType: pickedEmojiType(picked), sizeBytes: picked.fileSize ?? 0 });
}

export const pickedEmojiName = (picked: PickedEmoji): string =>
  suggestEmojiName(picked.fileName ?? picked.uri.split('/').pop() ?? 'emoji');

/**
 * Sube el emoji (presign + PUT, igual que el avatar) y lo registra en servers.
 * El PUT firmado necesita el archivo como Blob con el MIME firmado y su tamaño real.
 */
export async function uploadPickedEmoji(
  serverId: string,
  name: string,
  picked: PickedEmoji,
  current: { emojis: readonly ServerEmoji[]; capacity: number },
): Promise<ServerEmoji> {
  const contentType = pickedEmojiType(picked);
  let blob: Blob;
  try {
    const file = await (await fetch(picked.uri)).blob();
    blob = new Blob([file], { type: contentType });
  } catch {
    throw new Error(UPLOAD_FAILED_MESSAGE);
  }
  if (blob.size > EMOJI_RULES.maxBytes) throw new MediaUploadRejectedError('El emoji puede pesar hasta 5 MB.');
  try {
    return await uploadServerEmoji(serverId, name, { contentType, sizeBytes: blob.size }, blob, current);
  } catch (caught) {
    if (caught instanceof ApiError || caught instanceof MediaUploadRejectedError) throw caught;
    throw new Error(UPLOAD_FAILED_MESSAGE);
  }
}
