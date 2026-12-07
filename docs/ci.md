# CI de Mobile

## Alcance y estructura

`.github/workflows/ci.yml` corre en todos los push y pull requests. El check
`Mobile checks` instala dependencias desde los lockfiles, ejecuta ESLint,
`tsc --noEmit`, la suite completa de Vitest y todas las suites Node.
Tiene permisos `contents: read`, timeout de 20 minutos, caché de descargas npm
y cancelación de ejecuciones anteriores de la misma referencia.

No requiere servidores Discordia, bases de datos, credenciales de Mercado Pago
ni archivos `.env`. Los servicios y primitivas nativas se sustituyen por los
mocks existentes. No ejecuta Metro, compilaciones Android/iOS, emuladores,
Hermes real, distribución ni comprobaciones obligatorias de cobertura.
El test del verificador de APK usa buffers sintéticos: no genera un APK.

La dependencia `@discordia/core` es `file:../discordia-web/packages/discordia-core`
y se consume como TypeScript fuente. `test:editor` usa el Vitest de Web; la
configuración también resuelve allí Testing Library, jsdom y un único React
con su renderer DOM. Por eso se necesitan dos repositorios hermanos:

```text
workspace/
  discordia-mobile/
  discordia-web/
    packages/discordia-core/
```

CI fija Web a `c6d617612d873108e729ebd2bc21fee02498d73e`, revisión utilizada
para validar los contratos actuales. No sigue una rama flotante. Para actualizar
Core o sus herramientas de tests, cambiar esa referencia en un PR y volver a
ejecutar todas las validaciones. No hay build de la aplicación Web ni cambios
en ese repositorio.

## Acceso al repositorio hermano

Si Web es privado, el `GITHUB_TOKEN` de Mobile no concede acceso a otro
repositorio. Configurar en Mobile el Actions secret `CORE_REPOSITORY_TOKEN`
con un token fine-grained que tenga únicamente **Contents: Read** sobre
`Discordia-IS2-2026/discordia-web` (y autorización de la organización si aplica).
El checkout no conserva credenciales. No usar tokens de servicios ni secretos
productivos. Si Web es público, se puede utilizar el `github.token` del job.

Los PR de forks no reciben ese secret y no podrán obtener un Core privado.
No usar `pull_request_target` ni ejecutar código de forks con credenciales
privilegiadas para evitar esta limitación. Requieren un flujo de revisión
confiable o publicar/distribuir Core de forma adecuada en una iteración futura.

## Validaciones locales

En un directorio de trabajo con ambos repositorios y Node 24 instalado:

```bash
cd discordia-mobile
nvm use
npm ci --prefix ../discordia-web
npm ci
npm run lint
npm run typecheck
npm test
```

`npm test` ejecuta `test:editor` (Vitest sin watch) y `test:node`
(`node --experimental-strip-types --test scripts/*.test.mjs`). Los comandos
específicos de menciones, reordenamiento, voz, no leídos, roles/Core y DMs se
conservan para diagnóstico; sus pruebas ya están incluidas en esas suites.
La verificación CI requiere los archivos del hermano Web en la revisión fijada;
no cambiar ramas ni descartar trabajo local para reproducirla: usar otro checkout
limpio si la revisión local es distinta.

`.node-version` y `.nvmrc` seleccionan la línea 24; `engines.node` conserva el
requisito `>=24` del README y Core. El runner local auditado utiliza Node
24.21.0 y npm 11.19.0.

## Lint y formato

ESLint utiliza las recomendaciones de ESLint y TypeScript y las reglas
recomendadas de React Hooks, siguiendo Web sin incorporar reglas de Fast
Refresh específicas de Vite/DOM. Se comprueban código propio, tests, scripts
y configuración, no archivos generados ni proyectos nativos generados.
Los adaptadores jsdom tienen globals de navegador/tests; los scripts y plugins
CommonJS tienen globals Node. TypeScript comprueba los globals nativos de Expo/RN.

Los argumentos de callbacks/mocks intencionalmente no utilizados deben comenzar
con `_`; las variables locales sin uso siguen siendo errores. Solo en el mapa
de audio se permiten los `require()` literales de `.mp3` que necesita Metro.
No se permite de forma general importar módulos con `require()` en TypeScript.

Se quitaron una constante y algunos imports/desestructuraciones sin uso, sin
alterar el comportamiento de la aplicación. Las seis advertencias preexistentes
de `react-hooks/exhaustive-deps` permanecen visibles con la severidad recomendada:
`MembershipRevocationWatcher`, `PremiumProvider`, `ServerScreen` (tres) y
`useVisibleChannels`. Requieren revisar ciclos de vida y concurrencia antes de
cambiar dependencias o cleanups; no se desactivaron para hacer pasar CI.

No había formatter configurado y el repositorio mezcla estilos. No se agrega
un check global de Prettier que exigiría un reformateo masivo. Su adopción debe
ser un cambio separado, con baseline acordado, sin mezclarlo con CI.

La instalación también puede advertir sobre el peer React/React DOM transitivo
de LiveKit y vulnerabilidades del árbol existente. No se usa `--legacy-peer-deps`
ni `npm audit fix --force`; su resolución requiere una revisión de dependencias
y validación nativa independiente.

## Branch protection (configuración manual)

Después de subir estos archivos y obtener la primera ejecución, agregar el
status check requerido **Mobile checks** a las reglas de `main` y `dev` según
las convenciones del equipo, exigir PR y la actualización de la rama antes de
mergear si corresponde. Conservar el mismo nombre de job para no romper esas
reglas. No se modifican reglas remotas desde este cambio.
