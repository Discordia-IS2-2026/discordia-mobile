import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';

/**
 * Si el teclado está abierto. Con el teclado arriba, el área de gestos de abajo queda
 * tapada: la caja de mensajes no le suma ese margen (si no, queda un hueco sobre el teclado).
 */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return open;
}
