# discordia-mobile

App móvil de Discordia (Expo / React Native), que reutiliza el SDK compartido
`@discordia/core` (mismo código de `discordia-web/packages/discordia-core`).

**Stack:** Expo SDK 57 · React Native 0.86.3 · React 19.2 · TypeScript · AsyncStorage · `react-native-safe-area-context` (insets de status bar / navbar) · LiveKit (`livekit-client` + `@livekit/react-native`, voz)

---

## Tienda de puntos

Disponible desde **Mi perfil → Puntos**, como la sección Puntos de Ajustes de la
cuenta en la web. Consulta catálogo, saldo y ledger en Billing por Gateway; abre el checkout
en el navegador y recupera compras de Web/u otros dispositivos con el listado propio.
Permite varias compras pendientes, reintentos con la misma clave, descartes visuales
persistentes y consultas al volver al primer plano. El retorno nunca acredita puntos.
No requiere credenciales de Mercado Pago en la app ni nuevas dependencias.

Contrato, persistencia, límites del historial y pruebas:
[docs/points-store.md](docs/points-store.md).

## Kick y Premium

Para contratar Premium con cuentas de prueba de Mercado Pago, podés definir
`EXPO_PUBLIC_PREMIUM_TEST_PAYER_EMAIL` en `.env` (ver `.env.example`). Reemplaza
únicamente el correo del pagador enviado al checkout, no el usuario autenticado.
Sin valor se utiliza el correo de la cuenta de Discordia. Expo incorpora esta
variable al bundle: reiniciá Metro o reconstruí la APK después de cambiarla.
No configurar el reemplazo para pagos reales. La tienda de puntos todavía no
está implementada en Mobile.

- En **Miembros**, abrí las opciones de otro miembro y elegí **Expulsar del
  servidor**. Solo owner/ADMINISTRATOR ven esta acción; Servers valida la jerarquía
  vigente. La confirmación aclara que puede regresar con una invitación y no crea
  un ban. La notificación `membership.revoked` retira al usuario expulsado de las
  pantallas del servidor y de su llamada, incluso con un borrador administrativo.
- En **Mi perfil → Discordia Premium**, consultá planes, contratación y cobertura
  pagada. **Continuar con Mercado Pago** abre el checkout alojado en el navegador.
  Volvé manualmente a la app: se consulta Billing al recuperar primer plano, sin
  dar por confirmado el pago. También está disponible **Actualizar estado**.
- **Cancelar renovación** requiere confirmación. Una respuesta pendiente de
  verificación no se presenta como éxito y puede consultarse nuevamente. Los
  períodos pagados mantienen su vigencia y la corona del perfil hasta vencer.
  Los perfiles públicos y los miembros cargados muestran también la corona
  consultando Billing por lotes, sin una petición por miembro.
- Los clientes compartidos `billingApi` usan el Gateway autenticado e
  `Idempotency-Key`; no se guardan credenciales de Mercado Pago ni tarjetas.
  La única ventaja anunciada es la insignia, no adjuntos, emojis ni boosts.

El entorno debe desplegar las rutas Billing y Kick de Gateway/Servers y disponer
de un catálogo Billing. La versión de Servers sin Kick responderá sin implementar
esa operación. El retorno de Mercado Pago utiliza la URL configurada en Billing;
no se agregaron deep links nativos. Probar con cuentas y credenciales de prueba,
nunca pagos reales para validar la interfaz.

Pruebas específicas (todas las operaciones financieras están simuladas):

```bash
npm run test:editor -- scripts/premium.test.tsx scripts/bans.test.tsx
```

## Requisitos

### Incidencias de la plataforma

**Mi perfil → Ayuda → Estado de la plataforma** permite consultar el estado actual
(operativo, degradado o en mantenimiento) y los incidentes activos con descripción,
servicios afectados y fecha. Los avisos aparecen arriba a la derecha, de uno en uno,
con botones para navegar y cerrar, y **Ver estado** abre esa misma pantalla. Cerrar un aviso no elimina el incidente: sigue
disponible en la consulta durante la sesión.

