// Stub para los tests de jsdom: expo-document-picker es un módulo nativo y no se
// puede cargar en vitest. Sin comportamiento real: los tests que eligen archivos lo mockean.

export const getDocumentAsync = async () => ({ canceled: true, assets: null });
