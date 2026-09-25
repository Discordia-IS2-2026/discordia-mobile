# discordia-mobile

App móvil de Discordia (Expo / React Native), que reutiliza el SDK compartido
`@discordia/core` (mismo código de `discordia-web/packages/discordia-core`).

**Stack:** Expo SDK 57 · React Native 0.86.3 · React 19.2 · TypeScript · AsyncStorage · `react-native-safe-area-context` (insets de status bar / navbar)

---

## Requisitos

- Node ≥ 24 (vía nvm; esta máquina: `v24.14.1`).
- **JDK 17** (obligatorio para el build Android — ver abajo).
- Android Studio + Android SDK + emulador (AVD "Pixel").
- Backend corriendo (Docker): ver README raíz (`../README.md`, sección 3).

## Puesta en marcha

### 1. Backend

El backend real (no los stubs de `dev.sh`):

```bash
cd discordia-infra
docker compose up -d --build
```

### 2. URL del backend (se hornean al bundlear con Metro)

| Dónde corre la app | API / WS |
|---|---|
| Emulador Android | `http://10.0.2.2:3000` (este es el caso de uso más común) |
| iOS simulator | `http://localhost:3000` |
| Celular físico | `http://<IP-LAN-del-host>:3000` |

### 3. Metro

```bash
cd /home/user/Desktop/discordia
EXPO_PUBLIC_API_URL=http://10.0.2.2:3000 \
EXPO_PUBLIC_MESSAGING_URL=http://10.0.2.2:4030 \
npm run dev:mobile
```

(`dev:mobile` = `expo start` en este workspace. Si perdés la conexión del device:
`adb reverse tcp:8081 tcp:8081`.)

### 4. Correr en el emulador

- Bootear el Pixel (Device Manager → ▶) y verificar `~/Android/Sdk/platform-tools/adb devices`.
- Abrir el proyecto nativo: `File → Open → discordia-mobile/android`.
- **Gradle JDK = JDK 17** en Settings → Build Tools → Gradle (esta máquina:
  `/home/user/.cache/discordia-jdk17/jdk`).
- **Sync Project + Run ▶** (config `app`, dispositivo = Pixel). Primera build ~6-7 min.

Sin build (APK debug ya compilado):

```bash
~/Android/Sdk/platform-tools/adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

### 5. JDK 17: por qué es obligatorio

Studio embebe un JBR **JDK 25**, y el paso `configureCMakeDebug` de
expo-modules-core falla con `WARNING: A restricted method in java.lang.System has
been called`. La solución ya aplicada en esta máquina (ver README raíz §5d):
`~/.gradle/gradle.properties` con `org.gradle.java.home` apuntando a JDK 17, y
borrar `android/gradle/gradle-daemon-jvm.properties` si Studio lo regenera con
`toolchainVersion=25`.

---

## Build del APK release

```bash
./scripts/build-apk.sh
```

Descarga/usa un toolchain cacheado (`~/.cache/discordia-jdk17`,
`~/.cache/discordia-android`) y deja `dist/discordia-universal.apk` (universal,
package `com.discordia.mobile`). Por defecto hornea la **IP LAN** detectada; para
apuntar a otro destino pasá las `EXPO_PUBLIC_*`:

```bash
EXPO_PUBLIC_API_URL=http://192.168.1.10:3000 ./scripts/build-apk.sh
```

---

## Estructura

```
src/
  config.ts        # buildConfig(): apiUrl / messagingUrl / apiRoutes (desde EXPO_PUBLIC_*)
  storage.ts       # createMobileStorage(): AsyncStorage de sesión para discordia-core
  theme.ts         # colores / spacing
  navigation.tsx   # NavigationProvider + useNav (login | home | server | channel)
  App.tsx          # bootstrap: createMobileStorage + configureDiscordia + AuthProvider
  screens/
    LoginScreen.tsx     # login (aplica discordia-auth)
    HomeScreen.tsx      # lista de servidores (FlatList + refresh)
    ServerScreen.tsx    # canales agrupados por categoría
    ChannelScreen.tsx   # chat realtime (socket.io, pending + retry, conexión)
scripts/
  build-apk.sh     # build de APK universal reproducible
```

## Scripts

| Comando | Qué hace |
|---|---|
| `npm run start` | `expo start` (Metro) |
| `npm run android` | `expo run:android` (build nativo + device) |
| `npm run ios` | `expo run:ios` |
| `npm run typecheck` | `tsc --noEmit` |
| `./scripts/build-apk.sh` | APK release universal |