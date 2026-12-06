# Tienda de puntos nativa

Acceso desde **Puntos** en el perfil propio (como la sección Puntos de Ajustes de
la cuenta en la web). La ruta `points` conserva `back`; usa la misma navegación
Android y saneamiento de destinos revocados que Premium. No modifica DM, voz,
roles, Premium ni la contratación de suscripciones.

## Contratos y autoridad

`src/points/api.ts` reutiliza `apiClient`, JWT y `getAuthHeaders` de Core. Core
actualmente expone el cliente Premium, pero no los contratos de Puntos; el adaptador
nativo sigue el contrato real y las validaciones del cliente Web actual, sin
importar componentes DOM ni modificar el paquete compartido.

- `GET /billing/point-packages`: catálogo habilitado dinámico.
- `POST /billing/me/point-purchases`: solo `{packageId}` y `Idempotency-Key` original.
- `GET /billing/me/point-purchases/:purchaseId`: snapshot local de una compra propia.
- `GET /billing/me/point-purchases?limit=100&cursor=...`: listado propio paginado.
  El adaptador admite `status=PENDING_PAYMENT`. Como Web, la recuperación recorre
  todos los estados para detectar también acreditaciones tardías y estados terminales.
- `GET /billing/me/wallet`: saldo/version como strings int64.
- `GET /billing/me/wallet/movements?limit=20&cursor=...`: ledger paginado.

El actor proviene de la autenticación de Gateway, nunca de un userId enviado por
Mobile. Se validan envelopes, UUIDs, estados, fechas, importes enteros string,
claves, identidad de compra/paquete, progreso del cursor y URLs de checkout.
Las consultas usan `no-store`, timeout de 20 s y cancelación al salir/cambiar de cuenta.
Los GET leen el estado persistido en Billing; no consultan Mercado Pago ni acreditan.
Solo `PAYMENT_CONFIRMED` con `creditedAt` permite mostrar compra exitosa.

## Persistencia e idempotencia

AsyncStorage ya es dependencia de Mobile. Se espera la escritura durable antes
de enviar cualquier POST; no se usa el adaptador fire-and-forget de sesión.
Cada intención ocupa un registro independiente:

`discordia.points.intents.v1:<actor>:<key>` → `{packageId, key, purchaseId?}`.

No se guardan URLs, estados financieros, saldo, tarjetas, emails ni tokens MP.
Las escrituras a la misma intención se serializan, preservan un ID ya conocido y
rechazan sustituciones inconsistentes. Las cuentas no comparten registros.
Un ref bloquea taps duplicados antes del primer await. Durante un POST la
navegación tiene un guard; si la app se cierra igualmente, la intención sigue en disco.

**Comprar** siempre representa una nueva intención con otra clave, aun con pagos
pendientes. **Retomar pago** reintenta exclusivamente la intención elegida con su
clave original. Timeout, desconexión, error de lectura, reinicio o foco nunca
reenvían POST automáticamente ni sustituyen claves. El listado vincula una
respuesta perdida por la clave original e incorpora compras de otros dispositivos.
Los intentos locales ausentes del listado no se eliminan.

Solo se muestran hasta dos avisos: uno pendiente de la **última intención entre
todas las compras** y un éxito por la acreditación nueva más reciente. Si esa
última intención se acredita, vence, termina o se descarta, no reaparece una
pendiente anterior. No hay acordeón de compras pendientes ni avisos históricos
o vencidos. Las operaciones anteriores siguen guardadas y reconciliándose.

La X de un pendiente conserva la clave existente
`discordia.points.dismissed.v1:<actor>:<purchaseId>`; un éxito usa
`discordia.points.dismissed-success.v1:<actor>:<purchaseId>`. Ambas preferencias
persisten tras reinicios y logout/login, separadas por cuenta, compra y tipo.
No se sincronizan entre dispositivos. Descartar un pendiente no impide que su
acreditación posterior muestre un éxito; descartar el éxito sí evita que reaparezca.
Una X pendiente que termina de guardarse después de acreditarse no oculta el éxito.

Los recibos de avisos `discordia.points.notices.v1:<actor>:...` registran si la
compra se inició localmente, se observó sin acreditar o se recuperó ya acreditada.
Son metadatos visuales, no estados financieros ni saldos. Recuperar una compra
histórica ya pagada no genera éxito; observar una acreditación de una intención
local o de una compra antes pendiente sí lo permite, aunque sea antigua.
Se conserva además la fecha de creación para mantener el orden tras reiniciar
si falla una consulta de detalle. Un timer local oculta el aviso al vencer,
sin cancelar ni detener la verificación del pago.
La selección inicial espera la recuperación de compras para no mostrar una
pendiente anterior mientras se carga la última. Los refrescos posteriores
conservan los datos existentes. Si falla guardar el descarte, el aviso sigue
visible con un error. No borrar datos de la app para resolver un pago incierto.

## Navegador, retorno y ciclo de vida

