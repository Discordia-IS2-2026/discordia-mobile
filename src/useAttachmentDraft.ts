import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';

import type { AttachmentFile } from '@discordia/core';

import { usePremium } from './premium/PremiumProvider';
import { pickDocumentAttachments, pickImageAttachments } from './attachmentPicker';
import type { PickAttachmentsResult } from './attachmentPicker';

/**
 * Adjuntos elegidos en el composer antes de enviar. `pick` ofrece galería o
 * archivo; lo que no sirve (CA2 formato, CA3 tamaño) se avisa con el motivo.
 */
export function useAttachmentDraft() {
  const isPremium = usePremium()?.isPremium ?? false;
  const [attachments, setAttachments] = useState<AttachmentFile[]>([]);
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;

  const apply = useCallback((result: PickAttachmentsResult) => {
    if (result.denied) {
      Alert.alert('Sin acceso a tus fotos', 'Permití el acceso a la galería para adjuntar imágenes.');
      return;
    }
    if (result.files.length > 0) setAttachments((current) => [...current, ...result.files]);
    if (result.problem) Alert.alert('No se pudo adjuntar', result.problem);
  }, []);

  const run = useCallback(
    async (picker: (alreadyPicked: number, isPremium: boolean) => Promise<PickAttachmentsResult>) => {
      try {
        apply(await picker(attachmentsRef.current.length, isPremium));
      } catch {
        Alert.alert('No se pudo adjuntar', 'No pudimos leer el archivo. Intentá de nuevo.');
      }
    },
    [apply, isPremium],
  );

  const pick = useCallback(() => {
    Alert.alert('Adjuntar', isPremium
        ? 'Imágenes, videos, PDF, TXT, ZIP, DOCX o XLSX de hasta 50 MB (Premium).'
        : 'Imágenes, videos, PDF, TXT, ZIP, DOCX o XLSX de hasta 10 MB. Con Premium, hasta 50 MB.', [
      { text: 'Foto o video', onPress: () => void run(pickImageAttachments) },
      { text: 'Archivo', onPress: () => void run(pickDocumentAttachments) },
      { text: 'Cancelar', style: 'cancel' },
    ]);
  }, [run, isPremium]);

  const remove = useCallback((id: string) => {
    setAttachments((current) => current.filter((item) => item.id !== id));
  }, []);

  /** Devuelve lo elegido para enviarlo y vacía la bandeja. */
  const take = useCallback((): AttachmentFile[] => {
    const taken = attachmentsRef.current;
    attachmentsRef.current = [];
    setAttachments([]);
    return taken;
  }, []);

  return { attachments, pick, remove, take };
}
