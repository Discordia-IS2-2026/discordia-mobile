# Permisos de canal — Etapa 4

## Acceso

Desde un servidor, mantener presionado un canal TEXT o VOICE y elegir
**Editar permisos**. Hay también una acción de accesibilidad en la fila del
canal. El toque normal conserva su función de abrir el chat o unirse a voz.
Las opciones no están disponibles durante el reordenamiento de canales.

La visibilidad y el acceso usan `canManage` de `GET /servers/:serverId/permissions`:
owner o ADMINISTRATOR por roles asignados. MANAGE_ROLES por sí solo no habilita
esta administración. Servers revalida cada GET y cada mutación.

## Edición

`ChannelPermissionsScreen` utiliza directamente `useChannelPermissions` de Core.
El selector muestra todos los roles del snapshot ordenados por jerarquía. Cada
permiso de `availablePermissions` tiene un control nativo Permitir/Heredar/Denegar.
No se deriva el catálogo editable del tipo del canal en el cliente.

- Cambiar de rol conserva todos los borradores.
- **Deshacer cambios del rol** restaura sus arrays confirmados.
- **Restablecer permisos del rol** prepara un reset explícito y diferido.
- **Cancelar cambios** solicita confirmación y descarta los borradores del canal.
- **Guardar cambios** envía un único batch con `expectedVersion` y solo los roles
  modificados. No se utilizan PUT/DELETE individuales ni guardados automáticos.

Core valida los límites de 50 roles y 16 KiB UTF-8. No se fragmenta el batch ni se
eliminan permisos desconocidos para hacerlo válido. Los roles con permisos no
reconocidos se conservan y quedan bloqueados para edición/reset.

## Conflictos y actualización

Un 409 `CHANNEL_PERMISSIONS_VERSION_CONFLICT` conserva los borradores y bloquea
Guardar. **Descartar cambios y actualizar** pide confirmación y llama a
`refresh(true)`; Core reemplaza snapshot y borradores solo después de un GET
correcto y validado. Una consulta fallida no descarta nada ni adopta otra versión.
No hay comparación de snapshots ni rebase o reintento automático.

**Actualizar configuración** hace una lectura sin descartar borradores: Core
detecta cambios de versión y roles desaparecidos. Un rol nuevo requiere adoptar
un snapshot actualizado antes de editarlo. La selección se conserva por ID al
cambiar el orden remoto.

Al volver a primer plano se vuelven a consultar configuración y autoridad,
excepto durante un guardado. No se añadió una suscripción realtime nueva: cambios
de otro cliente se detectan al actualizar, volver al foreground o recibir un
rechazo del guardado. Un 403 bloquea las mutaciones y conserva el borrador.

## Navegación

El NavigationProvider permite un guard opt-in, registrado solo mientras está
montada esta pantalla. Todas las salidas por `go()` (incluidos otros canales y
servidores), Volver y BackHandler pasan por la protección de cambios pendientes.
El guard bloquea esas salidas durante el batch. Se limpia al desmontar.

El fin de sesión no se bloquea con borradores de la cuenta anterior. El cierre
forzado del proceso por Android no puede interceptarse y no se persisten
borradores en almacenamiento. No se cambió la política de navegación de las
pantallas anteriores.

## Verificación manual pendiente

Los tests usan Core real y APIs simuladas con adaptadores nativos para jsdom.
El bundle Android no equivale a un APK validado. Con SDK/dispositivo verificar:

1. Long press y acción accesible en TEXT/VOICE, sin interferir con el toque normal.
2. Selector, radios con TalkBack, escalado de fuente y scroll en pantalla pequeña.
3. Atrás con selector abierto, borradores pendientes y batch en curso.
4. Dos administradores editando: conflicto, recuperación fallida y exitosa.
5. Revocación de autorización y eliminación de roles desde otro cliente.
