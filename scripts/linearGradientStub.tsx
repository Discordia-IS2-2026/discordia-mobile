// expo-linear-gradient es nativo: en jsdom, una caja sin dibujo (los tests no
// verifican el degradado). Los archivos que lo mockean aparte lo siguen pisando.
export { View as LinearGradient } from './nativeTestHost';