La consulta usa `GET /platform/status`. Los cambios se reciben por el WebSocket
autenticado de notificaciones (`platform.status.updated`, originado por RabbitMQ),
sin polling. Se vuelve a consultar al reconectar y al regresar a primer plano.
Publicar, resolver y eliminar siguen siendo acciones del backoffice.

Pruebas: `npm --prefix ../discordia-web exec -- vitest run --config ../discordia-mobile/vitest.config.mjs scripts/platformStatus.test.tsx`.

### Entorno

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

| Dónde corre la app | API / WS                                                  |
| ------------------ | --------------------------------------------------------- |
| Emulador Android   | `http://10.0.2.2:3000` (este es el caso de uso más común) |
| iOS simulator      | `http://localhost:3000`                                   |
| Celular físico     | `http://<IP-LAN-del-host>:3000`                           |

Variables (ver `.env.example`; Expo carga `.env`): `EXPO_PUBLIC_API_URL` (gateway),
`EXPO_PUBLIC_MESSAGING_URL` (socket de mensajería, directo a messaging),
`EXPO_PUBLIC_NOTIFICATIONS_URL` (socket de no leídos; por defecto la misma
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
package `com.discordia.mobile`). Por defecto hornea el **backend desplegado**
(HTTPS/WSS); para red local usá `DISCORDIA_ENV=local` o `USE_LAN=1`, o pasá las
`EXPO_PUBLIC_*` para apuntar a otro destino:

```bash
EXPO_PUBLIC_API_URL=http://192.168.1.10:3000 ./scripts/build-apk.sh
```

Antes de compilar, el script ejecuta TypeScript para comprobar la compatibilidad
con `@discordia/core`. Si faltan exports del paquete compartido, el build se detiene.

---

## Canales de voz

Misma funcionalidad y mismo contrato que la web (SCRUM-21 unirse, 22 salir, 23 silenciar,
24 participantes, 66 quién habla). Ver `discordia-infra/contracts/voice-api.md`.

**Cómo funciona.** `discordia-voice` NO maneja audio: decide si podés entrar y te da un token.
El audio va directo entre la app y LiveKit Cloud.

1. Tocás un canal de voz (🔊) en la pantalla del servidor → `POST /voice/channels/:id/join`
   por el gateway (`voiceApi` de `@discordia/core`). Devuelve `url` + `token` de LiveKit.
2. La app abre la sesión de audio del sistema y se conecta a LiveKit con ese token.
3. Pide el permiso de micrófono (Android lo pide en tiempo de ejecución; iOS la primera vez).
   Si lo negás, entrás como **oyente** con un aviso.
4. La barra de abajo (`VoiceBar`) queda visible en todas las pantallas: silenciar / salir.
   La llamada **sigue al navegar** porque `VoiceProvider` vive por encima de las pantallas.
5. Quién está conectado: socket `/voice-socket` del gateway (snapshot + deltas), igual que la web
   (`useVoicePresence` de `@discordia/core`). Se ve en el panel **EN VOZ** y como contador
   (`🔊 General · 2`) en la lista de canales.

### Llamadas privadas (1 a 1) y silenciar localmente
- **Iniciar**: botón de teléfono en el encabezado del chat directo → `POST /voice/calls`
  (`callsApi` de `@discordia/core`). Quien llama se conecta al audio de entrada y ve «Llamando…».
- **Recibir**: el mismo socket `/voice-socket` entrega `call:incoming` (`useCallSignals`). Aparece el
  aviso `IncomingCallBanner` sobre cualquier pantalla y el teléfono vibra. **Atender** conecta el audio;
  **Rechazar** o no contestar (30 s) termina la llamada y a quien llamó le llega el motivo.
- **Cortar**: el botón rojo de `VoiceBar` termina la llamada para los dos. Si a alguien se le cae la
  conexión, el webhook de LiveKit la termina.
- **Silenciar a otro solo para mí**: botón de parlante en `VoiceBar` (llamada), en la lista EN VOZ y en la
  cuadrícula de cámaras. Baja a 0 el volumen de esa persona en este teléfono (`participant.setVolume`);
  no cambia lo que oyen los demás ni lo que ella transmite. Se olvida al salir.
- Con la app cerrada o en segundo plano, discordia-notifications manda un push «Llamada entrante» (solo si el
  destinatario tiene los push activados). Al tocarlo se abre el chat directo; si la llamada ya venció (30 s),
  el aviso no se muestra. El timbre y la vibración continuos son solo con la app abierta.

