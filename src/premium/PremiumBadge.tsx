import { View } from "react-native";
import { Crown } from "lucide-react-native";
import { colors } from "../theme";
import { usePremium } from "./PremiumProvider";

export function PremiumBadge() {
  const premium = usePremium();
  if (!premium?.isPremium) return null;
  return (
    <View accessible accessibilityLabel="Discordia Premium">
      <Crown size={18} color={colors.accentSoft} />
    </View>
  );
}
