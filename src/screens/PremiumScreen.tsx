import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  CrownIcon,
  FileTextIcon,
  HeartIcon,
  SparklesIcon,
  XIcon,
} from '../components/icons';
import { useNav } from '../navigation';
import type { Route } from '../navigation';
import { colors, radius, spacing } from '../theme';

type PremiumPlan = 'monthly' | 'annual';

const PLANS: Record<
  PremiumPlan,
  { price: string; note: string }
> = {
  monthly: { price: '5,99', note: 'Facturado todos los meses' },
  annual: { price: '4,79', note: '$57,49 facturado anualmente' },
};

const FEATURES = [
  {
    icon: CrownIcon,
    title: 'Perfiles exclusivos',
    description: 'Banner animado, avatar y colores personalizados.',
  },
  {
    icon: FileTextIcon,
    title: 'Archivos más grandes',
    description: 'Compartí archivos de hasta 100 MB.',
  },
  {
    icon: SparklesIcon,
    title: 'Insignias exclusivas',
    description: 'Mostrá tu insignia Premium en tu perfil.',
  },
  {
    icon: HeartIcon,
    title: 'Apoyá la comunidad',
    description: 'Ayudanos a mantener Discordia para todos.',
  },
] as const;

export function PremiumScreen({ back }: { back?: Route }) {
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const [plan, setPlan] = useState<PremiumPlan>('annual');

  const selected = PLANS[plan];

  function handleClose() {
    go(back ?? { name: 'home' });
  }

  function handleSubscribe() {
    // Solo front: todavía no hay cobro ni suscripción real.
    Alert.alert(
      'Discordia Premium',
      'La compra va a estar disponible muy pronto. ¡Gracias por tu interés!',
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 28 }}
        showsVerticalScrollIndicator={false}
      >
        <LinearGradient
          colors={['#6d3bf5', '#8b2fe8', '#c026d3']}
          end={{ x: 1, y: 1 }}
          start={{ x: 0, y: 0 }}
          style={[styles.hero, { paddingTop: insets.top + 16 }]}
        >
          <View style={styles.heroTop}>
            <View style={styles.brandPill}>
              <Text style={styles.brandPillText}>DISCORDIA PREMIUM</Text>
            </View>
            <Pressable
              accessibilityLabel="Cerrar"
              accessibilityRole="button"
              onPress={handleClose}
              style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
            >
              <XIcon color={colors.textStrong} size={18} strokeWidth={1.5} />
            </Pressable>
          </View>

          <LinearGradient
            colors={['rgba(255,255,255,0.22)', 'rgba(255,255,255,0.08)']}
            end={{ x: 1, y: 1 }}
            start={{ x: 0, y: 0 }}
            style={styles.crownBox}
          >
            <CrownIcon color="#fbbf24" filled size={30} strokeWidth={1.5} />
          </LinearGradient>

          <Text style={styles.heroTitle}>Subí de nivel{'\n'}tu experiencia</Text>
          <Text style={styles.heroSubtitle}>
            Personalizá tu perfil, compartí más y apoyá a la comunidad.
          </Text>
        </LinearGradient>

        <View style={styles.body}>
          <View style={styles.toggle}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: plan === 'monthly' }}
              onPress={() => setPlan('monthly')}
              style={[styles.toggleOption, plan === 'monthly' && styles.toggleOptionActive]}
            >
              <Text style={[styles.toggleText, plan === 'monthly' && styles.toggleTextActive]}>
                Mensual
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: plan === 'annual' }}
              onPress={() => setPlan('annual')}
              style={[styles.toggleOption, plan === 'annual' && styles.toggleOptionActive]}
            >
              <Text style={[styles.toggleText, plan === 'annual' && styles.toggleTextActive]}>
                Anual
              </Text>
              <Text style={styles.toggleDiscount}>−20%</Text>
            </Pressable>
          </View>

          <LinearGradient
            colors={['#241d2f', '#1a1622']}
            end={{ x: 1, y: 1 }}
            start={{ x: 0, y: 0 }}
            style={styles.planCard}
          >
            <View style={styles.popularBadge}>
              <Text style={styles.popularBadgeText}>MÁS POPULAR</Text>
            </View>

            <Text style={styles.planName}>Premium</Text>
            <Text style={styles.planHint}>Todo lo que necesitás</Text>

            <View style={styles.priceRow}>
              <Text style={styles.price}>${selected.price}</Text>
              <Text style={styles.pricePeriod}>/ mes</Text>
            </View>
            <Text style={styles.billingNote}>{selected.note}</Text>

            <Pressable
              accessibilityRole="button"
              onPress={handleSubscribe}
              style={({ pressed }) => [styles.ctaPressable, pressed && styles.pressed]}
            >
              <LinearGradient
                colors={['#7c5cfc', '#8b5cf6']}
                end={{ x: 1, y: 0 }}
                start={{ x: 0, y: 0 }}
                style={styles.cta}
              >
                <Text style={styles.ctaText}>Obtener Premium</Text>
              </LinearGradient>
            </Pressable>
          </LinearGradient>

          <Text style={styles.sectionLabel}>INCLUYE</Text>

          <View style={styles.featureList}>
            {FEATURES.map(({ icon: Icon, title, description }) => (
              <View key={title} style={styles.featureRow}>
                <View style={styles.featureIcon}>
                  <Icon color={colors.accentSoft} size={18} strokeWidth={1.4} />
                </View>
                <View style={styles.featureText}>
                  <Text style={styles.featureTitle}>{title}</Text>
                  <Text style={styles.featureDescription}>{description}</Text>
                </View>
              </View>
            ))}
          </View>

          <Text style={styles.legalNote}>
            Se renueva automáticamente. Podés cancelar cuando quieras.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  hero: {
    paddingHorizontal: 24,
    paddingBottom: 32,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandPill: {
    minHeight: 26,
    borderRadius: radius.full,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  brandPillText: {
    color: colors.textStrong,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 1,
  },
  closeButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
  },
  crownBox: {
    width: 64,
    height: 64,
    borderRadius: 20,
    marginTop: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: {
    color: colors.textStrong,
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '800',
    marginTop: 20,
    letterSpacing: -0.5,
  },
  heroSubtitle: {
    color: 'rgba(255, 255, 255, 0.75)',
    fontSize: 14,
    lineHeight: 21,
    marginTop: 10,
    maxWidth: 330,
  },
  body: {
    paddingHorizontal: 20,
    paddingTop: 22,
  },
  toggle: {
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    borderRadius: radius.full,
    backgroundColor: '#221d2b',
  },
  toggleOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 34,
    paddingHorizontal: 18,
    borderRadius: radius.full,
  },
  toggleOptionActive: {
    backgroundColor: '#3a3348',
  },
  toggleText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  toggleTextActive: {
    color: colors.textStrong,
  },
  toggleDiscount: {
    color: '#4ade80',
    fontSize: 11,
    fontWeight: '700',
  },
  planCard: {
    marginTop: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#6b5a2e',
    padding: 20,
  },
  popularBadge: {
    position: 'absolute',
    top: 16,
    right: 16,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    backgroundColor: 'rgba(234, 179, 8, 0.16)',
  },
  popularBadgeText: {
    color: '#eab308',
    fontSize: 9,
    lineHeight: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  planName: {
    color: colors.textStrong,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
  },
  planHint: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginTop: 16,
  },
  price: {
    color: colors.textStrong,
    fontSize: 40,
    lineHeight: 44,
    fontWeight: '800',
    letterSpacing: -1,
  },
  pricePeriod: {
    color: colors.textMuted,
    fontSize: 13,
    marginBottom: 6,
    marginLeft: 6,
  },
  billingNote: {
    color: colors.textTertiary,
    fontSize: 11,
    lineHeight: 15,
    marginTop: 2,
  },
  ctaPressable: {
    marginTop: 16,
    borderRadius: 12,
    overflow: 'hidden',
  },
  cta: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaText: {
    color: colors.textStrong,
    fontSize: 15,
    fontWeight: '700',
  },
  sectionLabel: {
    color: colors.textTertiary,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 1,
    marginTop: spacing.xl,
    marginBottom: 10,
  },
  featureList: {
    gap: 10,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    padding: 12,
    backgroundColor: '#211b2b',
  },
  featureIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2c2340',
  },
  featureText: {
    flex: 1,
    gap: 2,
  },
  featureTitle: {
    color: colors.textStrong,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
  },
  featureDescription: {
    color: colors.textTertiary,
    fontSize: 12,
    lineHeight: 16,
  },
  legalNote: {
    color: colors.textTertiary,
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
    marginTop: spacing.lg,
  },
  pressed: {
    opacity: 0.85,
  },
});