6. Silenciado y aro verde salen de **datos en vivo de LiveKit** (`TrackMuted`, `ActiveSpeakersChanged`),
   no del snapshot de presencia.

```
src/voice/            VoiceProvider (LiveKit), VoiceContext, useVoice, micPermission, cameraPermission, voiceLogic (puro)
src/components/voice/ VoiceBar, VoiceChannelsPanel, VoiceParticipantList, ScreenShareStage (pantallas flotante), CameraGrid (cuadricula de camaras, arriba de la pantalla)
```

**Requiere un build nativo (dev build o APK), NO funciona en Expo Go**: usa módulos nativos
de WebRTC. Los plugins de `app.json` (`@livekit/react-native-expo-plugin`,
`@config-plugins/react-native-webrtc`) los configuran en `expo prebuild`.

Permisos: Android `RECORD_AUDIO`, `CAMERA` (solo para encender la cámara), `MODIFY_AUDIO_SETTINGS`,
`BLUETOOTH_CONNECT` (se bloquea `SYSTEM_ALERT_WINDOW`, que la voz no usa). iOS:
`NSMicrophoneUsageDescription`, `NSCameraUsageDescription` y `UIBackgroundModes: audio`. Cambiar
permisos o plugins de `app.json` requiere `expo prebuild` y un rebuild nativo.

**Límite conocido.** En Android, si la app pasa a segundo plano mucho tiempo el sistema puede
cortar el micrófono: mantener la llamada con la pantalla apagada requeriría un *foreground
service*, que no está incluido.

### Backend desplegado (EC2 + DuckDNS)

La voz solo anda contra un backend con **HTTPS** (el micrófono lo exige) y con `discordia-voice`
y LiveKit Cloud configurados (ver la guía de deploy de infra). Copiá las URLs de
`.env.production.example` y compilá:

```bash
DISCORDIA_ENV=prod ./scripts/build-apk.sh      # APK release apuntando a los hostnames desplegados
```

o, para desarrollo contra el backend desplegado (dev build con Metro):

```bash
set -a; . ./.env.production.example; set +a
npx expo run:android          # o: npx expo run:ios
```

Las `EXPO_PUBLIC_*` se hornean al compilar: si cambia un hostname hay que **recompilar**.
El script regenera el bundle JavaScript en cada build y verifica las URLs dentro del APK
antes de copiarlo a `dist`. En modo `prod` rechaza URLs HTTP/WS heredadas de la terminal;
eliminá esas variables con `unset` o reemplazalas por las URLs HTTPS/WSS desplegadas.
Los defaults de chat REST y RabbitMQ apuntan al dominio de la API, según `discordia-infra/Caddyfile`.

Si falla el registro en un APK release, `adb logcat -s ReactNativeJS` muestra `[register]`
con la URL efectiva, el estado HTTP (si hubo respuesta) y el error, sin datos del formulario.

La app depende de `@discordia/core` de `../discordia-web`, incluyendo sus funciones
de voz, menciones y búsqueda. Al cambiar de rama en web, ejecutá `npm run typecheck`
en mobile para comprobar que esa versión del core incluya las funciones necesarias.

**Probar con 2 personas:** dos celulares (o un celular y la web) con usuarios distintos, ambos
miembros del mismo servidor con un canal de voz. Uno entra; en el otro tiene que aparecer en
**EN VOZ** sin recargar; hablar enciende el aro verde; silenciar muestra 🔇; salir lo quita.

## Estructura

```
src/
  config.ts        # buildConfig(): apiUrl / messagingUrl / apiRoutes (desde EXPO_PUBLIC_*)
  storage.ts       # createMobileStorage(): AsyncStorage de sesión para discordia-core
  theme.ts         # colores / spacing
  navigation.tsx   # NavigationProvider + useNav (auth, servidores, canales y MD)
  directMessages.tsx # Inbox y socket privado compartidos durante la sesión
  App.tsx          # bootstrap: createMobileStorage + configureDiscordia + AuthProvider
  screens/
    LoginScreen.tsx     # login (aplica discordia-auth)
    HomeScreen.tsx      # lista de servidores (FlatList + refresh)
    ServerScreen.tsx    # canales agrupados por categoría
    ChannelScreen.tsx   # chat realtime (socket.io, pending + retry, conexión)
    DirectMessagesScreen.tsx # conversaciones privadas existentes
    DirectMessageScreen.tsx  # historial, envío y acciones de mensajes privados
scripts/
  build-apk.sh     # build de APK universal reproducible
```

