import { useCallback, useState } from 'react';
import type { LayoutChangeEvent, TextInputContentSizeChangeEvent, TextStyle } from 'react-native';

export const COMPOSER_FONT_SIZE = 13;
export const COMPOSER_LINE_HEIGHT = 20;
const COMPOSER_INPUT_PADDING = 6;
/** Alto de una línea del campo (20 + 6 + 6) y de los botones al lado: todo mide lo mismo. */
export const COMPOSER_CONTROL_SIZE = COMPOSER_LINE_HEIGHT + COMPOSER_INPUT_PADDING * 2;
/** Aire entre la píldora y lo de arriba (último mensaje) y abajo (borde o teclado). */
export const COMPOSER_EDGE_GAP = 8;
/** 32 + 4 por lado: área táctil de 40×40 sin agrandar los botones en celulares angostos. */
export const COMPOSER_HIT_SLOP = 4;

/**
 * El campo de la caja de mensajes (canales, hilos y MDs): arranca en una línea del alto
 * de los botones y crece hasta ~5 líneas; después hace scroll. Sin el padding ni el
 * interlineado extra de la fuente de Android, que lo hacían más alto que los botones.
 */
export const composerInputStyle: TextStyle = {
  flex: 1,
  minWidth: 0,
  minHeight: COMPOSER_CONTROL_SIZE,
  maxHeight: COMPOSER_LINE_HEIGHT * 5 + COMPOSER_INPUT_PADDING * 2,
  paddingHorizontal: 0,
  paddingTop: COMPOSER_INPUT_PADDING,
  paddingBottom: COMPOSER_INPUT_PADDING,
  fontSize: COMPOSER_FONT_SIZE,
  lineHeight: COMPOSER_LINE_HEIGHT,
  includeFontPadding: false,
  textAlignVertical: 'center',
  backgroundColor: 'transparent',
};

// Ancho promedio de un carácter respecto del tamaño de letra. Un poco más que el real
// (≈0.5) para cortar antes de tiempo y nunca pasar a dos líneas.
const CHAR_WIDTH_RATIO = 0.58;

/**
 * Un TextInput `multiline` de Android no corta el placeholder con "…": si no entra en
 * el ancho, salta a otra línea y la caja vacía crece. Lo cortamos a mano según el ancho
 * medido del campo. Sin ancho (todavía sin medir) lo devuelve entero.
 */
export function fitPlaceholder(text: string, width: number | null, fontSize: number): string {
  if (!width || width <= 0) return text;
  const maxChars = Math.floor(width / (fontSize * CHAR_WIDTH_RATIO));
  if (text.length <= maxChars) return text;
  if (maxChars <= 1) return '…';
  return `${text.slice(0, maxChars - 1).trimEnd()}…`;
}

/** Si el contenido ocupa más de una línea, comparado con el alto medido con el campo vacío. */
export function isGrown(height: number, oneLineHeight: number | null): boolean {
  return oneLineHeight !== null && height > oneLineHeight + COMPOSER_LINE_HEIGHT / 2;
}

/**
 * Lo que necesita la caja de mensajes para empezar en una línea: el ancho del campo (para
 * cortar el placeholder) y si el texto ya creció (botones abajo) o no (centrados).
 */
export function useComposerLayout(empty: boolean) {
  const [inputWidth, setInputWidth] = useState<number | null>(null);
  const [oneLineHeight, setOneLineHeight] = useState<number | null>(null);
  const [contentHeight, setContentHeight] = useState(0);

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    setInputWidth(event.nativeEvent.layout.width);
  }, []);
  const onContentSizeChange = useCallback(
    (event: TextInputContentSizeChangeEvent) => {
      const { height } = event.nativeEvent.contentSize;
      setContentHeight(height);
      if (empty) setOneLineHeight(height);
    },
    [empty],
  );

  return {
    inputWidth,
    grown: !empty && isGrown(contentHeight, oneLineHeight),
    onLayout,
    onContentSizeChange,
  };
}
