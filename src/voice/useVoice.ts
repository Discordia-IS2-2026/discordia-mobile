import { useContext } from 'react';

import { VoiceContext } from './VoiceContext';
import type { VoiceContextValue } from './VoiceContext';

export function useVoice(): VoiceContextValue {
  const context = useContext(VoiceContext);
  if (!context) {
    throw new Error('useVoice debe usarse dentro de <VoiceProvider>.');
  }
  return context;
}
