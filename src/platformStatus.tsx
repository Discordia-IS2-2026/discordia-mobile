import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { PropsWithChildren } from 'react';
import { AppState, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getPlatformStatus, getUserErrorMessage, NotificationEventsContext } from '@discordia/core';
import type { PlatformIncident, PlatformStatusResponse } from '@discordia/core';
import { colors, radius, spacing } from './theme';
import { ShieldIcon, XIcon } from './components/icons';

const labels = { operational: 'Operativo', degraded: 'Degradado', maintenance: 'En mantenimiento' };
const StatusContext = createContext(() => {});

export function PlatformStatusButton({ disabled = false }: { disabled?: boolean }) {
  const open = useContext(StatusContext);
  return <Pressable accessibilityRole="button" accessibilityLabel="Estado de la plataforma"
    accessibilityHint="Consultar el estado y los incidentes activos"
    disabled={disabled} accessibilityState={{ disabled }} onPress={open} hitSlop={8}
    style={styles.statusButton}>
    <ShieldIcon color={disabled ? colors.textMuted : colors.textSecondary} size={20} />
  </Pressable>;
}

function Action({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
    accessibilityState={{ disabled }} onPress={onPress} style={styles.button}>
    <Text style={{ color: disabled ? colors.textMuted : colors.accent }}>{label}</Text>
  </Pressable>;
}

function Incident({ incident }: { incident: PlatformIncident }) {
  return <View style={styles.incident}>
    <View style={styles.row}>
      <Text style={styles.title}>{incident.title}</Text>
      <Text style={styles.badge}>{labels[incident.status]}</Text>
    </View>
    <Text style={styles.text}>{incident.description}</Text>
    <Text style={styles.muted}>Servicios afectados: {incident.affectedServices.join(', ')}</Text>
    <Text style={styles.muted}>Publicado: {new Date(incident.createdAt).toLocaleString('es-AR')}</Text>
  </View>;
}

export function PlatformStatusProvider({ children }: PropsWithChildren) {
  const { subscribe } = useContext(NotificationEventsContext);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [snapshot, setSnapshot] = useState<PlatformStatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const request = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(null);
    try {
      const result = await getPlatformStatus(controller.signal);
      if (!controller.signal.aborted) { setSnapshot(result); setIndex(0); }
    } catch (caught) {
      if (!controller.signal.aborted) setError(getUserErrorMessage(caught, 'No pudimos consultar el estado de la plataforma.'));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const unsubscribe = subscribe({ onConnect: refresh, onPlatformStatusUpdated: refresh });
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { unsubscribe(); subscription.remove(); request.current?.abort(); };
  }, [subscribe, refresh]);

  const incidents = snapshot?.incidents.filter(incident => !incident.resolvedAt) ?? [];
  const notices = incidents.filter(incident => !dismissed.includes(incident.id));
  const selectedIndex = Math.min(index, Math.max(0, notices.length - 1));
  const selected = notices[selectedIndex];
  const open = useCallback(() => { setVisible(true); void refresh(); }, [refresh]);

  return <StatusContext.Provider value={open}>
    {children}
    {selected && !visible && <ScrollView style={[styles.notice, { top: insets.top + spacing.md, maxHeight: Math.max(0, height - insets.top - insets.bottom - spacing.xl) }]} contentContainerStyle={styles.noticeContent}>
      <View style={styles.row}>
        <Text style={styles.noticeHeading}>Estado de la plataforma</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Cerrar avisos de incidentes"
          style={styles.closeButton} onPress={() => setDismissed(incidents.map(incident => incident.id))}>
          <XIcon color="#fde68a" size={20} />
        </Pressable>
      </View>
      <View style={styles.row}>
        <Text style={styles.noticeTitle}>{selected.title}</Text>
        <Text style={styles.badge}>{selected.status === 'maintenance' ? 'Mantenimiento' : 'Degradado'}</Text>
      </View>
      <Text style={styles.noticeText}>{selected.description}</Text>
      <View style={styles.services}>
        <Text style={styles.noticeText}>Servicios afectados:</Text>
        {selected.affectedServices.map((service, serviceIndex) => <Text key={`${service}-${serviceIndex}`} style={styles.service}>{service}</Text>)}
      </View>
      {notices.length > 1 && <View style={[styles.row, styles.noticeNavigation]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Incidente anterior" style={styles.button}
          onPress={() => setIndex((selectedIndex - 1 + notices.length) % notices.length)}>
          <Text style={styles.noticeText}>← Anterior</Text>
        </Pressable>
        <Text style={styles.noticeText}>{selectedIndex + 1} de {notices.length}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Incidente siguiente" style={styles.button}
          onPress={() => setIndex((selectedIndex + 1) % notices.length)}>
          <Text style={styles.noticeText}>Siguiente →</Text>
        </Pressable>
      </View>}
    </ScrollView>}
    <Modal visible={visible} animationType="slide" onRequestClose={() => setVisible(false)}>
      <View style={[styles.screen, { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.lg }]}>
        <View style={styles.row}>
          <Text style={styles.pageTitle}>Estado de la plataforma</Text>
          <Action label="Cerrar" onPress={() => setVisible(false)} />
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.muted}>Consultá el estado actual y los incidentes activos. Los cambios se actualizan en tiempo real.</Text>
          <Action label={loading ? 'Actualizando...' : 'Actualizar'} disabled={loading} onPress={() => void refresh()} />
          {loading && <Text style={styles.muted}>Consultando estado...</Text>}
          {error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
          {snapshot && <>
            <View style={[styles.statusCard, snapshot.status === 'operational' ? styles.operational : styles.warning]}>
              <Text style={styles.muted}>Estado actual</Text>
              <Text style={styles.statusTitle}>{labels[snapshot.status]}</Text>
            </View>
            {error && <Text style={styles.muted}>Se muestra la última información disponible.</Text>}
            <Text style={styles.sectionTitle}>Incidentes activos</Text>
            {!incidents.length && <Text style={styles.muted}>No hay incidentes activos. Todos los servicios funcionan con normalidad.</Text>}
            {incidents.map(incident => <Incident key={incident.id} incident={incident} />)}
          </>}
        </ScrollView>
      </View>
    </Modal>
  </StatusContext.Provider>;
}

const styles = StyleSheet.create({
  statusButton: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: colors.panel, alignItems: 'center', justifyContent: 'center' },
  pageTitle: { color: colors.text, fontSize: 24, fontWeight: '700', flexShrink: 1 },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: '600' },
  statusTitle: { color: colors.text, fontSize: 20, fontWeight: '600' },
  statusCard: { padding: 20, borderRadius: radius.md, borderWidth: 1, gap: spacing.xs },
  operational: { backgroundColor: 'rgba(34,197,94,0.1)', borderColor: 'rgba(34,197,94,0.3)' },
  warning: { backgroundColor: 'rgba(245,158,11,0.1)', borderColor: 'rgba(245,158,11,0.3)' },
  badge: { color: '#fde68a', backgroundColor: 'rgba(245,158,11,0.1)', borderColor: 'rgba(245,158,11,0.3)', borderWidth: 1, borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, fontSize: 12, overflow: 'hidden' },
  closeButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  noticeContent: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: spacing.sm },
  noticeHeading: { color: '#fde68a', textTransform: 'uppercase', fontSize: 12, fontWeight: '500', letterSpacing: 0.5, flexShrink: 1 },
  noticeTitle: { color: '#fde68a', fontSize: 14, fontWeight: '600', flexShrink: 1 },
  noticeText: { color: '#fde68a', fontSize: 12, lineHeight: 18 },
  services: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  service: { color: '#fde68a', backgroundColor: 'rgba(245,158,11,0.1)', paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: 6, fontSize: 12, overflow: 'hidden' },
  noticeNavigation: { borderTopWidth: 1, borderTopColor: 'rgba(245,158,11,0.2)', paddingTop: spacing.xs },
  screen: { flex: 1, backgroundColor: colors.background, paddingHorizontal: spacing.lg },
  content: { gap: spacing.lg, paddingVertical: spacing.lg },
  notice: { position: 'absolute', right: spacing.md, left: spacing.md, maxWidth: 384, flexGrow: 0, marginLeft: 'auto', zIndex: 100, backgroundColor: '#242119', borderColor: 'rgba(245,158,11,0.4)', borderWidth: 1, borderRadius: radius.md, elevation: 8 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.xs },
  incident: { padding: 20, borderRadius: radius.md, borderColor: 'rgba(255,255,255,0.1)', borderWidth: 1, backgroundColor: colors.panel, gap: spacing.md },
  title: { color: colors.text, fontWeight: '600', fontSize: 15, flexShrink: 1 },
  text: { color: colors.text, fontSize: 14 },
  muted: { color: colors.textSecondary, fontSize: 12 },
  button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
});
