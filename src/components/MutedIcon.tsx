import Feather from "@expo/vector-icons/Feather";
import { View } from "react-native";

import { colors } from "../theme";

/**
 * Campana tachada (silenciado): Feather "bell-off", el mismo trazo que el ícono de
 * la web, con el gris de los íconos atenuados (colors.textMuted; el badge del rail
 * usa uno más claro para leerse sobre el fondo oscuro).
 */
export function MutedIcon({
  size = 15,
  color = colors.textMuted,
}: {
  size?: number;
  color?: string;
}) {
  return (
    <View accessible accessibilityLabel="Silenciado">
      <Feather color={color} name="bell-off" size={size} />
    </View>
  );
}