## Scripts

| Comando                        | Qué hace                                                            |
| ------------------------------ | ------------------------------------------------------------------- |
| `npm run start`                | `expo start` (Metro)                                                |
| `npm run android`              | `expo run:android` (build nativo + device)                          |
| `npm run ios`                  | `expo run:ios`                                                      |
| `npm run typecheck`            | `tsc --noEmit`                                                      |
| `npm run lint`                 | ESLint para TypeScript, React Hooks, adaptadores y scripts           |
| `npm test`                     | Todas las pruebas Vitest y Node, sin watch                         |
| `npm run test:node`             | Todas las suites `scripts/*.test.mjs`, incluida la validación sintética del backend del APK |
| `npm run test:reordering`      | Pruebas del orden, permisos, conflictos y persistencia (Node 24)    |
| `npm run test:mentions`        | Pruebas del borrador de menciones del composer (texto visible vs. token de alambre) |
| `npm run test:editor`          | Pruebas de edición, voz, canales, búsqueda y mensajes directos; usa Vitest del workspace Web |
| `npm run test:voice`           | Lógica de presencia, silenciado y participantes                     |
| `npm run test:unread`          | Reconexión de no leídos al volver a primer plano                     |
| `npm run test:direct-messages` | Pruebas de pantallas, permisos, navegación, REST y eventos privados |
| `./scripts/build-apk.sh`       | APK release universal                                               |

## Integración continua

El workflow [CI](.github/workflows/ci.yml) valida cada push y pull request con
Node 24 (`.nvmrc`, `.node-version` y `engines`), `npm ci`, ESLint, TypeScript y
todas las suites de tests. No compila aplicaciones ni genera bundles de Metro.

Core y las herramientas de tests requieren `discordia-web` como directorio
hermano. El workflow fija una revisión compatible y puede requerir un token
de **solo lectura del repositorio Web**, no secretos de producción.
Ver [validaciones locales, acceso a Core y branch protection](docs/ci.md).

## Búsqueda y menciones

Desde un servidor, **Buscar mensajes** permite buscar por texto, autor o ambos,
paginar resultados y abrir el canal de un resultado. Requiere el core compartido
de `discordia-web` actualizado en `dev` y el backend Messaging con búsqueda.

En los canales de texto se pueden mencionar miembros, roles y `@everyone`.
El autocompletado de `@everyone` depende del permiso confirmado por Servers.
Los indicadores de no leídos se actualizan al regresar la app a primer plano.
La sesión de voz y el inbox de DMs se mantienen al cambiar de pantalla.

## Mensajes directos

Desde Inicio, **Mensajes directos** muestra únicamente conversaciones existentes.
No hay buscador ni lista de personas en esa pantalla. Para iniciar un chat, abrí
un servidor y su pantalla de miembros, tocá o mantené presionada otra persona y
elegí **Mandar MD**. El mismo menú muestra **Transferir propiedad** únicamente al
owner al seleccionar otro miembro. Sobre tu propio usuario no aparecen acciones.

Si ya existe una conversación, se retoma su historial, incluso si estaba en una
página posterior del inbox. El primer envío crea la conversación; abrir a un
miembro no envía nada. Los mensajes fallidos por red o servicio quedan visibles y **Reintentar envío**
conserva el mismo `clientMsgId`. Podés cargar mensajes anteriores, tocar o mantener
presionado un mensaje para reaccionar, y editar o eliminar tus propios mensajes.

Para bloquear o desbloquear, abrí **⋮ / Acciones de conversación** en el chat,
o el panel de acciones de otro miembro del servidor. Ambas acciones requieren
confirmación; cancelar conserva el estado. Sobre tu propia cuenta no se ofrecen
acciones de bloqueo y la transferencia de propiedad sigue disponible solo al owner.

