import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

// Sin `import { defineConfig } from 'vitest/config'`: vitest lo instala
// discordia-web, no mobile, y el config se carga desde esta carpeta.
// (defineConfig solo devuelve el objeto.)
const webRequire = createRequire(
  new URL("../discordia-web/package.json", import.meta.url),
);

// Matchers de DOM (toBeInTheDocument, toHaveTextContent), instalados en discordia-web.
// El mismo archivo para el setup y para los tests que lo importan: se carga una vez.
const jestDomVitest = fileURLToPath(
  new URL(
    "dist/vitest.mjs",
    pathToFileURL(webRequire.resolve("@testing-library/jest-dom/package.json")),
  ),
);

/** @type {import('vitest/config').UserConfig} */
export default {
  root: fileURLToPath(new URL(".", import.meta.url)),
  esbuild: { jsx: "automatic" },
  // El setup de jest-dom vive en discordia-web, fuera de este root.
  server: { fs: { allow: [fileURLToPath(new URL("..", import.meta.url))] } },
  resolve: {
    alias: [
      {
        find: "@testing-library/react",
        replacement: webRequire.resolve("@testing-library/react"),
      },
      {
        find: "@testing-library/user-event",
        replacement: webRequire.resolve("@testing-library/user-event"),
      },
      { find: "@testing-library/jest-dom/vitest", replacement: jestDomVitest },
      // Solo está en discordia-web: core lo importa desde ahí y los tests lo mockean
      // desde acá. Con el alias los dos apuntan al mismo módulo y el vi.mock aplica.
      {
        find: /^socket\.io-client$/,
        replacement: fileURLToPath(
          new URL(
            "build/esm/index.js",
            pathToFileURL(webRequire.resolve("socket.io-client/package.json")),
          ),
        ),
      },
      // Los íconos son fuentes nativas: en jsdom, un stub con el nombre del ícono.
      {
        find: /^@expo\/vector-icons\/.+$/,
        replacement: fileURLToPath(
          new URL("scripts/vectorIconsStub.tsx", import.meta.url),
        ),
      },
      // Use the same React instance as the DOM renderer used by these hook tests.
      { find: /^react$/, replacement: webRequire.resolve("react") },
      // Login con Google: módulo nativo, no parseable ni cargable en jsdom.
      {
        find: /^@react-native-google-signin\/google-signin$/,
        replacement: fileURLToPath(
          new URL("scripts/googleSignInStub.mjs", import.meta.url),
        ),
      },
      // PIN (SCRUM-48): almacenamiento seguro y bytes aleatorios, módulos nativos.
      {
        find: /^expo-secure-store$/,
        replacement: fileURLToPath(
          new URL("scripts/secureStoreStub.mjs", import.meta.url),
        ),
      },
      {
        find: /^expo-crypto$/,
        replacement: fileURLToPath(
          new URL("scripts/expoCryptoStub.mjs", import.meta.url),
        ),
      },
      // Elegir y recortar imágenes (Ajustes del servidor, perfil): módulos nativos.
      {
        find: /^expo-document-picker$/,
        replacement: fileURLToPath(
          new URL("scripts/documentPickerStub.mjs", import.meta.url),
        ),
      },
      {
        find: /^expo-image-picker$/,
        replacement: fileURLToPath(
          new URL("scripts/imagePickerStub.mjs", import.meta.url),
        ),
      },
      {
        find: /^expo-image-manipulator$/,
        replacement: fileURLToPath(
          new URL("scripts/imageManipulatorStub.mjs", import.meta.url),
        ),
      },
      // Degradados (el fondo de los avatares sin foto): módulo nativo.
      {
        find: /^expo-linear-gradient$/,
        replacement: fileURLToPath(
          new URL("scripts/linearGradientStub.tsx", import.meta.url),
        ),
      },
      // react-native-svg -> react-native (Flow): no parseable en jsdom. Lo importa
      // GoogleIcon; los tests no verifican el dibujo.
      {
        find: /^react-native-svg$/,
        replacement: fileURLToPath(
          new URL("scripts/svgStub.mjs", import.meta.url),
        ),
      },
      // lucide-react-native -> react-native-svg -> react-native (Flow): no parseable
      // en jsdom. Los tests no verifican íconos.
      // expo-audio es nativo: un reproductor falso que registra lo que se reproduce.
      {
        find: /^expo-audio$/,
        replacement: fileURLToPath(
          new URL("scripts/expoAudioStub.mjs", import.meta.url),
        ),
      },
      // Los mp3 de assets/sounds: en jsdom alcanza con un número (como lo da Metro).
      {
        find: /^.*\/assets\/sounds\/.*\.mp3$/,
        replacement: fileURLToPath(
          new URL("scripts/soundAssetStub.mjs", import.meta.url),
        ),
      },
      {
        find: /^lucide-react-native$/,
        replacement: fileURLToPath(
          new URL("scripts/lucideStub.mjs", import.meta.url),
        ),
      },
    ],
  },
  test: {
    include: [
      "scripts/createServer.test.tsx",
      "scripts/serverBoosts.test.tsx",
      "scripts/composerPicker.test.tsx",
      "scripts/premium.test.tsx",
      "scripts/points.test.tsx",
      "scripts/pointsApi.test.ts",
      "scripts/publicPremium.test.tsx",
      "scripts/metrics.test.tsx",
      "scripts/platformStatus.test.tsx",
      "scripts/coreRoles.test.ts",
      "scripts/roles.test.tsx",
      "scripts/channelPermissions.test.tsx",
      "scripts/useServerOrder.test.ts",
      "scripts/avatarUpload.test.ts",
      "scripts/attachmentPicker.test.ts",
      "scripts/voice/*.test.ts*",
      "scripts/channelScreen.test.tsx",
      "scripts/channelMessageActions.test.tsx",
      "scripts/pinnedMessages.test.tsx",
      "scripts/threadResolution.test.tsx",
      "scripts/sounds.test.tsx",
      "scripts/channelAccess.test.tsx",
      "scripts/directMessages.test.tsx",
      "scripts/messageSearch.test.tsx",
      "scripts/serverMedia.test.tsx",
      "scripts/unreadIndicators.test.tsx",
      "scripts/notifications.test.tsx",
      "scripts/ownershipTransferNotices.test.tsx",
      "scripts/avatarUpload.test.ts",
      "scripts/bans.test.tsx",
      "scripts/memberTimeout.test.tsx",
      "scripts/memberTimeoutChannel.test.tsx",
      "scripts/reports.test.tsx",
      "scripts/auditLog.test.tsx",
      "scripts/wordFilter.test.tsx",
      "scripts/membersSections.test.tsx",
      "scripts/push.test.tsx",
      "scripts/notificationSettings.test.tsx",
      "scripts/serverRail.test.tsx",
      "scripts/avatar.test.tsx",
      "scripts/twoFactor.test.tsx",
      "scripts/googleLogin.test.tsx",
      "scripts/logout.test.tsx",
      "scripts/serverSettings.test.tsx",
      "scripts/pin.test.ts",
      "scripts/recentEmojis.test.ts",
      "scripts/polls.test.tsx",
      "scripts/pinScreens.test.tsx",
      "scripts/friends.test.tsx",
      "scripts/friendInvites.test.tsx",
      "scripts/gifs.test.tsx",
    "scripts/customEmojis.test.tsx",
    "scripts/messageImages.test.tsx",
    "scripts/passwordInput.test.tsx",
    "scripts/messageTextStyle.test.tsx",
    "scripts/reactionUX.test.tsx",
    "scripts/forward.test.tsx",
    "scripts/linkPreviews.test.tsx",
    "scripts/markdown.test.tsx",
    "scripts/messageComponents.test.tsx",
    ],
    environment: "jsdom",
    globals: true,
    setupFiles: [jestDomVitest],
  },
};
