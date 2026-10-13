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

| Dónde corre la app | API / WS                                                  |
| ------------------ | --------------------------------------------------------- |
| Emulador Android   | `http://10.0.2.2:3000` (este es el caso de uso más común) |
| iOS simulator      | `http://localhost:3000`                                   |
| Celular físico     | `http://<IP-LAN-del-host>:3000`                           |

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
| `npm run test:reordering`      | Pruebas del orden, permisos, conflictos y persistencia (Node 24)    |
| `npm run test:editor`          | Pruebas del modo edición; usa Vitest del workspace Web              |
| `npm run test:direct-messages` | Pruebas de pantallas, permisos, navegación, REST y eventos privados |
| `./scripts/build-apk.sh`       | APK release universal                                               |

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
Las llamadas privadas y su validación de bloqueo siguen pendientes.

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