Un bloqueo en cualquiera de los dos sentidos impide nuevos MD y conserva el
historial para ambos. El chat muestra **Bloqueaste a este usuario**, con una
acción para desbloquear, o **No se puede enviar el mensaje** cuando la otra
persona no está disponible para recibir tus MD. La escritura y los reintentos
quedan deshabilitados; el bloqueo se muestra como información, sin un error de envío.
Si se descubre al enviar, el texto vuelve al borrador. Desbloquear elimina solo
tu bloqueo: si la otra persona mantiene el suyo, el envío sigue deshabilitado.

El estado se consulta al abrir el chat, al reconectar y al volver del segundo
plano, sin polling. Un cambio remoto con el chat activo se detecta en el próximo
envío o sincronización. Mobile y Web reutilizan `useDirectBlock` de `@discordia/core`
y los endpoints autenticados `/direct-messages/blocks/:userId`, cuyo GET devuelve
`{ blocked, canSend }`. Hace falta Messaging actualizado. Los menús ocultan acciones
de bloqueo si no pueden consultar su estado y reintentan al reabrirse. Los fallos
de conexión o persistencia conservan sus errores y reintentos habituales.
Las llamadas de voz privadas (1 a 1) salen del encabezado de la conversación y validan
el bloqueo en voz (ver «Llamadas privadas» más abajo). Las videollamadas siguen pendientes.

Se reutilizan los endpoints autenticados del Gateway y el namespace Socket.IO
`/direct` de Messaging. Messaging publica los eventos por RabbitMQ y su fanout
los entrega solo a los dos participantes. Mobile mantiene un socket de MD durante
la sesión, compartido por todas sus pantallas; el chat de un canal conserva su
conexión independiente. El inbox y el chat se sincronizan al reconectar y al
volver del segundo plano, sin consultas periódicas ni botones de actualización.

El core compartido escucha `dm.created`, `dm.updated`, `dm.deleted`,
`dm.reaction.added` y `dm.reaction.removed`, los mismos nombres que publica
Messaging en RabbitMQ. Para el chat, `dm.created` llega por Socket.IO con el
mensaje completo recuperado de Cassandra; el evento Rabbit no contiene texto.
Al desplegar estos nombres hay que reconstruir e instalar el APK y actualizar
Messaging/Web. Los clientes anteriores que escuchan `direct.*` deben actualizarse.

Se usan `EXPO_PUBLIC_API_URL` y `EXPO_PUBLIC_MESSAGING_URL` existentes; no hay
nuevas variables ni cambios de backend. El APK debe incluir esta versión del
front y Messaging/Gateway deben incluir sus endpoints y eventos de MD.

Para probar con Web y Mobile: iniciá sesión con dos usuarios diferentes, abrí un
MD desde un miembro y enviá el primer mensaje. Debe aparecer en la lista del
destinatario sin refrescar. Probá respuesta, edición, borrado y reacciones; luego
poné Mobile en segundo plano, enviá desde Web y volvé a la app. Comprobá que un
miembro común puede mandar MD al owner y no ve la opción de transferir propiedad.
Bloqueos de usuarios y estados de lectura requieren sus propias funcionalidades.

Las pruebas de UI usan adaptadores de componentes nativos en jsdom, con la
navegación y los hooks reales. Los gestos, teclado y diseño se verifican en un
dispositivo o emulador.

## Amigos

Misma funcionalidad que la web (US Amigos), con el `FriendsProvider` de
`@discordia/core`, montado en `App.tsx` adentro de `MobileUnreadProvider`.

- **Pantalla** `src/screens/FriendsScreen.tsx` (ruta `{ name: "friends", tab? }`), desde
  la fila *Amigos* de Mensajes directos:
  - *Amigos*: primero los conectados; tocar abre el MD y mantener presionado ofrece
    eliminarlo.
  - *Pendientes*: aceptar o rechazar las recibidas y cancelar las enviadas.
  - *Agregar*: por nombre de usuario exacto.
- **Acciones por usuario** (`src/friends/FriendActions.tsx`): en el perfil público y en
  las acciones de un miembro (`MembersScreen`). Los errores van en un `Alert` con el
  texto de `friendErrorMessage`.
