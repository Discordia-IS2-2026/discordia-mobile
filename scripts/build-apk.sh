#!/usr/bin/env bash
#
# build-apk.sh — genera un APK universal de Discordia Mobile sin cuenta Expo.
#
# Hace tres cosas:
#   1. Prepara el toolchain Android (JDK 17 + SDK) en un cache de usuario, sin sudo.
#   2. Corre `expo prebuild` para generar el proyecto nativo android/.
#   3. Compila `assembleRelease` y deja el APK en dist/discordia-universal.apk.
#
# URLs del backend se hornean en el APK con EXPO_PUBLIC_*:
#   EXPO_PUBLIC_API_URL, EXPO_PUBLIC_MESSAGING_URL, EXPO_PUBLIC_NOTIFICATIONS_URL,
#   EXPO_PUBLIC_MEDIA_URL, EXPO_PUBLIC_RABBITMQ_WS_URL.
# Por defecto apunta al backend desplegado (EC2 + DuckDNS, HTTPS/WSS; necesario
# para la voz). Para red local, usá DISCORDIA_ENV=local o USE_LAN=1 y se detecta
# la IP LAN de la máquina (para emulador, pasá 10.0.2.2 / localhost).
#
# Uso:
#   ./scripts/build-apk.sh
#   DISCORDIA_ENV=local ./scripts/build-apk.sh
#   EXPO_PUBLIC_API_URL=http://192.168.1.10:3000 ./scripts/build-apk.sh
#   DISCORDIA_ENV=prod ./scripts/build-apk.sh
#
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SDK_DIR="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$HOME/.cache/discordia-android}}"
JDK_DIR="${JDK17_CACHE:-$HOME/.cache/discordia-jdk17}"
ARCH="$(uname -m)"
LOG_DIR="$ROOT_DIR/.build"
mkdir -p "$SDK_DIR" "$JDK_DIR" "$LOG_DIR"

info() { printf '\033[1;34m[apk]\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m[apk]\033[0m %s\n' "$*" >&2; exit 1; }

# ------------------------------------------------------ URLs del backend ---------------------------------------------------------
detect_lan_ip() {
  local ip
  ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
  [[ -z "$ip" ]] && ip="localhost"
  printf '%s' "$ip"
}

