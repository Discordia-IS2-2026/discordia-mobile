import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Crown } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNav } from "../navigation";
import type { Route } from "../navigation";
import {
  canCancelRenewal,
  hasOpenSubscription,
  usePremium,
} from "../premium/PremiumProvider";
import { colors, radius, spacing } from "../theme";
import { ScreenBackButton } from "../components/ScreenBackButton";
import { RefreshButton } from "../components/RefreshButton";
import { formatMoney } from "../formatAmount";

/** Hosted checkout only. Returning to the app never grants paid coverage. */
export function PremiumScreen({ back }: { back?: Route }) {
  const premium = usePremium();
  const { go, registerGuard } = useNav();
  const insets = useSafeAreaInsets();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const refresh = premium?.refresh;
  useEffect(() => {
    void refresh?.(true);
  }, [refresh]);
  useEffect(() => {
    if (!premium?.busy) return;
    return registerGuard(() =>
      Alert.alert("Operación en curso", "Esperá a que termine antes de salir."),
    );
  }, [premium?.busy, registerGuard]);
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        go(back ?? { name: "profile" });
        return true;
      },
    );
    return () => subscription.remove();
  }, [go, back]);
  if (!premium) return null;
  const { plans, subscription, benefits, status, busy, isPremium } = premium;
  const selected = plans.find((plan) => plan.id === selectedId) ?? plans[0];
  const disabled = busy || premium.refreshing || status !== "ready";
  const cancellation = subscription?.cancellation;
  const cancelled =
    subscription?.renewalStatus === "CANCELED" ||
    cancellation?.status === "CONFIRMED";
  const awaiting =
    cancellation?.status === "PENDING_VERIFICATION" ||
    cancellation?.status === "REVIEW_REQUIRED";
  const pending = hasOpenSubscription(subscription);
  const date = benefits?.validUntil
    ? new Date(benefits.validUntil).toLocaleString("es-AR")
    : null;
  const confirmCancellation = () =>
    Alert.alert(
      "Cancelar renovación",
      `Se cancelarán las futuras renovaciones.${date ? ` Conservás la cobertura pagada hasta ${date}.` : ""} Un cobro ya iniciado puede completarse.`,
      [
        { text: "Volver", style: "cancel" },
        {
          text: "Cancelar renovación",
          style: "destructive",
          onPress: () => void premium.cancelRenewal(),
        },
      ],
      { cancelable: true },
    );
  return (
    <View
      style={[
        styles.screen,
        {
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      <ScreenBackButton
        disabled={busy}
        onPress={() => go(back ?? { name: "profile" })}
      />
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <Crown size={28} color={colors.accentSoft} />
        <Text style={styles.title}>Discordia Premium</Text>
        <Text style={styles.muted}>Insignia Premium para tu perfil.</Text>
        {status === "loading" && (
          <ActivityIndicator
            accessibilityLabel="Consultando Premium"
            color={colors.accent}
          />
        )}
        {status === "error" ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {premium.error} El estado de Premium no está confirmado.
          </Text>
        ) : (
          status === "ready" && (
            <View style={styles.card}>
              <Text style={styles.text}>
                {isPremium
                  ? "Premium vigente"
                  : "No tenés una suscripción Premium activa"}
              </Text>
              {date && (
                <Text style={styles.muted}>Cobertura pagada hasta {date}</Text>
              )}
              {pending && !isPremium && (
                <Text style={styles.muted}>
                  Tu suscripción está pendiente de pago o de confirmación.
                </Text>
              )}
              {cancelled && (
                <Text style={styles.muted}>Renovación cancelada.</Text>
              )}
              {subscription?.status === "FAILED" && (
                <Text style={styles.error}>
                  La contratación no se completó. Podés elegir un plan y volver
                  a intentarlo.
                </Text>
              )}
              {cancellation?.status === "FAILED" && (
                <Text style={styles.error}>
                  No se pudo cancelar la renovación. Podés volver a intentarlo.
                </Text>
              )}
              {awaiting && (
                <Text style={styles.muted}>
                  {cancellation?.status === "REVIEW_REQUIRED"
                    ? "Todavía no pudimos confirmar la cancelación. Podés volver a intentarlo."
                    : "Tu cancelación está pendiente de confirmación."}
                </Text>
              )}
            </View>
          )
        )}
        {premium.notice && (
          <Text accessibilityLiveRegion="polite" style={styles.muted}>
            {premium.notice}
          </Text>
        )}
        {status !== "error" && premium.error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {premium.error}
          </Text>
        )}
        <RefreshButton
          accessibilityLabel="Actualizar estado"
          busy={premium.refreshing}
          disabled={disabled && status !== "error"}
          onPress={() => void premium.refresh(true)}
        />
        {plans.length > 0 && <Text style={styles.heading}>Elegí tu plan</Text>}
        {plans.map((plan) => (
          <Pressable
            key={plan.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected?.id === plan.id, disabled }}
            disabled={disabled || pending || isPremium}
            onPress={() => setSelectedId(plan.id)}
            style={[styles.card, selected?.id === plan.id && styles.selected]}
          >
            <Text style={styles.text}>
              {selected?.id === plan.id ? "✓ " : ""}
              {plan.name}
            </Text>
            <Text style={styles.muted}>
              {formatMoney(plan.amountMinor, plan.currency)} / {plan.frequency === 1
                ? (plan.interval === "MONTHS" ? "mes" : "día")
                : `${plan.frequency} ${plan.interval === "MONTHS" ? "meses" : "días"}`}
            </Text>
          </Pressable>
        ))}
        {status === "ready" && plans.length === 0 && (
          <Text style={styles.muted}>No hay planes disponibles.</Text>
        )}
        {!pending && !isPremium && selected && (
          <Pressable
            accessibilityRole="button"
            disabled={disabled}
            onPress={() => void premium.checkout(selected.id)}
            style={[styles.button, styles.primary, disabled && styles.disabled]}
          >
            <Text style={styles.text}>
              {busy ? "Procesando..." : "Continuar con Mercado Pago"}
            </Text>
          </Pressable>
        )}
        {pending &&
          !isPremium &&
          subscription?.checkoutUrl &&
          !cancelled &&
          !awaiting && (
            <Pressable
              accessibilityRole="button"
              disabled={disabled}
              onPress={() => void premium.resumeCheckout()}
              style={[styles.button, styles.primary]}
            >
              <Text style={styles.text}>Continuar en Mercado Pago</Text>
            </Pressable>
          )}
        {canCancelRenewal(subscription) && (
          <View style={styles.card}>
            <Text style={styles.heading}>Renovación de Premium</Text>
            <Text style={styles.muted}>
              Si cancelás la renovación, conservás Premium hasta el final del período pagado.
            </Text>
            <Pressable
              accessibilityRole="button"
              disabled={disabled}
              onPress={confirmCancellation}
              style={styles.button}
            >
              <Text style={styles.error}>
                {busy
                  ? "Procesando..."
                  : cancellation?.status === "REVIEW_REQUIRED"
                    ? "Reintentar cancelación"
                    : "Cancelar renovación"}
              </Text>
            </Pressable>
          </View>
        )}
        <Text style={styles.muted}>
          El pago se realiza a través de Mercado Pago. Tu suscripción se activará cuando se confirme el pago
        </Text>
      </ScrollView>
    </View>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  scroll: { flex: 1 },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
    paddingBottom: spacing.xxl,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  title: { fontSize: 24, fontWeight: "800", color: colors.textStrong },
  heading: { fontSize: 17, fontWeight: "700", color: colors.text },
  text: { color: colors.text, fontSize: 15 },
  muted: { color: colors.textSecondary, lineHeight: 21 },
  error: { color: "#f08d91", lineHeight: 21 },
  card: {
    padding: spacing.lg,
    gap: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
  },
  selected: { borderColor: colors.accent },
  button: {
    minHeight: 48,
    padding: spacing.md,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.panelElevated,
  },
  primary: { backgroundColor: colors.accent },
  disabled: { opacity: 0.5 },
});
