import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  AuthContext,
  AuthProvider,
  authApi,
  configureDiscordia,
  createMemoryStorage,
  getStoredSession,
} from "@discordia/core";
import type { AuthContextValue, AuthSession, GoogleUsernameRequired } from "@discordia/core";

import { RecoveryCodeNotice } from "../src/components/RecoveryCodeNotice";
import { NavigationProvider, useNav } from "../src/navigation";
import type { Route } from "../src/navigation";
import { ChooseUsernameScreen } from "../src/screens/ChooseUsernameScreen";
import { LoginScreen } from "../src/screens/LoginScreen";
import { AccessibilityInfo } from "./nativeTestHost";
import { RegisterScreen } from "../src/screens/RegisterScreen";

const mocks = vi.hoisted(() => ({
  signInWithGoogle: vi.fn(),
}));

vi.mock("react-native", () => import("./nativeTestHost"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("react-native-svg", () => ({ default: () => null, Path: () => null }));
vi.mock("../src/auth/googleSignIn", () => ({
  isGoogleSignInEnabled: () => true,
  signInWithGoogle: mocks.signInWithGoogle,
}));

configureDiscordia({
  apiUrl: "http://localhost:3000",
  messagingUrl: "http://localhost:4030",
  storage: createMemoryStorage(),
});

const session: AuthSession = {
  user: { id: "u1", name: "ana", email: "ana@gmail.com", role: "user", created_at: "2026-10-28T00:00:00Z" },
  access_token: "access",
  refresh_token: "refresh",
  expires_in: 900,
};

const signup: GoogleUsernameRequired = {
  status: "username_required",
  signup_token: "signup-token",
  email: "ana@gmail.com",
  suggested_name: "Ana",
  avatar_url: null,
};

/** Igual que Screens en App.tsx para las rutas sin sesión. */
function AuthRoutes() {
  const { route } = useNav();
  if (route.name === "home") {
    return (
      <>
        <p>Inicio</p>
        <RecoveryCodeNotice />
      </>
    );
  }
  if (route.name === "register") return <RegisterScreen />;
  if (route.name === "choose-username") return <ChooseUsernameScreen signup={route.signup} />;
  return <LoginScreen />;
}

const login = vi.fn();

function renderApp() {
  const auth = {
    user: null,
    accessToken: null,
    isAuthenticated: false,
    login,
    logout: vi.fn(),
    updateUser: vi.fn(),
    signIn: vi.fn(),
    completeMfaLogin: vi.fn(),
    dismissRecoveryCodeNotice: vi.fn(),
  } as AuthContextValue;
  return render(
    <AuthContext.Provider value={auth}>
      <NavigationProvider>
        <AuthRoutes />
      </NavigationProvider>
    </AuthContext.Provider>,
  );
}

const googleButton = () => screen.getByRole("button", { name: "Continuar con Google" });

let googleSpy: ReturnType<typeof vi.spyOn>;
let completeSpy: ReturnType<typeof vi.spyOn>;
let checkSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  googleSpy = vi.spyOn(authApi, "google");
  completeSpy = vi.spyOn(authApi, "googleComplete");
  checkSpy = vi.spyOn(authApi, "googleUsernameCheck").mockResolvedValue({ name: "Ana", available: true });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  login.mockReset();
  mocks.signInWithGoogle.mockReset();
});

