import Feather from "@expo/vector-icons/Feather";
import { View } from "react-native";

import { colors } from "../theme";

/**
 * Campana tachada (silenciado): Feather "bell-off", el mismo trazo que el ícono de
 * la web, con el gris de los íconos atenuados (colors.textMuted).
 */
export function MutedIcon({ size = 15 }: { size?: number }) {
  return (
    <View accessible accessibilityLabel="Silenciado">
      <Feather color={colors.textMuted} name="bell-off" size={size} />
    </View>
  );
}
