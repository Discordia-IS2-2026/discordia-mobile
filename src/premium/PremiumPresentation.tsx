import { StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { FileUp, Gem, Smile, Sparkles } from "lucide-react-native";
import { ATTACHMENT_RULES, formatFileSize } from "@discordia/core";
import { colors, premiumGradient, radius, spacing } from "../theme";

// Copy and icon meanings from discordia-web/features/premium/premiumBenefits.ts.
const benefits = [
  {
    title: `Adjuntos de hasta ${formatFileSize(ATTACHMENT_RULES.premiumMaxBytes)}`,
    description: `Subí archivos de hasta ${formatFileSize(ATTACHMENT_RULES.premiumMaxBytes)} (el límite estándar es ${formatFileSize(ATTACHMENT_RULES.maxBytes)}).`,
    Icon: FileUp,
  },
  {
    title: "Emojis animados",
    description: "Usá emojis GIF en tus mensajes y reacciones.",
    Icon: Sparkles,
  },
  {
    title: "Tus emojis en todos lados",
    description:
      "Usá los emojis personalizados de cualquier servidor del que seas miembro, en cualquier servidor.",
    Icon: Smile,
  },
  {
    title: "Insignia Premium",
    description: "Mostrá la insignia Premium en tu perfil.",
    Icon: Gem,
  },
];

export function PremiumHero() {
  return (
    <LinearGradient
      colors={premiumGradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.hero}
    >
      <View style={styles.diamond} accessible={false}>
        <Gem size={30} color={colors.textStrong} />
      </View>
      <Text accessibilityRole="header" style={styles.title}>
        Discordia Premium
      </Text>
      <Text style={styles.description}>
        Más expresión, más espacio y beneficios en toda la comunidad.
      </Text>
    </LinearGradient>
  );
}

export function PremiumBenefits() {
  return (
    <View style={styles.benefits}>
      {benefits.map(({ title, description, Icon }) => (
        <View key={title} style={styles.benefit}>
          <View style={styles.icon} accessible={false}>
            <Icon size={22} color={colors.premiumIcon} />
          </View>
          <View style={styles.copy}>
            <Text style={styles.benefitTitle}>{title}</Text>
            <Text style={styles.benefitDescription}>{description}</Text>
          </View>
        </View>
      ))}
      <Text style={styles.footnote}>
        Los beneficios están disponibles mientras el plan esté activo.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { padding: spacing.xl, gap: spacing.md, borderRadius: radius.lg },
  diamond: {
    width: 56,
    height: 56,
    borderRadius: radius.lg,
    backgroundColor: "#ffffff26",
    borderWidth: 1,
    borderColor: "#ffffff33",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 26, fontWeight: "800", color: colors.textStrong },
  description: { fontSize: 14, lineHeight: 22, color: colors.textStrong },
  benefits: { gap: spacing.sm },
  benefit: {
    flexDirection: "row",
    alignItems: "flex-start",
    padding: spacing.lg,
    gap: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.premiumSurface,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1, minWidth: 0, gap: spacing.xs },
  benefitTitle: { fontSize: 14, fontWeight: "700", color: colors.textStrong },
  benefitDescription: {
    fontSize: 12,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  footnote: {
    fontSize: 11,
    lineHeight: 17,
    color: colors.textSecondary,
    paddingHorizontal: spacing.xs,
  },
});
