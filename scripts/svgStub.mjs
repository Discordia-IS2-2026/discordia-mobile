// Stub para los tests de jsdom: react-native-svg importa react-native (Flow), que
// vitest no puede parsear. Lo usa GoogleIcon (botón de Google en el login); los
// tests no verifican el dibujo.
const Shape = () => null;

export default Shape;
export const Svg = Shape;
export const Path = Shape;
export const Circle = Shape;
export const Line = Shape;
export const Polyline = Shape;
export const Text = Shape;
