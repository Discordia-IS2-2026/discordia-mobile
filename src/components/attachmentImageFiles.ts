import { Platform } from 'react-native';
import type { ViewableImage } from './AttachmentImage';

/** Public Media URLs: do not forward account tokens to storage or redirects. */
export async function exportAttachmentImage(image: ViewableImage, action: 'save' | 'share') {
  const [{ Directory, File, Paths }, Sharing] = await Promise.all([
    import('expo-file-system'), import('expo-sharing'),
  ]);
  if ((action === 'share' || Platform.OS !== 'android') && !await Sharing.isAvailableAsync())
    throw new Error('Sharing unavailable');
  const folder = new Directory(Paths.cache, `attachment-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  folder.create();
  try {
    const safeName = image.name.replace(/[^\p{L}\p{N}._ -]/gu, '_').replace(/^\.+/, '') || 'imagen';
    const extension = image.contentType === 'image/jpeg' ? 'jpg' : image.contentType.split('/')[1];
    const name = /\.(jpe?g|png|gif|webp)$/i.test(safeName) ? safeName : `${safeName}.${extension}`;
    const destination = new File(folder, name);
    const file = /^https?:\/\//i.test(image.uri)
      ? await File.downloadFileAsync(image.uri, destination)
      : new File(image.uri);
    if (action === 'save' && Platform.OS === 'android') {
      const directory = await Directory.pickDirectoryAsync();
      await file.copy(new File(directory, name));
    } else {
      // iOS offers Save to Files in the native share sheet, without photo access.
      await Sharing.shareAsync(file.uri, { mimeType: image.contentType, dialogTitle: action === 'save' ? 'Guardar imagen' : 'Compartir imagen' });
    }
  } finally {
    // Includes partially downloaded files after a failed Android transfer.
    folder.delete();
  }
}
