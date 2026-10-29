import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  AuthContext,
  authApi,
  configureDiscordia,
  createMemoryStorage,
} from "@discordia/core";
import type { AuthContextValue, AuthSession, GoogleUsernameRequired } from "@discordia/core";

import { NavigationProvider, useNav } from "../src/navigation";
import { ChooseUsernameScreen } from "../src/screens/ChooseUsernameScreen";
import { LoginScreen } from "../src/screens/LoginScreen";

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
  if (route.name === "home") return <p>Inicio</p>;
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