- **Aviso en vivo** (`src/friends/FriendRequestWatcher.tsx`): un `Alert` "X te envió una
  solicitud de amistad" con *Ver*, igual que el de reportes. No se muestra si ya estás en
  la pantalla de Amigos. Con la app cerrada no hay push (pendiente).
- **Contadores:** las solicitudes recibidas suman en *Mensajes directos* del inicio y en
  la fila *Amigos*.
- **Bloquear corta la amistad:** `DirectBlockControl` borra la amistad (o la solicitud)
  después de bloquear.

Tests: `scripts/friends.test.tsx` (`npm run test:editor`).

### Link de invitación

En *Amigos → Agregar*, debajo del formulario por nombre
(`src/friends/FriendInviteSection.tsx`):

- **Compartir mi link:** pide el link (`friendInvitesApi.mine()`, el mismo mientras
  siga vigente) y abre el menú de compartir del sistema con
  `{EXPO_PUBLIC_WEB_URL}/friend-invite/{código}`.
  - Es un link de la **web**: quien lo recibe lo abre en el navegador, con o sin la app.
  - `EXPO_PUBLIC_WEB_URL` (en `src/config.ts`) tiene que ser la URL pública de
    discordia-web en el build de producción. El default, `http://localhost:5173`,
    solo sirve en desarrollo.
- **Revocar:** invalida el link para todos, con confirmación.
- **Tengo un link:** se pega el link entero o solo el código; `friendInviteCodeFrom`
  saca el código. Muestra quién invita y *Agregar*: quedan amigos al instante.

La app todavía no abre estos links sola (no hay deep links). Por eso el link se pega.
Tests: `scripts/friendInvites.test.tsx`.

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

## Notificaciones push (Android)

Push nativo con Expo Push Service (usa FCM por debajo), en `src/push/`. Solo Android:
en iOS no se registra nada.

- **Prerrequisitos** (sin ellos `expo prebuild` falla o la app no obtiene token):
  - `google-services.json` del proyecto de Firebase en la raíz, para el paquete
    `com.discordia.mobile` (`app.json` → `android.googleServicesFile`).
  - `extra.eas.projectId` en `app.json`: el projectId de EAS del proyecto de Expo, con
    las credenciales FCM (V1) cargadas en expo.dev. No hace falta EAS Build: el APK se
    sigue armando con `scripts/build-apk.sh`.
- **Registro:** al iniciar sesión (o restaurar la sesión), `registerForPush` crea el
  canal `default`, pide el permiso si todavía no se decidió (si se denegó, no insiste),
  obtiene el `ExponentPushToken[...]` y lo registra en `POST /push/devices`. El token se
  guarda en AsyncStorage (`discordia.push.token`) y se vuelve a registrar si cambia.
- **Logout:** `unregisterForPush` (`DELETE /push/devices`, como máximo 3 s) y después
  el logout. El logout por 401 no puede llamar al back: ese token lo limpia el back
  cuando Expo lo da por no registrado, o lo reasigna al próximo usuario del teléfono.
- **Con la app abierta** no se muestra nada (`src/push/notificationHandler.ts`): el
  socket ya actualiza los badges.
- **Al tocarla:** mención → el canal (`channel-link` por ids); DM → la conversación. En
  arranque en frío el destino espera a que haya sesión.
- **Preferencia:** el switch del perfil sigue siendo `GET`/`PUT /push/preferences`; si
  el sistema bloqueó las notificaciones, avisa con un acceso a los ajustes.

## Métricas del servidor en Android

Desde **Ajustes del servidor → Ver métricas**, el propietario o un administrador
puede elegir 7, 30 o 90 días y ver los totales, la evolución de miembros,
los mensajes diarios y los nuevos miembros por día. Los gráficos muestran los
ejes y permiten tocar un punto o elegir una fecha para consultar su valor.

**Exportar CSV** vuelve a validar los permisos y abre el selector nativo para
compartir o guardar el archivo. Incluye el nombre del servidor, fechas simples
y una fila por día del período elegido con miembros activos, mensajes y altas.
Los días sin actividad también se incluyen. Requiere los servicios de métricas
actualizados; no se reemplazan datos diarios faltantes por totales.
