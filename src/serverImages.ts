import { MEDIA_IMAGE_RULES, mediaApi, mediaUploadProblem } from '@discordia/core';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

export type ServerImageField = 'iconUrl' | 'bannerUrl';

/**
 * Ícono 1:1 (como se ve en el rail) y banner 16:9, con los mismos topes que la web:
 * la imagen final se achica a esto y nunca se agranda.
 */
export const SERVER_IMAGE_SPECS = {
  iconUrl: { purpose: 'server_icon', aspect: [1, 1], maxWidth: 512, maxHeight: 512 },
  bannerUrl: { purpose: 'server_banner', aspect: [16, 9], maxWidth: 1600, maxHeight: 900 },
} as const satisfies Record<
  ServerImageField,
  {
    purpose: 'server_icon' | 'server_banner';
    aspect: [number, number];
    maxWidth: number;
    maxHeight: number;
  }
>;

/** Calidad alta, como la web: el ícono y el banner se ven grandes. */
const QUALITY = 0.92;

/** Imagen lista para subir: ya recortada, achicada y en WebP o JPEG. */
export interface PreparedServerImage {
  uri: string;
  contentType: string;
  sizeBytes: number;
  blob: Blob;
}

export type PickServerImageResult =
  | { status: 'cancelled' }
  | { status: 'denied' }
  | { status: 'invalid' }
  | { status: 'tooBig' }
  | { status: 'picked'; image: PreparedServerImage };

const EXTENSION_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/** MIME de la imagen elegida: el del picker, o el de la extensión si no lo informa. */
function pickedType(asset: ImagePicker.ImagePickerAsset): string | null {
  if (asset.mimeType) return asset.mimeType === 'image/jpg' ? 'image/jpeg' : asset.mimeType;
  const extension = (asset.fileName ?? asset.uri).split('?')[0]?.split('.').pop()?.toLowerCase();
  return (extension && EXTENSION_TYPES[extension]) || null;
}

/**
 * Encuadra a la proporción pedida (en iOS el editor del picker solo recorta
 * cuadrado), achica a los topes y guarda en WebP. iOS sale en JPEG: es el formato
 * que el manipulador genera ahí con seguridad.
 */
async function prepare(
  asset: ImagePicker.ImagePickerAsset,
  field: ServerImageField,
): Promise<PreparedServerImage> {
  const { aspect, maxWidth, maxHeight } = SERVER_IMAGE_SPECS[field];
  const context = ImageManipulator.manipulate(asset.uri);
  let { width, height } = asset;
  if (width > 0 && height > 0) {
    const target = aspect[0] / aspect[1];
    if (Math.abs(width / height - target) > 0.01) {
      const cropWidth = Math.round(Math.min(width, height * target));
      const cropHeight = Math.round(Math.min(height, width / target));
      context.crop({
        originX: Math.round((width - cropWidth) / 2),
        originY: Math.round((height - cropHeight) / 2),
        width: cropWidth,
        height: cropHeight,
      });
      width = cropWidth;
      height = cropHeight;
    }
    const scale = Math.min(1, maxWidth / width, maxHeight / height);
    if (scale < 1) {
      context.resize({ width: Math.round(width * scale), height: Math.round(height * scale) });
    }
  }
  const rendered = await context.renderAsync();
  const format = Platform.OS === 'android' ? SaveFormat.WEBP : SaveFormat.JPEG;
  const saved = await rendered.saveAsync({ compress: QUALITY, format });
  const contentType = format === SaveFormat.WEBP ? 'image/webp' : 'image/jpeg';
  // Como el avatar: un PUT firmado necesita un Blob con el mismo MIME que se firmó.
  const file = await (await fetch(saved.uri)).blob();
  const blob = new Blob([file], { type: contentType });
  return { uri: saved.uri, contentType, sizeBytes: blob.size, blob };
}

/**
 * Abre la galería con el editor nativo en la proporción de la imagen. El formato
 * (JPEG, PNG o WebP) se valida apenas vuelve el picker, antes de procesarla; los
 * 5 MB, sobre la imagen ya recortada y achicada, así una foto grande del celular
 * pasa. Lanza si no se pudo procesar.
 */
export async function pickServerImage(field: ServerImageField): Promise<PickServerImageResult> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) return { status: 'denied' };
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [...SERVER_IMAGE_SPECS[field].aspect],
    quality: 1,
  });
  const asset = result.assets?.[0];
  if (result.canceled || !asset) return { status: 'cancelled' };

  const { purpose } = SERVER_IMAGE_SPECS[field];
  const type = pickedType(asset);
  if (!type || !MEDIA_IMAGE_RULES[purpose].types.includes(type)) return { status: 'invalid' };

  const image = await prepare(asset, field);
  if (mediaUploadProblem(purpose, { contentType: image.contentType, sizeBytes: image.sizeBytes })) {
    return { status: 'tooBig' };
  }
  return { status: 'picked', image };
}

/** Sube la imagen preparada (presign + PUT) y devuelve la URL pública para el PATCH. */
export const uploadServerImage = (field: ServerImageField, image: PreparedServerImage) =>
  mediaApi.uploadImage(
    SERVER_IMAGE_SPECS[field].purpose,
    { contentType: image.contentType, sizeBytes: image.sizeBytes },
    image.blob,
  );
