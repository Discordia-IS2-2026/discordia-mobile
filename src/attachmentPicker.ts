import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';

import {
  ATTACHMENT_RULES,
  attachmentProblem,
  newUUID,
  normalizeAttachmentType,
  tooManyAttachmentsMessage,
} from '@discordia/core';
import type { AttachmentFile } from '@discordia/core';

/** Lo que devuelven los dos pickers, normalizado. */
interface PickedAsset {
  uri: string;
  name: string;
  mimeType?: string | null;
}

export interface PickAttachmentsResult {
  files: AttachmentFile[];
  /** Primer motivo de rechazo (CA2 formato, CA3 tamaño, o demasiados), o null. */
  problem: string | null;
  /** Sin permiso para la galería. */
  denied?: boolean;
}

const EXTENSION_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  gif: 'image/gif',
  txt: 'text/plain',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const typeFor = (asset: PickedAsset): string => {
  const declared = normalizeAttachmentType(asset.mimeType);
  if (declared) return declared;
  const extension = asset.name.split('.').pop()?.toLowerCase() ?? '';
  return EXTENSION_TYPES[extension] ?? '';
};

/**
 * Lee el archivo como Blob con el MIME que se va a firmar: un PUT a una URL
 * prefirmada necesita el Blob (no { uri, type, name }), y el tamaño que se declara
 * tiene que ser el del Blob, porque media firma el ContentLength (ver avatarUpload).
 */
async function toAttachment(asset: PickedAsset, contentType: string): Promise<AttachmentFile> {
  const raw = await (await fetch(asset.uri)).blob();
  const body = new Blob([raw], { type: contentType });
  return {
    id: newUUID(),
    name: asset.name,
    contentType,
    sizeBytes: body.size,
    body,
    ...(contentType.startsWith('image/') ? { previewUrl: asset.uri } : {}),
  };
}

/** Valida y prepara lo elegido; respeta el tope de adjuntos por mensaje. */
async function prepare(
  assets: PickedAsset[],
  alreadyPicked: number,
  isPremium: boolean,
): Promise<PickAttachmentsResult> {
  const files: AttachmentFile[] = [];
  let problem: string | null = null;
  for (const asset of assets) {
    const contentType = typeFor(asset);
    // Formato primero (sin leer el archivo); el tamaño, sobre el Blob real.
    const formatProblem = attachmentProblem({ name: asset.name, contentType, sizeBytes: 0 }, isPremium);
    if (formatProblem) {
      problem ??= formatProblem;
      continue;
    }
    if (alreadyPicked + files.length >= ATTACHMENT_RULES.maxCount) {
      problem ??= tooManyAttachmentsMessage();
      break;
    }
    const file = await toAttachment(asset, contentType);
    const sizeProblem = attachmentProblem(file, isPremium);
    if (sizeProblem) {
      problem ??= sizeProblem;
      continue;
    }
    files.push(file);
  }
  return { files, problem };
}

const nameFromUri = (uri: string, fallback: string) =>
  decodeURIComponent(uri.split('/').pop() ?? '') || fallback;

/** Fotos, imágenes o videos de la galería (varios a la vez). */
export async function pickImageAttachments(
  alreadyPicked: number,
  isPremium = false,
): Promise<PickAttachmentsResult> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) return { files: [], problem: null, denied: true };
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images', 'videos'],
    allowsMultipleSelection: true,
    selectionLimit: Math.max(1, ATTACHMENT_RULES.maxCount - alreadyPicked),
    quality: 1,
  });
  if (result.canceled) return { files: [], problem: null };
  return prepare(
    result.assets.map((asset) => ({
      uri: asset.uri,
      name: asset.fileName ?? nameFromUri(asset.uri, asset.type === 'video' ? 'video.mp4' : 'imagen.jpg'),
      mimeType: asset.mimeType,
    })),
    alreadyPicked,
    isPremium,
  );
}

/** Archivos (PDF, TXT, ZIP, Office, imágenes o videos) desde el selector de documentos del sistema. */
export async function pickDocumentAttachments(
  alreadyPicked: number,
  isPremium = false,
): Promise<PickAttachmentsResult> {
  const result = await DocumentPicker.getDocumentAsync({
    type: [...ATTACHMENT_RULES.types],
    multiple: true,
    copyToCacheDirectory: true,
  });
  if (result.canceled) return { files: [], problem: null };
  return prepare(
    result.assets.map((asset) => ({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType })),
    alreadyPicked,
    isPremium,
  );
}