if [[ "${DISCORDIA_ENV:-prod}" == "prod" && "${USE_LAN:-0}" != "1" ]]; then
  # Backend desplegado: todo por HTTPS/WSS (el micrófono y los sockets seguros lo exigen).
  export EXPO_PUBLIC_API_URL="${EXPO_PUBLIC_API_URL:-https://discordia-api.duckdns.org}"
  # Same base as .env.production.example: the dedicated WS host lacks REST routes.
  export EXPO_PUBLIC_MESSAGING_URL="${EXPO_PUBLIC_MESSAGING_URL:-https://discordia-api.duckdns.org}"
  export EXPO_PUBLIC_NOTIFICATIONS_URL="${EXPO_PUBLIC_NOTIFICATIONS_URL:-https://discordia-notif.duckdns.org}"
  export EXPO_PUBLIC_MEDIA_URL="${EXPO_PUBLIC_MEDIA_URL:-https://discordia-media.duckdns.org}"
  export EXPO_PUBLIC_RABBITMQ_WS_URL="${EXPO_PUBLIC_RABBITMQ_WS_URL:-wss://discordia-api.duckdns.org/ws}"
  for variable in EXPO_PUBLIC_API_URL EXPO_PUBLIC_MESSAGING_URL EXPO_PUBLIC_NOTIFICATIONS_URL EXPO_PUBLIC_MEDIA_URL; do
    [[ "${!variable}" == https://* ]] \
      || fail "${variable}=${!variable}: prod requiere HTTPS. Corregí o eliminá la variable heredada de la terminal."
  done
  [[ "$EXPO_PUBLIC_RABBITMQ_WS_URL" == wss://* ]] \
    || fail "EXPO_PUBLIC_RABBITMQ_WS_URL: prod requiere WSS. Corregí o eliminá la variable heredada de la terminal."
else
  LAN_IP="$(detect_lan_ip)"
  export EXPO_PUBLIC_API_URL="${EXPO_PUBLIC_API_URL:-http://${LAN_IP}:3000}"
  export EXPO_PUBLIC_MESSAGING_URL="${EXPO_PUBLIC_MESSAGING_URL:-http://${LAN_IP}:4030}"
  export EXPO_PUBLIC_NOTIFICATIONS_URL="${EXPO_PUBLIC_NOTIFICATIONS_URL:-http://${LAN_IP}:4040}"
  export EXPO_PUBLIC_MEDIA_URL="${EXPO_PUBLIC_MEDIA_URL:-http://${LAN_IP}:8001}"
  export EXPO_PUBLIC_RABBITMQ_WS_URL="${EXPO_PUBLIC_RABBITMQ_WS_URL:-ws://${LAN_IP}:15674/ws}"
fi

export NODE_ENV=production
info "Entorno: ${DISCORDIA_ENV:-prod}"
info "Backend horneado en el APK:"
info "  api           ${EXPO_PUBLIC_API_URL}"
info "  messaging     ${EXPO_PUBLIC_MESSAGING_URL}"
info "  notifications ${EXPO_PUBLIC_NOTIFICATIONS_URL}"
info "  media         ${EXPO_PUBLIC_MEDIA_URL}"
info "  rabbitmq ws   ${EXPO_PUBLIC_RABBITMQ_WS_URL}"
info "  (override con EXPO_PUBLIC_*; DISCORDIA_ENV=local o USE_LAN=1 para red local)"

# Metro transpila sin validar tipos: un export faltante puede compilar y cerrar el APK.
info "comprobando compatibilidad TypeScript de mobile y @discordia/core…"
(cd "$ROOT_DIR" && npm run typecheck >"$LOG_DIR/typecheck.log" 2>&1) \
  || { tail -40 "$LOG_DIR/typecheck.log"; fail "TypeScript falló; corregí los errores antes de generar el APK"; }

# Dos copias de React (por ejemplo, la de discordia-web/node_modules entrando por
# @discordia/core) compilan bien pero el APK se cierra al abrir ("useState of null").
info "comprobando que el bundle tenga una sola copia de react y react-native…"
(cd "$ROOT_DIR" && npx expo export:embed --platform android --dev false --entry-file index.ts \
    --bundle-output "$LOG_DIR/singletons.android.js" --sourcemap-output "$LOG_DIR/singletons.android.js.map" \
    --assets-dest "$LOG_DIR/singletons-assets" --reset-cache >"$LOG_DIR/singletons.log" 2>&1) \
  || { tail -40 "$LOG_DIR/singletons.log"; fail "Metro no pudo generar el bundle de Android"; }
node "$ROOT_DIR/scripts/check-react-singletons.mjs" "$LOG_DIR/singletons.android.js.map" \
  || fail "el bundle tiene más de una copia de react/react-native (ver metro.config.js)"

# ----------------------------------------------------------- toolchain JDK ---
TOOLCHAIN_MARK="$JDK_DIR/.ok"
if [[ ! -f "$TOOLCHAIN_MARK" && -x "$JDK_DIR/jdk/bin/java" ]]; then
  touch "$TOOLCHAIN_MARK"
fi

if [[ ! -f "$TOOLCHAIN_MARK" ]]; then
  info "bajando JDK 17 (Temurin, ${ARCH})…"
  case "$ARCH" in
    x86_64)  jdk_arch=x64 ;;
    aarch64) jdk_arch=aarch64 ;;
    *)       fail "arquitectura no soportada: $ARCH" ;;
  esac
  if [[ ! -s "$LOG_DIR/jdk.tgz" ]]; then
    curl -fSL -o "$LOG_DIR/jdk.tgz" \
      "https://api.adoptium.net/v3/binary/latest/17/ga/linux/${jdk_arch}/jdk/hotspot/normal/eclipse"
  fi
  tar -xzf "$LOG_DIR/jdk.tgz" -C "$JDK_DIR"
  mv "$JDK_DIR"/jdk-17* "$JDK_DIR/jdk"
  touch "$TOOLCHAIN_MARK"
fi

export JAVA_HOME="$JDK_DIR/jdk"
export PATH="$JAVA_HOME/bin:$PATH"
info "JDK 17 listo: $("$JAVA_HOME/bin/java" -version 2>&1 | head -1)"

# --------------------------------------------------------- Android SDK -----
SDK_MARK="$SDK_DIR/.ok"
if [[ ! -f "$SDK_MARK" ]]; then
  info "bajando Android commandline-tools…"
  mkdir -p "$SDK_DIR/cmdline-tools"
  if [[ ! -s "$LOG_DIR/cmdline-tools.zip" ]]; then
    curl -fSL -o "$LOG_DIR/cmdline-tools.zip" \
      "https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip"
  fi
  rm -rf "$SDK_DIR/cmdline-tools/latest"
  unzip -q "$LOG_DIR/cmdline-tools.zip" -d "$SDK_DIR/cmdline-tools"
  mv "$SDK_DIR/cmdline-tools/cmdline-tools" "$SDK_DIR/cmdline-tools/latest"

  export ANDROID_HOME="$SDK_DIR"
  SDKMANAGER="$SDK_DIR/cmdline-tools/latest/bin/sdkmanager"

  info "aceptando licencias…"
  yes | "$SDKMANAGER" --licenses >/dev/null 2>&1 || true

  info "instalando platform-tools, platforms;android-36, build-tools;36.0.0…"
  "$SDKMANAGER" --install platform-tools "platforms;android-36" "build-tools;36.0.0" \
    >"$LOG_DIR/sdkmanager.log" 2>&1
  touch "$SDK_MARK"
fi

export ANDROID_HOME="$SDK_DIR"
export ANDROID_SDK_ROOT="$SDK_DIR"
info "Android SDK listo en $SDK_DIR"

# ------------------------------------------------------------- prebuild -----
info "generando proyecto nativo con expo prebuild -p android…"
(cd "$ROOT_DIR" && npx expo prebuild -p android --no-install >"$LOG_DIR/prebuild.log" 2>&1) \
  || { tail -40 "$LOG_DIR/prebuild.log"; fail "expo prebuild falló"; }

# ----------------------------------------------------------- gradle build ---
info "regenerando JavaScript y compilando assembleRelease (la primera vez tarda)…"
# Gradle no registra EXPO_PUBLIC_* ni el core compartido fuera de mobile como inputs.
# --rerun afecta SOLO al bundle: evita reutilizar URLs/código de un build anterior
# sin recompilar todas las dependencias nativas con --rerun-tasks.
(cd "$ROOT_DIR/android" && ./gradlew :app:createBundleReleaseJsAndAssets --rerun :app:assembleRelease --no-daemon -q >"$LOG_DIR/gradle.log" 2>&1) \
  || { tail -60 "$LOG_DIR/gradle.log"; fail "gradle assembleRelease falló"; }

APK="$ROOT_DIR/android/app/build/outputs/apk/release/app-release.apk"
[[ -f "$APK" ]] || fail "no se encontró el APK en $APK"
node "$ROOT_DIR/scripts/verify-apk-backend.mjs" "$APK" \
  || fail "el APK no contiene las URLs solicitadas; no se publica en dist"

mkdir -p "$ROOT_DIR/dist"
OUT="$ROOT_DIR/dist/discordia-universal.apk"
cp "$APK" "$OUT"

info "APK listo:"
info "  $OUT  ($(du -h "$OUT" | cut -f1))"
info "Instalar en un celular:  adb install $OUT"
