# Acceso efectivo a canales en Mobile

Servers es la autoridad: `GET /servers/:serverId/channels` devuelve el array de
canales visibles para el actor autenticado y `effectivePermissions` por canal.
Mobile no calcula roles, herencia ni overrides y no consulta un permiso por canal.

## Snapshot y navegación

`useVisibleChannels` utiliza `serversApi.listChannels` y `VisibleChannel` de Core.
Cada pantalla mantiene un snapshot del servidor, aislado por actor/servidor, sin
crear otra caché global. Se revalida al entrar a la pantalla, al volver a primer
plano y mediante `subscribeChannelAccessChanges` tras mutaciones administrativas
en Core. La lista de canales también conserva su refresco de orden existente.

Solo aparecen canales presentes en ese snapshot. Antes de montar el historial,
`ChannelScreen` valida también los objetos recibidos por navegación. La entrada
por IDs/notificaciones conserva `resolveChannelLink`, que consulta la misma API
filtrada. Si el canal desaparece de una respuesta válida, el historial se desmonta
y la navegación vuelve al servidor. Un 403/404 de Servers también invalida el
acceso. Un error transitorio conserva el snapshot y el borrador, muestra un error
recuperable y bloquea temporalmente el envío; no se interpreta como una lista vacía.

## Envío

Para TEXT, el compositor utiliza exclusivamente `effectivePermissions` y exige
`SEND_MESSAGES`. Si falta, muestra `⊘` (iconografía textual, sin dependencias
adicionales) y «No podés enviar mensajes en #nombre». El TextInput y Enviar quedan
deshabilitados con descripción accesible; no hay un aviso redundante debajo.
El borrador existente permanece visible y no se envía al recuperar permisos.

`useChannelRealtime` recibe `canSend`, `permissionsRevision`, `onSendForbidden`
y `onReadForbidden`. Core protege la llamada a Messaging y los reintentos, además
de los guards locales de la pantalla. La política de DM y de voz no cambia.

Ante un 403 de publicación, Core cancela el pendiente técnico y la pantalla
restaura el texto rechazado, sus menciones y lo escrito durante el request.
Se bloquea el envío y se fuerza una nueva consulta del listado del servidor.
Una denegación de lectura retira el historial y vuelve al servidor.

## Concurrencia y límites

Cada refresh tiene una generación local monotónica. Los refreshes posteriores
a un 403, invalidación o AppState descartan los requests anteriores con abort y
verificación de generación/identidad, incluso si el transporte ignora el abort.
Solo una lectura exitosa iniciada después de la denegación puede liberar el
bloqueo de Core. Los errores no avanzan la revisión. Los refreshes ordinarios
simultáneos comparten la petición en curso.

No hay polling ni eventos nuevos. Los cambios remotos se detectan al refrescar,
volver al primer plano o recibir una denegación; el snapshot no es una suscripción
realtime. Messaging sigue validando el permiso al publicar.

## Verificación y compatibilidad con Core

`scripts/channelAccess.test.tsx` ejercita la conversación real de Core sin sockets,
la carga filtrada, AppState, borradores, reintentos, 403 y carreras de requests.
Los adaptadores nativos de tests no reemplazan pruebas de gestos, TalkBack y
layout en un dispositivo. Un bundle Metro no certifica un APK.

Mobile importaba `useServerOrderAccess`, que no existe en Core. Se retiró esa
dependencia obsoleta de `src/useServerOrder.ts`: el orden de canales/categorías
utiliza el helper existente `canReorder` (solo owner), y antes de escribir
revalida ownership con `serversApi.list()`. ServerScreen conserva su refresco
de ownership en primer plano. No se usa `canManage` de los permisos generales:
ADMINISTRATOR puede administrar overrides, pero los contratos actuales de
PATCH de canales y categorías siguen siendo owner-only. La jerarquía de roles
es otra operación y conserva su autorización propia.

Una falla de verificación no inicia escrituras ni descarta el borrador de orden.
Las pruebas de listado ya no sustituyen el hook de orden para evitar el import
inexistente: montan la implementación real. No fue necesario modificar Core.
