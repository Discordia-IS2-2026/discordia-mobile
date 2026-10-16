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

Variables (ver `.env.example`; Expo carga `.env`): `EXPO_PUBLIC_API_URL` (gateway),
`EXPO_PUBLIC_MESSAGING_URL` (socket de mensajería, directo a messaging),
`EXPO_PUBLIC_NOTIFICATIONS_SOCKET_URL` (socket de no leídos; por defecto la misma
base que la API, porque pasa por el gateway) y `EXPO_PUBLIC_RABBITMQ_WS_URL`.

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
| `npm run test:reordering` | Pruebas del orden, permisos, conflictos y persistencia (Node 24) |
| `npm run test:unread` | Pruebas de la reconexión del socket de no leídos al volver a primer plano (Node 24) |
| `npm run test:editor` | Pruebas del modo edición; usa Vitest del workspace Web |
| `./scripts/build-apk.sh` | APK release universal |

## Reordenar canales y categorías

El propietario puede activar **Editar orden** en la pantalla del servidor.
La misma lista principal muestra controles ☰ para arrastrar canales y categorías.
Soltá un canal sobre el encabezado de otra categoría para moverlo a esa categoría,
o entre sus canales para elegir la posición. También se puede mover a una
categoría vacía o al grupo **Sin categoria**. Al mover una categoría, sus canales
se desplazan con ella. El encabezado **Sin categoria** permanece fijo.
El arrastre desplaza la lista automáticamente al llegar a sus bordes. El control
también admite las acciones Subir/Bajar del lector de pantalla.

**Guardar orden** confirma y persiste los cambios; **Cancelar** descarta el
borrador sin enviar cambios. Ambas acciones están en la pantalla del servidor.
Las categorías vacías también aparecen y se pueden reordenar.

Servers registra `server.order.updated` en su outbox junto al cambio de orden.
Mobile se conecta directamente a RabbitMQ por Web STOMP y crea una cola temporal
exclusiva vinculada a `server.<serverId>.order.updated`. RabbitMQ valida el JWT y
la membresía mediante callbacks privados a Servers. Otros servidores no reciben
el aviso. Configurar `EXPO_PUBLIC_RABBITMQ_WS_URL` (default
`ws://localhost:15674/ws`) y en el emulador ejecutar
`adb reverse tcp:15674 tcp:15674`, además de 3000 para REST y 4030 para chat.
Web y Mobile recargan
el orden al recibirlo, al reconectar y al volver
a primer plano, sin consultas periódicas. Mobile pausa la suscripción mientras
se edita el orden. Antes de guardar se comprueban la propiedad y las listas para
detectar cambios concurrentes. El backend actual solo autoriza al propietario;
no existe un permiso de administrador independiente para esta operación.

El backend guarda cada movimiento por separado. Si una petición falla después
de otras exitosas, la app recarga el estado real y avisa que el guardado pudo ser
parcial. Se sale del modo edición y se recarga el orden real antes de volver a editar.
Para probar estos cambios en un APK empaquetado, recompilalo e instalalo de nuevo.

## No leídos

Usa `UnreadProvider` / `useUnread` de `@discordia/core` (el mismo estado que la web),
montado en `src/unread/MobileUnreadProvider.tsx` solo para las pantallas con sesión:

- **Inicio:** punto en los servidores con algo sin leer y botón **Marcar todo como
  leido** (solo si hay algo sin leer).
- **Servidor:** canales sin leer en negrita con una marca a la izquierda (no en el
  modo de edición del orden).
- **Canal:** se registra como canal abierto y se marca leído con el `messageId` del
  último mensaje cargado (debounce de 500 ms), solo con la app en primer plano.
- **Ciclo de vida:** en segundo plano nada cuenta como visible. Al volver se
  reconecta el socket de notificaciones y core recarga `GET /read-states` en ese
  `connect`.

Si el GET o el socket fallan, la app sigue funcionando sin indicadores.
