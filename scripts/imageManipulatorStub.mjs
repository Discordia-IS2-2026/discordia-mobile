// Stub para los tests de jsdom: expo-image-manipulator es un módulo nativo. Solo lo que
// usa src/serverImages.ts; los tests que recortan imágenes lo mockean.

export const SaveFormat = Object.freeze({ JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' });

export const ImageManipulator = {
  manipulate: () => {
    throw new Error('expo-image-manipulator no está disponible en los tests');
  },
};
