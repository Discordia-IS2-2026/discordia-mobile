# ADR 0001 — Acceso con PIN en el dispositivo

- Estado: Aceptado
- Fecha: 2026-11-11
- Repos afectados: `discordia-mobile`. `discordia-users` no cambia: se usa `POST /auth/refresh` tal como está.
- Relacionado con: SCRUM-48 (registro con PIN) y SCRUM-49 (2FA)

## Contexto

SCRUM-48 pide que alguien ya registrado pueda entrar desde su celular con un PIN de al menos 6 dígitos, sin email ni contraseña:

- CA1: activar el PIN.
- CA2: entrar con el PIN.
- CA3: bloquear tras varios intentos fallidos y pedir el login completo.
- CA4: el PIN no sirve en otro dispositivo.

La app ya guardaba la sesión (access y refresh token). Faltaba decidir:

- dónde vive el PIN;
- qué desbloquea;
- cómo se relaciona con el 2FA;
- con qué se protege su hash.

## Decisión

1. **El PIN es un candado local: nunca viaja al servidor.**
   - Desbloquea la sesión guardada en `expo-secure-store` (Keystore de Android), con `WHEN_UNLOCKED_THIS_DEVICE_ONLY` (`src/pin/secureStorage.ts`).
   - Con el PIN activo, la sesión sale de AsyncStorage y vive solo en SecureStore (`src/storage.ts`).
   - Con el PIN correcto, `PinGate` renueva la sesión con `POST /auth/refresh` y recién entonces entra (`src/pin/PinGate.tsx`). El servidor sigue validando vencimiento, revocación y suspensión: un refresh vencido o revocado da 401 y manda al login; una cuenta suspendida da 403 y muestra el motivo.
2. **No vuelve a pedir el 2FA.**
   - La sesión guardada ya pasó por el 2FA, si la cuenta lo tiene, cuando se hizo el login completo.
   - El PIN combina algo que tenés (este dispositivo, con la sesión en su Keystore) y algo que sabés (el PIN).
3. **Bloqueo.**
   - 5 intentos fallidos bloquean el PIN 5 minutos y mandan al login completo (`src/pin/pinStore.ts`: `PIN_MAX_ATTEMPTS` y `PIN_LOCK_MS`).
   - Cada fallo se guarda antes de responder, así que cerrar la app no reinicia el contador.
   - Mientras dure el bloqueo se rechaza aunque el PIN sea correcto. Un login completo reinicia los intentos.
4. **CA4 por diseño.**
   - Todo (hash, salt, intentos y sesión) está en el Keystore de este dispositivo, con `THIS_DEVICE_ONLY`.
   - Además, `android.allowBackup` es `false` (`app.json`), así que no viaja en un backup ni en una restauración.
   - En otro teléfono no hay registro de PIN y se ve el login de siempre.
5. **Hash: SHA-256 nativo con salt.**
   - Es `expo-crypto` sobre salt de 16 bytes ‖ PIN (`hashPin` en `pinStore.ts`).
   - El registro guarda solo el hash y el salt, nunca el PIN, y la comparación es en tiempo constante.
6. **Cerrar sesión borra el PIN**, los intentos y la sesión de SecureStore, antes del logout de core (`src/useLogout.ts`). Un login de otro usuario en el mismo teléfono también desactiva el PIN del anterior (`src/storage.ts`).
7. **El PIN se pide solo al abrir la app en frío**, cuando no hay sesión en memoria. `PinGate` se monta solo sin usuario.

## Alternativas descartadas

- **Validar el PIN en el servidor (en `discordia-users`).**
  - Un PIN de 6 dígitos guardado en el servidor sería un secreto más para proteger, y un endpoint más para limitar contra fuerza bruta distribuida.
  - Además, exigiría atar el PIN a un identificador de dispositivo para cumplir CA4.
  - El candado local cumple los cuatro CA sin tocar el backend y sin cambiar qué valida el servidor, que es el refresh token.
- **Pedir el PIN también al volver de segundo plano.**
  - **Obligaba a cambiar core.** El `AuthProvider` de `@discordia/core`, compartido con la web, no tiene forma de bloquear la sesión sin cerrarla. Habría que agregarle un `lock()` al `AuthContext` o remontar el `AuthProvider`.
  - **Cortaba las llamadas de voz en curso** cada vez que se salía de la app un momento: remontar el `AuthProvider` desmonta la voz (que vive sobre las pantallas, en `Content` de `App.tsx`), los sockets y la navegación.
  - **Además, molestaba en los flujos que salen de la app y vuelven**, como el selector de imágenes o la app autenticadora.
  - Solo en frío cumple los cuatro CA. Bloquear al volver después de N minutos queda como mejora posible, si el equipo la quiere.
- **PBKDF2 (u otro hash lento) en JavaScript.**
  - Medido en el celular, con un APK de release: PBKDF2-SHA256 con 10 000 iteraciones (`@noble/hashes` sobre Hermes) tardaba ~4,7 s en cada entrada.
  - Con un PIN de 6 dígitos (10^6 combinaciones) ningún hash resiste una fuerza bruta offline: aun con 100 000 iteraciones se recorre entero en minutos en una PC.
  - Esos segundos de espera no compran seguridad. La protección real es SecureStore (el registro está cifrado por el Keystore y no sale del dispositivo) más el límite de 5 intentos. El salt evita las tablas precalculadas.
  - Los PIN que ya se habían creado con PBKDF2 se siguen verificando y, al acertar, se migran a SHA-256.

## Consecuencias

- Entrar con el PIN quedó en ~1,7 s, medido en el celular, incluido el `POST /auth/refresh`. El hash SHA-256 nativo tarda unos milisegundos.
- **No hay cambios en el backend** ni en los contratos. El PIN no cambia la vida útil de la sesión: cuando vence el refresh token, hace falta el login completo, con el 2FA si la cuenta lo tiene.
- **Quien desbloquea el teléfono y conoce el PIN entra a la cuenta en ese teléfono.** Es el modelo buscado, como en las apps bancarias. El límite de intentos y el bloqueo acotan la fuerza bruta en el dispositivo.
- **Root y Keystore:** con el teléfono rooteado y el Keystore comprometido se podría leer la sesión, pero eso ya pasaba sin PIN, porque la sesión igual estaba guardada.
- **Reinstalar la app o cambiar de teléfono pierde el PIN.** Hay que volver a entrar con email y contraseña y, si se quiere, activarlo de nuevo.
