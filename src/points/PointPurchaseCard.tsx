import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Check, ChevronDown, Clock, X } from 'lucide-react-native';
import { colors, radius, spacing } from '../theme';
import {
  credited,
  payable,
  pending,
  pointNumber,
  pointPrice,
  purchaseMessage,
  recoverable,
} from './state';
import type { PointOperation } from './state';
import { PointsButton } from './PointsButton';

export function PointPurchaseCard({
  row,
  blocked,
  onCheck,
  onContinue,
  onRetry,
  onDismiss,
  archived = false,
}: {
  row: PointOperation;
  blocked: boolean;
  archived?: boolean;
  onCheck: () => void;
  onContinue: () => void;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const p = row.purchase,
    paid = !!p && credited(p),
    waiting = pending(p);
  const review = p?.reviewRequired || p?.checkout?.status === 'REVIEW_REQUIRED';
  const tone = paid && !review ? colors.green : colors.warning;
  const busy = row.checking || row.creating || row.opening;
  return (
    <View style={[styles.card, { borderColor: tone + '66' }]}>
      <View style={styles.heading}>
        {paid ? <Check color={tone} size={20} /> : <Clock color={tone} size={20} />}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={waiting ? 'Compra pendiente' : 'Estado de compra'}
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((value) => !value)}
          style={styles.identity}
        >
          <Text style={[styles.title, { color: tone }]}>
            {review
              ? 'Tu compra necesita revisión'
              : paid
                ? '¡Compra exitosa!'
                : waiting
                  ? 'Compra pendiente'
                  : 'Estado de compra'}
          </Text>
          {p && (
            <Text style={styles.muted}>
              {p.packageName} · {pointNumber(p.points)} puntos ·{' '}
              {pointPrice(p.amountMinor, p.currency)}
            </Text>
          )}
          <ChevronDown
            color={colors.textSecondary}
            size={16}
            style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }}
          />
        </Pressable>
        {!archived && (!waiting || row.intent.purchaseId) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cerrar aviso de compra"
            onPress={onDismiss}
            style={styles.close}
          >
            <X size={18} color={colors.textSecondary} />
          </Pressable>
        )}
      </View>
      {expanded && (
        <View style={styles.body}>
          <Text accessibilityLiveRegion="polite" style={styles.muted}>
            {purchaseMessage(p)}
          </Text>
          {row.error && (
            <Text accessibilityRole="alert" style={styles.warning}>
              {row.error}
            </Text>
          )}
          {!paid && (
            <View style={styles.actions}>
              {row.intent.purchaseId && (
                <PointsButton
                  label="Consultar estado"
                  busy={row.checking}
                  disabled={!!busy || blocked}
                  onPress={onCheck}
                />
              )}
              {(p?.checkout?.checkoutUrl || recoverable(p)) && (
                <PointsButton
                  label={p?.checkout?.checkoutUrl ? 'Continuar en Mercado Pago' : 'Retomar pago'}
                  primary
                  busy={row.creating || row.opening}
                  disabled={!!busy || blocked || (Boolean(p?.checkout?.checkoutUrl) && !payable(p))}
                  onPress={p?.checkout?.checkoutUrl ? onContinue : onRetry}
                />
              )}
            </View>
          )}
        </View>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    padding: spacing.md,
    gap: spacing.sm,
  },
  heading: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  identity: { flex: 1, minHeight: 48, gap: spacing.xs },
  title: { fontSize: 15, fontWeight: '700' },
  muted: { color: colors.textSecondary, fontSize: 13, lineHeight: 20 },
  close: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -spacing.sm,
    marginRight: -spacing.sm,
  },
  body: { gap: spacing.sm },
  actions: { gap: spacing.sm },
  warning: { color: colors.warning, lineHeight: 20 },
});