`Linking.openURL` abre exclusivamente URLs HTTPS de Mercado Pago Argentina con
`/checkout/v1/redirect?order_id=...`, sin credenciales, puertos ni fragmentos.
**Continuar en Mercado Pago** abre el enlace existente, sin otro POST. Si falla
el navegador, el checkout y su intención quedan recuperables.

Al montar y al pasar de background/inactive a active, se agrupan consultas del
listado. Las páginas se recorren secuencialmente; no se hace GET individual para
cada compra incluida. Para IDs locales ausentes queda el fallback de detalle.
Los GET individuales se deduplican por intención y se limitan a dos simultáneos.
Un detalle o POST más reciente gana frente a un listado atrasado; una acreditación
no se degrada a pendiente. Las respuestas de la sesión anterior se descartan.

Después de volver al primer plano hay hasta **ocho GET adicionales en total**,
separados por 3 s y rotando entre compras pendientes conocidas, para esperar la
confirmación asíncrona. No son ocho por compra ni polling permanente. El seguimiento
termina ante error, cooldown, ausencia de pendientes, background o salida de pantalla.
429/503 conservan la intención y respetan `Retry-After` (5 s si no viene).

Billing configura una back URL por aplicación de Mercado Pago. Se conserva la
URL HTTPS existente (`https://<web>/points/return`), que puede abrir Web en el
navegador. El esquema nativo `discordia` existe, pero no hay un handler de retorno
de pagos: no se inventó un deep link ni se cambió el backend. Volver manualmente
a Mobile activa la reconsulta. Ninguna redirección concede puntos.

## Presentación y diferencias con Web

Pantalla completa con safe areas, grilla de dos columnas calculada según el ancho
disponible, catálogo por precio ascendente, iconos crecientes y bonus calculado
con BigInt respecto de la tarifa básica real. Botones de al menos 48 dp, texto y
tamaño estables con indicador superpuesto; saldo e historial previos quedan
visibles durante la actualización. Un único ScrollView contiene los avisos y el acordeón de historial;
no hay alturas fijas ni scrolls verticales anidados.

El historial carga 20 movimientos iniciales. **Limitación compartida con Web:**
Billing pagina el ledger por versión ascendente, comenzando por los más antiguos.
Mobile presenta los más recientes **de las páginas cargadas** primero, conserva
`balanceAfter` histórico y lo aclara mientras quedan páginas. No puede garantizar
los últimos 20 globales sin otro contrato o descargar todo el ledger. No se
modificó Billing. Cargar más mantiene el cursor y refrescar vuelve a consultar el
mismo número de páginas cargadas, sin vaciar el historial ni colapsar acordeones.

## Verificación

- `npm run test:editor -- scripts/points.test.tsx scripts/pointsApi.test.ts`.
- Suite completa `npm run test:editor`; `npm run typecheck`.
- Con la app de desarrollo abierta en el emulador Android y Metro activo:
  `npm run test:points:hermes` (Metro por defecto en `http://127.0.0.1:8081`,
  configurable con `POINTS_METRO_URL`). Ejecuta los mismos casos de cantidades y
  precios sobre el módulo real cargado en Hermes, sin operaciones de compra.
  Verifica cero, negativos, centavos, valores fuera del rango seguro de Number y
  bonus con multiplicaciones grandes. Un resultado en Node/Vitest no reemplaza
  esta comprobación.
- Suites Node existentes y bundle Metro/singletons como en `scripts/build-apk.sh`.

Los puntos se agrupan como texto decimal, con puntos de miles. Los precios usan
división y resto BigInt sobre el valor absoluto, signo separado y dos centavos
con coma decimal (`ARS -0,01`). No se pasa BigInt ni su string a Intl.NumberFormat:
en Hermes el primero puede lanzar `Cannot convert BigInt to number` y el segundo
puede redondearse al convertirse internamente a Number. Las comparaciones de
catálogo, versiones y movimientos, la validación int64 y el cálculo de bonus
conservan BigInt; los datos de API y almacenamiento conservan strings. Los Number
de `storage.ts` se usan para timestamps de avisos, no para puntos ni precios.

Para prueba manual **sandbox autorizado**, actualizar Billing/Gateway con el
listado, habilitar checkout de Puntos y usar credenciales de prueba en backend.
No configurar secretos de MP en Mobile. Entrar desde el perfil, comprobar saldo,
catálogo, bonus y paginación; comprar, volver sin pagar y comprobar que no aparece
éxito. Dejar varias compras, cerrar avisos, reiniciar y reingresar; deben conservarse
claves/descartes. Abrir con la misma cuenta una compra creada en Web y continuar
sin POST nuevo. Confirmar manualmente en sandbox y comprobar una única
acreditación informada por Billing. Probar desconexión, reintento, cambio de cuenta,
Back de Android, TalkBack, pantallas pequeñas y retorno desde el navegador real.

Los tests automatizados usan almacenamiento y APIs simulados. Un bundle de Metro
no equivale a un APK validado ni reemplaza pruebas de gestos/layout en Android.
