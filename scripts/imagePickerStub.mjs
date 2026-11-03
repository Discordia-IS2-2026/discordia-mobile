// Stub para los tests de jsdom: expo-image-picker es un módulo nativo y no se puede
// cargar en vitest. Sin comportamiento real: los tests que eligen imágenes lo mockean.

export const requestMediaLibraryPermissionsAsync = async () => ({ granted: false });
export const launchImageLibraryAsync = async () => ({ canceled: true, assets: null });