describe("Login con Google (Android)", () => {
  it("CA2: con cuenta existente entra directo", async () => {
    mocks.signInWithGoogle.mockResolvedValue({ type: "success", idToken: "google-id-token" });
    googleSpy.mockResolvedValue({ status: "authenticated", session });

    renderApp();
    fireEvent.click(googleButton());

    expect(await screen.findByText("Inicio")).toBeInTheDocument();
    expect(googleSpy).toHaveBeenCalledWith({ id_token: "google-id-token" });
    expect(login).toHaveBeenCalledWith(session);
  });

  it("CA1: sin cuenta lleva a elegir el nombre de usuario", async () => {
    mocks.signInWithGoogle.mockResolvedValue({ type: "success", idToken: "google-id-token" });
    googleSpy.mockResolvedValue(signup);

    renderApp();
    fireEvent.click(googleButton());

    expect(await screen.findByLabelText("¿Cuál será tu nombre de usuario?")).toBeInTheDocument();
    expect(screen.getByLabelText("Nombre de usuario")).toHaveValue("Ana");
    expect(login).not.toHaveBeenCalled();
  });

  it("CA3: si Google no responde, avisa y deja el login con email", async () => {
    mocks.signInWithGoogle.mockResolvedValue({ type: "unavailable" });

    renderApp();
    fireEvent.click(googleButton());

    expect(await screen.findByRole("alert")).toHaveTextContent("Podés ingresar con tu email y contraseña");
    expect(screen.getByRole("button", { name: "Entrar" })).toBeInTheDocument();
    expect(googleSpy).not.toHaveBeenCalled();
  });

  it("CA3: si el backend no puede validar con Google, avisa igual", async () => {
    mocks.signInWithGoogle.mockResolvedValue({ type: "success", idToken: "google-id-token" });
    googleSpy.mockRejectedValue(new ApiError("Google no está respondiendo.", 503, null));

    renderApp();
    fireEvent.click(googleButton());

    expect(await screen.findByRole("alert")).toHaveTextContent("No pudimos conectar con Google");
  });

  it("si cancela el selector de cuentas no muestra error", async () => {
    mocks.signInWithGoogle.mockResolvedValue({ type: "cancelled" });

    renderApp();
    await act(async () => {
      fireEvent.click(googleButton());
    });

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("Login con Google y 2FA (Android)", () => {
  const googleChallenge = { status: "mfa_required", mfa_required: true, mfa_token: "mfa-token", expires_in: 300 } as const;
  let twoFactorSpy: ReturnType<typeof vi.spyOn>;

  function StartAt({ route }: { route?: Route }) {
    const { go } = useNav();
    useEffect(() => {
      if (route) go(route);
      // Solo al montar: es la pantalla inicial.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
  }

  /** Con el AuthProvider real: signIn, completeMfaLogin y el aviso de CA4. */
  function renderWithProvider(route?: Route) {
    return render(
      <NavigationProvider>
        <AuthProvider>
          <StartAt route={route} />
          <AuthRoutes />
        </AuthProvider>
      </NavigationProvider>,
    );
  }

  /**
   * El paso del código terminó de abrirse. Si LoginScreen se monta con el mfaToken en la
   * ruta (desde el registro o desde elegir nombre), el paso se ve en el primer render y un
   * efecto lo reinicia después (borra el código, avisa a TalkBack y saca el token de la
   * ruta con go). Bajo carga, ese efecto podía correr después de que el test escribiera
   * el código o tocara Verificar/Volver, y el go({ name: "login" }) pisaba el de "home".
   * El aviso a TalkBack es lo último que hace al abrir el paso: esperarlo.
   */
  async function codeStepOpened() {
    expect(await screen.findByText("Verificación en dos pasos")).toBeInTheDocument();
    await waitFor(() =>
      expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith("Verificación en dos pasos"),
    );
  }

  async function reachCodeStep(route?: Route) {
    mocks.signInWithGoogle.mockResolvedValue({ type: "success", idToken: "google-id-token" });
    googleSpy.mockResolvedValue(googleChallenge);
    renderWithProvider(route);
    fireEvent.click(googleButton());
    await codeStepOpened();
  }

  function submitTotp(code = "123456") {
    fireEvent.change(screen.getByLabelText("Código de verificación"), { target: { value: code } });
    fireEvent.click(screen.getByRole("button", { name: "Verificar" }));
  }

  beforeEach(() => {
    configureDiscordia({
      apiUrl: "http://localhost:3000",
      messagingUrl: "http://localhost:4030",
      storage: createMemoryStorage(),
    });
    twoFactorSpy = vi.spyOn(authApi, "loginTwoFactor");
    vi.spyOn(AccessibilityInfo, "announceForAccessibility");
  });

  it.each([
    ["el login", undefined],
    ["el registro", { name: "register" } as Route],
  ])("desde %s lleva al paso del código y entra con el TOTP", async (_, route) => {
    twoFactorSpy.mockResolvedValue({ ...session, recovery_code_used: false, recovery_codes_remaining: null });
    await reachCodeStep(route);

    submitTotp();

    expect(await screen.findByText("Inicio")).toBeInTheDocument();
    expect(twoFactorSpy).toHaveBeenCalledWith({ mfa_token: "mfa-token", code: "123456" });
    expect(getStoredSession()).toEqual(session);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["el login", undefined],
    ["el registro", { name: "register" } as Route],
  ])("CA4: desde %s entra con un código de recuperación y deja el aviso", async (_, route) => {
    twoFactorSpy.mockResolvedValue({ ...session, recovery_code_used: true, recovery_codes_remaining: 7 });
    await reachCodeStep(route);

    fireEvent.click(screen.getByRole("button", { name: "Usar un código de recuperación" }));
    fireEvent.change(screen.getByLabelText("Código de recuperación"), {
      target: { value: "AAAA-BBBB-CCCC-DDDD" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verificar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Usaste un código de recuperación. Te quedan 7.");
    expect(twoFactorSpy).toHaveBeenCalledWith({ mfa_token: "mfa-token", code: "AAAA-BBBB-CCCC-DDDD" });
  });

  it("un código incorrecto muestra el error del login y sigue en el paso", async () => {
    twoFactorSpy.mockRejectedValue(new ApiError("codigo", 400, null));
    await reachCodeStep();

    submitTotp("000000");

    expect(await screen.findByRole("alert")).toHaveTextContent("Código incorrecto o vencido");
    expect(getStoredSession()).toBeNull();
  });

  it("un mfa_token vencido vuelve al login con el mensaje nuevo", async () => {
    twoFactorSpy.mockRejectedValue(new ApiError("token", 401, null));
    await reachCodeStep();

    submitTotp();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "La verificación ya no es válida. Iniciá sesión de nuevo.",
    );
    expect(googleButton()).toBeInTheDocument();
  });

  it("volver al inicio de sesión no reabre el paso del código", async () => {
    await reachCodeStep({ name: "register" });

    fireEvent.click(screen.getByRole("button", { name: "Volver al inicio de sesión" }));

    expect(await screen.findByRole("button", { name: "Entrar" })).toBeInTheDocument();
    expect(screen.queryByText("Verificación en dos pasos")).not.toBeInTheDocument();
  });

  it("un status desconocido muestra el error y no la pantalla de nombre", async () => {
    mocks.signInWithGoogle.mockResolvedValue({ type: "success", idToken: "google-id-token" });
    googleSpy.mockResolvedValue({ status: "otro_estado" });

    renderWithProvider();
    fireEvent.click(googleButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No pudimos iniciar sesión con Google. Intentá de nuevo en unos minutos.",
    );
    expect(screen.queryByLabelText("Nombre de usuario")).not.toBeInTheDocument();
  });

  it("si la cuenta existente tiene 2FA, elegir nombre va al paso del código sin login", async () => {
    mocks.signInWithGoogle.mockResolvedValue({ type: "success", idToken: "google-id-token" });
    googleSpy.mockResolvedValue(signup);
    completeSpy.mockResolvedValue({ mfa_required: true, mfa_token: "mfa-token", expires_in: 300 });
    twoFactorSpy.mockResolvedValue({ ...session, recovery_code_used: false, recovery_codes_remaining: null });

    renderWithProvider();
    fireEvent.click(googleButton());
    await screen.findByText("¡Está libre!");
    fireEvent.click(screen.getByRole("button", { name: "Entrar a Discordia" }));

    await codeStepOpened();
    expect(screen.queryByText("¡Listo!")).not.toBeInTheDocument();
    expect(getStoredSession()).toBeNull();

    submitTotp();

    expect(await screen.findByText("Inicio")).toBeInTheDocument();
    expect(twoFactorSpy).toHaveBeenCalledWith({ mfa_token: "mfa-token", code: "123456" });
  });

  it("con el fake de auth, el desafío de elegir nombre no llama a login()", async () => {
    mocks.signInWithGoogle.mockResolvedValue({ type: "success", idToken: "google-id-token" });
    googleSpy.mockResolvedValue(signup);
    completeSpy.mockResolvedValue({ mfa_required: true, mfa_token: "mfa-token", expires_in: 300 });

    renderApp();
    fireEvent.click(googleButton());
    await screen.findByText("¡Está libre!");
    fireEvent.click(screen.getByRole("button", { name: "Entrar a Discordia" }));

    await screen.findByText("Verificación en dos pasos");
    expect(login).not.toHaveBeenCalled();
  });
});

describe("Elegir nombre de usuario (Android)", () => {
  async function openChooseUsername() {
    mocks.signInWithGoogle.mockResolvedValue({ type: "success", idToken: "google-id-token" });
    googleSpy.mockResolvedValue(signup);
    renderApp();
    fireEvent.click(googleButton());
    return screen.findByLabelText("Nombre de usuario");
  }

  it("crea la cuenta con el nombre elegido y entra", async () => {
    completeSpy.mockResolvedValue(session);
    const input = await openChooseUsername();

    fireEvent.change(input, { target: { value: " ana_dev " } });
    expect(await screen.findByText("¡Está libre!")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Entrar a Discordia" }));

    expect(await screen.findByText("Inicio")).toBeInTheDocument();
    expect(completeSpy).toHaveBeenCalledWith({ signup_token: "signup-token", name: "ana_dev" });
    expect(login).toHaveBeenCalledWith(session);
  });

  it("avisa en vivo si el nombre está en uso y no deja enviarlo", async () => {
    checkSpy.mockResolvedValue({ name: "ocupado", available: false });
    const input = await openChooseUsername();

    fireEvent.change(input, { target: { value: "ocupado" } });

    expect(await screen.findByText("Ese nombre ya está en uso.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Entrar a Discordia" })).toHaveAttribute("aria-disabled", "true");
  });

  it("si el signup token venció ofrece volver al login", async () => {
    completeSpy.mockRejectedValue(new ApiError("El token expiro", 401, null));
    await openChooseUsername();
    await screen.findByText("¡Está libre!");

    fireEvent.click(screen.getByRole("button", { name: "Entrar a Discordia" }));

    expect(await screen.findByText("Pasó demasiado tiempo y la sesión con Google venció.")).toBeInTheDocument();
    // El Text del host de tests no maneja onPress: alcanza con que el link esté.
    expect(screen.getByText("Volver a iniciar sesión")).toBeInTheDocument();
    expect(login).not.toHaveBeenCalled();
  });
});

it('login and registration use independent hidden password controls', async () => {
  renderApp();
  const password = screen.getByLabelText('Contraseña');
  expect(password).toHaveAttribute('data-secure', 'true');
  fireEvent.change(password, {target: {value: 'Abcdefg1!'}});
  fireEvent.click(screen.getByRole('button', {name: 'Mostrar contraseña'}));
  expect(password).not.toHaveAttribute('data-secure');
  expect(password).toHaveValue('Abcdefg1!');
  fireEvent.click(screen.getByText('Registrate'));
  const registered = screen.getByLabelText('Contraseña');
  expect(registered).toHaveAttribute('data-secure', 'true');
  expect(registered).toHaveAttribute('autocomplete', 'new-password');
  fireEvent.click(screen.getByRole('button', {name: 'Mostrar contraseña'}));
  expect(registered).not.toHaveAttribute('data-secure');
});
