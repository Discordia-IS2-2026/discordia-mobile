import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  ArrowLeft,
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  Clock,
  Coins,
  History,
  RefreshCw,
} from 'lucide-react-native';
import { useAuth } from '@discordia/core';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNav } from '../navigation';
import type { Route } from '../navigation';
import { colors, radius, spacing } from '../theme';
import { usePointStore } from '../points/usePointStore';
import { PointPurchaseCard } from '../points/PointPurchaseCard';
import { PointsButton } from '../points/PointsButton';
import { pending, pointNumber, pointPackageBonus, pointPrice } from '../points/state';

export function PointsScreen({ back }: { back?: Route }) {
  const { user } = useAuth();
  return user ? <PointsSession key={user.id} actor={user.id} back={back} /> : null;
}
function PointsSession({ actor, back }: { actor: string; back?: Route }) {
  const store = usePointStore(actor);
  const { go, registerGuard } = useNav();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const packageWidth =
    (Math.min(width - insets.left - insets.right, 640) - spacing.lg * 2 - spacing.md) / 2;
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [pendingExpanded, setPendingExpanded] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!store.creatingKey) return;
    return registerGuard(() =>
      Alert.alert(
        'Operación en curso',
        'Esperá a que termine antes de salir. Conservamos tu intención de compra.',
      ),
    );
  }, [registerGuard, store.creatingKey]);
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      go(back ?? { name: 'profile' });
      return true;
    });
    return () => listener.remove();
  }, [back, go]);
  useEffect(() => {
    if (store.retryAt <= Date.now()) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [store.retryAt]);
  const blocked = store.retryAt > now;
  const packs = [...store.packages].sort((a, b) =>
    BigInt(a.amountMinor) < BigInt(b.amountMinor)
      ? -1
      : BigInt(a.amountMinor) > BigInt(b.amountMinor)
        ? 1
        : a.id.localeCompare(b.id),
  );
  const base = packs.find((p) => BigInt(p.points) > 0n && BigInt(p.amountMinor) > 0n);
  const archived = store.operations.filter(
    (row) =>
      row.dismissed &&
      pending(row.purchase) &&
      !row.purchase?.reviewRequired &&
      row.purchase?.checkout?.status !== 'REVIEW_REQUIRED',
  );
  const notices = store.operations.filter((row) => !row.dismissed);
  const movements = [...store.movements].sort((a, b) =>
    BigInt(a.version) > BigInt(b.version) ? -1 : BigInt(a.version) < BigInt(b.version) ? 1 : 0,
  );
  const labels: Record<string, string> = {
    POINT_PURCHASE: 'Compra de puntos',
    BOOST_PURCHASE: 'Compra de boost',
    EMOJI_PURCHASE: 'Compra de emoji',
    PREMIUM_REWARD: 'Recompensa Premium',
    COMPENSATION: 'Ajuste de puntos',
  };
  const card = (row: (typeof store.operations)[number], hidden = false) => (
    <PointPurchaseCard
      key={row.intent.key}
      row={row}
      archived={hidden}
      blocked={blocked || store.creatingKey !== null}
      onCheck={() => void store.check(row.intent.key)}
      onContinue={() => void store.continuePayment(row.intent.key)}
      onRetry={() => void store.retry(row.intent.key)}
      onDismiss={() => void store.dismiss(row.intent.key)}
    />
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
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Volver"
        onPress={() => go(back ?? { name: 'profile' })}
        style={styles.back}
      >
        <ArrowLeft color={colors.text} size={22} />
        <Text style={styles.text}>Volver</Text>
      </Pressable>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>
          Tienda de puntos
        </Text>
        <View style={styles.balance}>
          <Coins color={colors.accentSoft} size={28} />
          <View style={styles.balanceText}>
            <Text style={styles.muted}>Tus puntos</Text>
            <Text style={styles.amount} accessibilityLiveRegion="polite">
              {store.wallet
                ? pointNumber(store.wallet.balance)
                : store.loading
                  ? 'Consultando…'
                  : 'Saldo no disponible'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Actualizar saldo e historial"
            accessibilityState={{ disabled: store.refreshing, busy: store.refreshing }}
            disabled={store.refreshing}
            onPress={() => void store.refresh()}
            style={styles.update}
          >
            {store.refreshing ? (
              <ActivityIndicator color={colors.textSecondary} size="small" />
            ) : (
              <RefreshCw color={colors.textSecondary} size={20} />
            )}
            <Text style={styles.muted}>Actualizar</Text>
          </Pressable>
        </View>
        {store.readErrors.map((message) => (
          <Text key={message} accessibilityRole="alert" style={styles.warning}>
            {message} Conservamos los datos anteriores.
          </Text>
        ))}
        {store.purchasesError && (
          <View style={styles.notice}>
            <Text accessibilityRole="alert" style={styles.warning}>
              {store.purchasesError}
            </Text>
            <PointsButton
              label="Reintentar consulta de compras"
              busy={store.discovering}
              disabled={blocked}
              onPress={() => void store.sync()}
            />
          </View>
        )}
        {(store.error || store.storageError) && (
          <Text accessibilityRole="alert" style={styles.warning}>
            {store.storageError ?? store.error}
          </Text>
        )}
        {blocked && (
          <Text style={styles.muted}>
            Podés reintentar en {Math.max(0, Math.ceil((store.retryAt - now) / 1000))} segundos.
          </Text>
        )}
        {notices.map((row) => card(row))}
        {archived.length > 0 && (
          <View style={styles.section}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Compras pendientes"
              accessibilityState={{ expanded: pendingExpanded }}
              onPress={() => setPendingExpanded((v) => !v)}
              style={styles.accordion}
            >
              <Clock color={colors.warning} size={20} />
              <Text style={styles.accordionTitle}>Compras pendientes ({archived.length})</Text>
              <ChevronDown
                color={colors.textSecondary}
                size={18}
                style={{ transform: [{ rotate: pendingExpanded ? '180deg' : '0deg' }] }}
              />
            </Pressable>
            {pendingExpanded && (
              <View style={styles.sectionBody}>{archived.map((row) => card(row, true))}</View>
            )}
          </View>
        )}
        <Text accessibilityRole="header" style={styles.heading}>
          Elegí tus puntos
        </Text>
        {store.loading && !packs.length && (
          <ActivityIndicator accessibilityLabel="Consultando paquetes" color={colors.accent} />
        )}
        {!store.loading && !packs.length && !store.readErrors.length && (
          <Text style={styles.muted}>No hay paquetes disponibles por el momento.</Text>
        )}
        <View style={styles.grid}>
          {packs.map((pack, index) => {
            const bonus = base ? pointPackageBonus(pack, base) : null;
            return (
              <View key={pack.id} style={[styles.package, { width: packageWidth }]}>
                <Text style={styles.packageName}>{pack.name}</Text>
                <View style={styles.coins}>
                  {Array.from({ length: Math.min(index + 1, 4) }, (_, i) => (
                    <Coins key={i} color={colors.accentSoft} size={18 + i * 2} />
                  ))}
                </View>
                <Text style={styles.packagePoints} adjustsFontSizeToFit numberOfLines={1}>
                  {pointNumber(pack.points)}
                </Text>
                <Text style={styles.muted}>puntos</Text>
                <Text style={[styles.bonus, bonus && styles.positive]}>
                  {bonus ? `+${pointNumber(bonus)} % de puntos extra` : 'Tarifa básica'}
                </Text>
                <Text style={styles.price} adjustsFontSizeToFit numberOfLines={1}>
                  {pointPrice(pack.amountMinor, pack.currency)}
                </Text>
                <View style={styles.buy}>
                  <PointsButton
                    label="Comprar"
                    accessibilityLabel={`Comprar ${pack.name}`}
                    primary
                    busy={store.creatingPackageId === pack.id}
                    disabled={
                      store.creatingKey !== null ||
                      store.discovering ||
                      Boolean(store.storageError) ||
                      blocked
                    }
                    onPress={() => void store.buy(pack.id)}
                  />
                </View>
              </View>
            );
          })}
        </View>
        <Text style={styles.muted}>
          Comprar inicia una compra nueva. Para una compra anterior, usá Consultar estado, Continuar
          en Mercado Pago o Retomar pago.
        </Text>
        <Text style={styles.muted}>
          El pago se completa en el navegador. Volver a Discordia no confirma el pago: los puntos se
          acreditan cuando Billing lo verifica.
        </Text>
        <View style={styles.section}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Historial de movimientos"
            accessibilityState={{ expanded: historyExpanded }}
            onPress={() => setHistoryExpanded((v) => !v)}
            style={styles.accordion}
          >
            <History color={colors.textSecondary} size={20} />
            <Text style={styles.accordionTitle}>Historial de movimientos</Text>
            <ChevronDown
              color={colors.textSecondary}
              size={18}
              style={{ transform: [{ rotate: historyExpanded ? '180deg' : '0deg' }] }}
            />
          </Pressable>
          {historyExpanded && (
            <View style={styles.sectionBody}>
              {store.cursor && (
                <Text style={styles.muted}>
                  Los más recientes de los movimientos cargados aparecen primero. Cargá más para
                  consultar el resto del historial.
                </Text>
              )}
              {!movements.length &&
                !store.loading &&
                !store.readErrors.some((m) => m.includes('movimientos')) && (
                  <Text style={styles.muted}>Todavía no tenés movimientos.</Text>
                )}
              {movements.map((m) => {
                const positive = BigInt(m.delta) > 0n,
                  tone = positive ? colors.green : colors.danger;
                return (
                  <View key={m.id} style={styles.movement}>
                    {positive ? (
                      <ArrowDownLeft color={tone} size={20} />
                    ) : (
                      <ArrowUpRight color={tone} size={20} />
                    )}
                    <View style={styles.movementLabel}>
                      <Text style={styles.text}>{labels[m.type] ?? 'Movimiento de puntos'}</Text>
                      <Text style={styles.muted}>
                        {new Date(m.createdAt).toLocaleString('es-AR', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </Text>
                    </View>
                    <View style={styles.movementAmount}>
                      <Text style={[styles.amountSmall, { color: tone }]}>
                        {positive ? '+' : '−'}
                        {pointNumber(String(positive ? BigInt(m.delta) : -BigInt(m.delta)))}
                      </Text>
                      <Text style={styles.muted}>Saldo: {pointNumber(m.balanceAfter)}</Text>
                    </View>
                  </View>
                );
              })}
              {store.cursor && (
                <PointsButton
                  label="Cargar más movimientos"
                  busy={store.paging}
                  disabled={store.refreshing}
                  onPress={() => void store.more()}
                />
              )}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  back: {
    minHeight: 48,
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  title: { fontSize: 24, fontWeight: '800', color: colors.textStrong },
  heading: { fontSize: 18, fontWeight: '700', color: colors.text },
  text: { color: colors.text, fontSize: 14 },
  muted: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  warning: { color: colors.warning, lineHeight: 20 },
  balance: {
    backgroundColor: colors.panel,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
  },
  balanceText: { flex: 1, minWidth: 0 },
  amount: {
    minHeight: 32,
    fontSize: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    color: colors.textStrong,
  },
  update: {
    minHeight: 48,
    minWidth: 68,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  package: {
    backgroundColor: colors.panel,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  buy: { marginTop: 'auto' },
  packageName: { color: colors.textSecondary, fontWeight: '700', minHeight: 20 },
  coins: { height: 32, flexDirection: 'row', alignItems: 'flex-end', gap: 1 },
  packagePoints: {
    color: colors.textStrong,
    fontSize: 28,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  price: { color: colors.text, fontWeight: '700', fontSize: 15, fontVariant: ['tabular-nums'] },
  bonus: { minHeight: 32, color: colors.textSecondary, fontSize: 12, lineHeight: 16 },
  positive: { color: colors.green },
  section: {
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
  },
  accordion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 56,
    padding: spacing.md,
  },
  accordionTitle: { flex: 1, color: colors.text, fontWeight: '700', fontSize: 14 },
  sectionBody: { padding: spacing.md, paddingTop: 0, gap: spacing.md },
  notice: { gap: spacing.sm },
  movement: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  movementLabel: { flex: 1, minWidth: 0, gap: spacing.xs },
  movementAmount: { alignItems: 'flex-end', gap: spacing.xs },
  amountSmall: { fontWeight: '700', fontSize: 16, fontVariant: ['tabular-nums'] },
});
