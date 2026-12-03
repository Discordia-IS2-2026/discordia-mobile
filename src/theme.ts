export const colors = {
  // Superficies
  background: '#0d0d10',
  rail: '#141419',
  panel: '#1b1b20',
  panelElevated: '#26262c',
  panelSunken: '#202026',
  input: '#202026',
  border: '#2c2c34',
  borderStrong: '#3a3a44',

  // Texto
  text: '#f2f2f5',
  textStrong: '#ffffff',
  textSecondary: '#a6a6b0',
  textMuted: '#8a8a96',
  textTertiary: '#6e6e7a',

  // Acentos
  accent: '#7c5cfc',
  accentHover: '#8f73ff',
  accentSoft: '#a855f7',
  accentPink: '#ec4899',
  // Premium: native equivalents of Web's primary surface and Mercado Pago brand.
  premiumSurface: '#1c1830',
  premiumBorder: '#818cf8',
  premiumIcon: '#a5b4fc',
  mercadoPago: '#009ee3',
  onMercadoPago: '#071e2c',

  // Estados
  danger: '#e5484d',
  green: '#22c55e',
  statusOnline: '#22c55e',
  statusAway: '#f59e0b',
  statusOffline: '#52525b',
  statusDnd: '#e5484d',
  // Avisos (aislamiento temporal en la barra de voz y en la de mensajes).
  warning: '#f0c36d',

  // Compatibilidad con la UI existente
  avatar: '#6d5cfa',
  // Badge de menciones: contraste AA con texto blanco.
  mention: '#ec4899',
} as const;

// Web tone-premium: indigo-600 → violet-600 → fuchsia-600.
export const premiumGradient = ['#4f46e5', '#7c3aed', '#c026d3'] as const;

/** Paleta determinística para avatares sin imagen. */
export const avatarPalette = [
  '#6d5cfa',
  '#4f46e5',
  '#14b8a6',
  '#06b6d4',
  '#f59e0b',
  '#d946ef',
  '#475569',
] as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  full: 999,
} as const;

export const typography = {
  display: { fontSize: 24, lineHeight: 30, fontWeight: '600' },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: '600' },
  title: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  bodyMedium: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  small: { fontSize: 13, lineHeight: 19, fontWeight: '400' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  label: { fontSize: 10, lineHeight: 14, fontWeight: '600', letterSpacing: 0.6 },
} as const;
