# Contratos compartidos: métricas y estado de plataforma

## Métricas

La fuente de verdad es `discordia-servers/src/modules/metrics/metrics.service.ts`:
`GET /servers/:serverId/activity-metrics?period=7d|30d|90d` conserva sus contadores
agregados y puede devolver `daily`. Este campo se omite si Messaging no ofrece las
fechas necesarias; `daily[].activeMembers` también es opcional. Mobile no calcula
usuarios activos diarios a partir de totales ni reemplaza información ausente por
ceros. El gráfico de evolución de miembros conserva su endpoint independiente.

Después del merge de `main`, Core y Mobile usan el contrato original de dos
argumentos: `serverActivityCsv(metrics, serverName)` y
`serverActivityCsvFilename(metrics, serverName)`. Estas funciones exportan
los últimos N días calendario del desglose recibido, con el nombre del servidor.
Si faltan días o miembros activos diarios, la exportación informa un error y no
comparte un archivo ficticio. Los nombres se escapan y se neutralizan fórmulas CSV.

## Estado de plataforma

La fuente de verdad es Notifications (`src/platform/controller.ts`,
`src/platform/types.ts` y `docs/contracts/socket-events.md`, inspeccionados en su
rama `dev`). El contrato existente es `GET /platform/status`, autenticado y
proxificado por Gateway, con `{ status, incidents }`. El evento Socket.IO
`platform.status.updated` lleva `{}` y solo invalida el snapshot: se consulta de
nuevo, como al reconectar o recuperar primer plano. No determina por sí mismo
que la plataforma esté operativa.

El Core actualizado incluye los tipos, cliente y enlace al socket de esta
integración, sin importar hooks DOM en Mobile. No requiere una nueva API ni un
evento nuevo. El despliegue debe incluir una versión de Notifications que
implemente esos contratos. Un error HTTP sigue siendo un error recuperable, no un estado
"operativo" inventado.

## Accesibilidad en tests

El adaptador conserva los `radio` de React Native y su `checked`. Los tests de
permisos y notificaciones consultan ese rol y comprueban selección y efectos de
las acciones; los botones comunes siguen siendo botones.

## Divergencias de Git y auditoría Kick/Premium

La inspección encontró Mobile en `feat/premium`, Web/Core en `feat/kick-member`,
y cambios locales de compatibilidad previos. El desarrollador ya integró `main`
en Web; esta corrección no cambia ramas ni descarta trabajo local. Se mantienen
los contratos de métricas y plataforma recuperados por ese merge, sin helpers
CSV alternativos ni cambios en sus consumidores Web.

El módulo `packages/discordia-core/src/billing/`, ausente después de descartar los
cambios anteriores, se reconstruyó con los DTOs reales de Billing y el cliente
Premium de Web como referencia. Exporta `billingApi`, `isPremiumCheckoutUrl` y
tipos desde `@discordia/core` (no un subpath `/billing`). Usa JWT mediante Gateway,
Idempotency-Key en mutaciones, lecturas sin caché HTTP, validación de respuestas
y consultas individuales/por lotes de insignias. No reintenta operaciones, no
consulta Mercado Pago directamente ni decide vigencia a partir de providerStatus.
Los archivos nuevos y exports deben incluirse juntos en un futuro commit; no
basta con guardar solamente Mobile. No se ejecutaron merges, rebases ni staging.

Premium conserva la cobertura confirmada durante refresh secundarios y elimina
avisos viejos al obtener un snapshot nuevo. Un error HTTP al cancelar se sigue
de una lectura: solo un `FAILED`/`REVIEW_REQUIRED` confirmado permite usar una
clave nueva mediante una acción explícita. Los resultados inciertos conservan
su clave. Las claves de cancelación se asocian a la suscripción concreta; no se
reutilizan para otro contrato. Un checkout nuevo solo obtiene una clave nueva
después de confirmar la finalización del anterior. `PENDING_VERIFICATION` no se reenvía y `CREATING`/
`RECONCILIATION_REQUIRED` no ofrecen cancelar. Al retornar del checkout se hace
una lectura y hasta cuatro lecturas adicionales (1,5 / 3 / 5 / 10 segundos),
nunca nuevos pagos. Se detienen al confirmar cobertura, fallo definitivo,
segundo plano o desmontaje. Las insignias públicas consultan lotes de hasta 100
usuarios, con caché por actor/usuario de 30 segundos y revalidación al volver.

Kick sanea las rutas activas y los destinos `back`; el reingreso verificado puede
habilitar de nuevo la navegación. La lista autoritativa de servidores se vuelve
a consultar al recuperar foco/conexión, sin interpretar una falla de red como
expulsión. Los intentos pendientes de voz se invalidan al salir: una respuesta
tardía no puede activar el micrófono después de la revocación.

En Android real resta validar el cambio de aplicación hacia/desde Mercado Pago,
los permisos y sesiones de audio nativas, los cortes de red/segundo plano y la
representación accesible de insignias. Los tests financieros usan dobles; no se
hicieron cobros ni cancelaciones reales.
