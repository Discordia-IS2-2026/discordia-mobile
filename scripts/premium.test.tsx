import "@testing-library/jest-dom/vitest";
import { useEffect } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  AuthContext,
  apiClient,
  billingApi,
  configureDiscordia,
  createMemoryStorage,
  isPremiumCheckoutUrl,
  storeSession,
} from "@discordia/core";
import type {
  AuthContextValue,
  PremiumBenefits,
  PremiumCancellationResult,
  PremiumPlan,
  PremiumSubscription,
} from "@discordia/core";
import {
  Alert,
  Linking,
  pressHardwareBack,
  setAppState,
} from "./nativeTestHost";
import { NavigationProvider, useNav } from "../src/navigation";
import type { Route } from "../src/navigation";
import { PremiumProvider, usePremium } from "../src/premium/PremiumProvider";
import { PremiumBadge } from "../src/premium/PremiumBadge";
import { PremiumScreen } from "../src/screens/PremiumScreen";

vi.mock("react-native", () => import("./nativeTestHost"));
vi.mock("expo-linear-gradient", async () => ({
  LinearGradient: (await import("./nativeTestHost")).View,
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const actor = "11111111-1111-4111-8111-111111111111";
const plan: PremiumPlan = {
  id: "plan-1",
  code: "premium-monthly",
  name: "Mensual",
  amountMinor: "999999",
  currency: "ARS",
  frequency: 1,
  interval: "MONTHS",
};
const checkoutUrl =
  "https://www.mercadopago.com.ar/subscriptions/checkout?preapproval_id=test-contract";
const until = () => new Date(Date.now() + 86_400_000).toISOString();
const pending = (): PremiumSubscription => ({
  id: "subscription-1",
  planId: plan.id,
  status: "PENDING",
  providerStatus: "pending",
  checkoutUrl,
  amountMinor: plan.amountMinor,
  currency: "ARS",
  frequency: 1,
  interval: "MONTHS",
  lastErrorCode: null,
  createdAt: new Date().toISOString(),
  renewalStatus: "ENABLED",
});
const auth = (id: string | null): AuthContextValue => ({
  user: id
    ? {
        id,
        name: "Ana",
        email: "ana@example.test",
        role: "user",
        created_at: "",
      }
    : null,
  accessToken: "token",
  isAuthenticated: Boolean(id),
  login: vi.fn(),
  logout: vi.fn(),
  updateUser: vi.fn(),
});
function session(id: string) {
  storeSession({
    user: auth(id).user!,
    access_token: "test-token",
    refresh_token: "test-refresh",
    expires_in: 3600,
  });
}
function Probe() {
  const state = usePremium();
  return (
    <>
      <p data-testid="status">{state?.status}</p>
      <PremiumBadge />
    </>
  );
}
function Tree({
  id = actor,
  screen: showScreen = true,
}: {
  id?: string | null;
  screen?: boolean;
}) {
  return (
    <AuthContext.Provider value={auth(id)}>
      <NavigationProvider>
        <PremiumProvider>
          {showScreen && <PremiumScreen />}
          <Probe />
        </PremiumProvider>
      </NavigationProvider>
    </AuthContext.Provider>
  );
}
const ready = () =>
  waitFor(() =>
    expect(screen.getByTestId("status")).toHaveTextContent("ready"),
  );

beforeEach(() => {
  vi.stubEnv("EXPO_PUBLIC_PREMIUM_TEST_PAYER_EMAIL", "");
  configureDiscordia({
    apiUrl: "https://gateway.invalid",
    messagingUrl: "https://gateway.invalid",
    storage: createMemoryStorage(),
  });
  session(actor);
  vi.spyOn(billingApi, "listPlans").mockResolvedValue([plan]);
  vi.spyOn(billingApi, "getBenefits").mockResolvedValue({
    active: false,
    validUntil: null,
  });
  vi.spyOn(billingApi, "getSubscription").mockResolvedValue(null);
  vi.spyOn(billingApi, "startCheckout").mockResolvedValue(pending());
  vi.spyOn(billingApi, "cancelRenewal");
  vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  vi.spyOn(Alert, "alert");
});
afterEach(() => {
  vi.unstubAllEnvs();
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Native Premium", () => {
  it('marks the subscribed plan even when it is not the first catalog entry', async () => {
    const annual = { ...plan, id: 'annual', frequency: 12 };
    vi.mocked(billingApi.listPlans).mockResolvedValue([plan, annual]);
    vi.mocked(billingApi.getSubscription).mockResolvedValue({ ...pending(), planId: annual.id, frequency: 12, status: 'ACTIVE' });
    vi.mocked(billingApi.getBenefits).mockResolvedValue({ active: true, validUntil: until() });
    render(<Tree />);
    await ready();
    expect(screen.getByRole('radio', { name: /Anual/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: /Mensual/ })).toHaveAttribute('aria-checked', 'false');
    expect(billingApi.startCheckout).not.toHaveBeenCalled();
  });

  it('shows the Web headline and all four supported benefits', async () => {
    render(<Tree />);
    await ready();
    expect(screen.getByText('Discordia Premium')).toHaveAttribute('role', 'header');
    for (const copy of [
      'Más expresión, más espacio y beneficios en toda la comunidad.',
      'Adjuntos de hasta 50 MB',
      'Subí archivos de hasta 50 MB (el límite estándar es 10 MB).',
      'Emojis animados',
      'Usá emojis GIF en tus mensajes y reacciones.',
      'Tus emojis en todos lados',
      'Usá los emojis personalizados de cualquier servidor del que seas miembro, en cualquier servidor.',
      'Insignia Premium',
      'Mostrá la insignia Premium en tu perfil.',
    ]) expect(screen.getByText(copy)).toBeVisible();
    expect(screen.getByRole('radio')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('button', { name: 'Pagar con Mercado Pago' })).toBeVisible();
  });

  it.each([
    ['ACTIVE', true, 'ENABLED', 'Premium vigente', false, false],
    ['PENDING', false, 'ENABLED', 'Suscripción pendiente', false, true],
    ['RECONCILIATION_REQUIRED', false, 'ENABLED', 'Suscripción pendiente', false, true],
    ['EXPIRED', false, 'ENABLED', 'Tu suscripción Premium venció', true, false],
    ['CANCELED', false, 'CANCELED', 'Suscripción cancelada', true, false],
    ['CANCELED', true, 'CANCELED', 'Premium vigente', false, false],
    ['PAUSED', false, 'PAUSED', 'Suscripción pausada', false, true],
    ['FAILED', false, 'ENABLED', 'No tenés una suscripción Premium activa', true, false],
  ] as const)('presents %s (paid=%s) without changing payment actions', async (status, active, renewalStatus, label, canPay, canResume) => {
    vi.mocked(billingApi.getSubscription).mockResolvedValue({ ...pending(), status, renewalStatus });
    vi.mocked(billingApi.getBenefits).mockResolvedValue({
      active,
      validUntil: active ? until() : status === 'EXPIRED' ? new Date(Date.now() - 1000).toISOString() : null,
    });
    render(<Tree />);
    await ready();
    expect(screen.getByText(label)).toBeVisible();
    expect(Boolean(screen.queryByRole('button', { name: 'Pagar con Mercado Pago' }))).toBe(canPay);
    expect(Boolean(screen.queryByRole('button', { name: 'Continuar en Mercado Pago' }))).toBe(canResume);
    if (!canPay) expect(screen.getByRole('radio')).toHaveAttribute('aria-disabled', 'true');
    expect(billingApi.startCheckout).not.toHaveBeenCalled();
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it.each([
    [1, "MONTHS", "999999", "ARS 9.999,99 / mes"],
    [3, "MONTHS", "999999", "ARS 9.999,99 / 3 meses"],
    [1, "DAYS", "999999", "ARS 9.999,99 / día"],
    [7, "DAYS", "999999", "ARS 9.999,99 / 7 días"],
    [1, "MONTHS", "9223372036854775807", "ARS 92.233.720.368.547.758,07 / mes"],
  ] as const)("shows the real plan duration and exact price (%s %s)", async (frequency, interval, amountMinor, expected) => {
    vi.mocked(billingApi.listPlans).mockResolvedValue([{ ...plan, frequency, interval, amountMinor }]);
    const { container } = render(<Tree />);
    await ready();
    const [price, period] = expected.split(' / ');
    expect(screen.getByText(price)).toBeVisible();
    expect(screen.getByText(`/ ${period}`)).toBeVisible();
    expect(screen.getByText("No tenés una suscripción Premium activa")).toBeVisible();
    expect(screen.getByRole("button", { name: "Volver" })).toHaveTextContent("Volver");
    expect(screen.getByRole("button", { name: "Actualizar estado" })).toHaveTextContent("Actualizar");
    expect(screen.getByText("El pago se realiza a través de Mercado Pago. Tu suscripción se activará cuando se confirme el pago")).toBeVisible();
    expect(container.textContent).not.toMatch(/Billing|mes\(es\)|día\(s\)|reconcili|idempoten/i);
  });

  it.each([
    [" test_user_2200669740152402947@testuser.com ", "test_user_2200669740152402947@testuser.com"],
    ["   ", "ana@example.test"],
  ])("uses the configured test payer email or the account email when empty (%s)", async (override, email) => {
    vi.stubEnv("EXPO_PUBLIC_PREMIUM_TEST_PAYER_EMAIL", override);
    render(<Tree />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Pagar con Mercado Pago" }));
    await waitFor(() => expect(billingApi.startCheckout).toHaveBeenCalledExactlyOnceWith(
      { planId: plan.id, payerEmail: email }, expect.any(String),
    ));
    expect(screen.queryByRole("img", { name: "Discordia Premium" })).not.toBeInTheDocument();
  });

  it("uses a new checkout key only after Billing confirms a failed previous subscription", async () => {
    render(<Tree />);
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Pagar con Mercado Pago" }),
    );
    await screen.findByRole("button", { name: "Continuar en Mercado Pago" });
    vi.mocked(billingApi.getSubscription).mockResolvedValue({
      ...pending(),
      status: "FAILED",
      checkoutUrl: null,
    });
    fireEvent.click(screen.getByRole("button", { name: "Actualizar estado" }));
    const retry = await screen.findByRole("button", {
      name: "Pagar con Mercado Pago",
    });
    fireEvent.click(retry);
    await waitFor(() =>
      expect(billingApi.startCheckout).toHaveBeenCalledTimes(2),
    );
    expect(vi.mocked(billingApi.startCheckout).mock.calls[0][1]).not.toBe(
      vi.mocked(billingApi.startCheckout).mock.calls[1][1],
    );
  });

  it("scopes cancellation keys to the subscription instead of reusing an earlier contract request", async () => {
    let id = "subscription-1";
    vi.mocked(billingApi.getSubscription).mockImplementation(async () => ({
      ...pending(),
      id,
      status: "ACTIVE",
    }));
    vi.mocked(billingApi.getBenefits).mockResolvedValue({
      active: true,
      validUntil: until(),
    });
    vi.mocked(billingApi.cancelRenewal).mockImplementation(async () => ({
      subscriptionId: id,
      renewalStatus: "CANCELED",
      premiumActive: true,
      validUntil: until(),
      cancellation: {
        id: `cancel-${id}`,
        status: "CONFIRMED",
        requestedAt: new Date().toISOString(),
        confirmedAt: new Date().toISOString(),
        lastErrorCode: null,
      },
    }));
    render(<Tree />);
    await ready();
    const confirm = async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Cancelar renovación" }),
      );
      await act(async () =>
        vi
          .mocked(Alert.alert)
          .mock.calls.at(-1)![2]!
          .find((button) => button.style === "destructive")!.onPress!(),
      );
    };
    await confirm();
    id = "subscription-2";
    fireEvent.click(screen.getByRole("button", { name: "Actualizar estado" }));
    await screen.findByRole("button", { name: "Cancelar renovación" });
    await confirm();
    expect(vi.mocked(billingApi.cancelRenewal).mock.calls[0][0]).not.toBe(
      vi.mocked(billingApi.cancelRenewal).mock.calls[1][0],
    );
  });
  it("keeps verified coverage during a secondary refresh and clears stale checkout notices after confirmation", async () => {
    render(<Tree />);
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Pagar con Mercado Pago" }),
    );
    await screen.findByText(/Tu pago está pendiente de confirmación/);
    vi.mocked(billingApi.getBenefits).mockResolvedValue({
      active: true,
      validUntil: until(),
    });
    vi.mocked(billingApi.getSubscription).mockResolvedValue({
      ...pending(),
      status: "ACTIVE",
    });
    fireEvent.click(screen.getByRole("button", { name: "Actualizar estado" }));
    await screen.findByRole("img", { name: "Discordia Premium" });
    expect(screen.queryByText(/Tu pago está pendiente de confirmación/)).toBeNull();
    let resolve!: (value: PremiumBenefits) => void;
    vi.mocked(billingApi.getBenefits).mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Actualizar estado" }));
    expect(
      screen.getByRole("img", { name: "Discordia Premium" }),
    ).toBeVisible();
    await act(async () => resolve({ active: true, validUntil: until() }));
    expect(
      screen.getByRole("img", { name: "Discordia Premium" }),
    ).toBeVisible();
  });

  it.each(["CREATING", "RECONCILIATION_REQUIRED"] as const)(
    "does not offer cancellation before Billing identifies the remote contract (%s)",
    async (status) => {
      vi.mocked(billingApi.getSubscription).mockResolvedValue({
        ...pending(),
        status,
        checkoutUrl: null,
      });
      render(<Tree />);
      await ready();
      expect(
        screen.queryByRole("button", { name: "Cancelar renovación" }),
      ).toBeNull();
      expect(billingApi.cancelRenewal).not.toHaveBeenCalled();
    },
  );

  it("recovers an existing hosted checkout after a conflict without another creation request", async () => {
    vi.mocked(billingApi.startCheckout).mockImplementationOnce(async () => {
      vi.mocked(billingApi.getSubscription).mockResolvedValue(pending());
      throw new ApiError("exists", 409, {
        code: "PREMIUM_SUBSCRIPTION_EXISTS",
      });
    });
    render(<Tree />);
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Pagar con Mercado Pago" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Continuar en Mercado Pago" }),
    );
    await waitFor(() =>
      expect(Linking.openURL).toHaveBeenCalledExactlyOnceWith(checkoutUrl),
    );
    expect(billingApi.startCheckout).toHaveBeenCalledOnce();
  });

  it("shows a failed subscription as failed, not as a payment still being confirmed", async () => {
    vi.mocked(billingApi.getSubscription).mockResolvedValue({
      ...pending(),
      status: "FAILED",
      checkoutUrl: null,
    });
    render(<Tree />);
    await ready();
    expect(screen.getByText(/La contratación no se completó/)).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Pagar con Mercado Pago" }),
    ).toBeVisible();
  });

  it("retries a persisted FAILED cancellation with a new key, but only after reading Billing", async () => {
    const subscription = { ...pending(), status: "ACTIVE" as const };
    vi.mocked(billingApi.getSubscription).mockResolvedValue(subscription);
    vi.mocked(billingApi.getBenefits).mockResolvedValue({
      active: true,
      validUntil: until(),
    });
    vi.mocked(billingApi.cancelRenewal)
      .mockImplementationOnce(async () => {
        vi.mocked(billingApi.getSubscription).mockResolvedValue({
          ...subscription,
          cancellation: {
            id: "op",
            status: "FAILED",
            requestedAt: new Date().toISOString(),
            confirmedAt: null,
            lastErrorCode: "MP_REQUEST_REJECTED",
          },
        });
        throw new ApiError("failed", 502, { code: "MP_REQUEST_REJECTED" });
      })
      .mockResolvedValueOnce({
        subscriptionId: subscription.id,
        renewalStatus: "CANCELED",
        premiumActive: true,
        validUntil: until(),
        cancellation: {
          id: "op",
          status: "CONFIRMED",
          requestedAt: new Date().toISOString(),
          confirmedAt: new Date().toISOString(),
          lastErrorCode: null,
        },
      });
    render(<Tree />);
    await ready();
    const confirm = async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Cancelar renovación" }),
      );
      await act(async () =>
        vi
          .mocked(Alert.alert)
          .mock.calls.at(-1)![2]!
          .find((button) => button.style === "destructive")!.onPress!(),
      );
    };
    await confirm();
    expect(
      await screen.findByText(/No se pudo cancelar la renovación/),
    ).toBeVisible();
    await confirm();
    expect(vi.mocked(billingApi.cancelRenewal).mock.calls[0][0]).not.toBe(
      vi.mocked(billingApi.cancelRenewal).mock.calls[1][0],
    );
    expect(
      screen.getByRole("img", { name: "Discordia Premium" }),
    ).toBeVisible();
  });

  it("allows an explicit REVIEW_REQUIRED retry with a new key and never repeats a pending verification", async () => {
    vi.mocked(billingApi.getSubscription).mockResolvedValue({
      ...pending(),
      status: "ACTIVE",
    });
    const result: PremiumCancellationResult = {
      subscriptionId: "subscription-1",
      renewalStatus: "UNKNOWN",
      premiumActive: false,
      validUntil: null,
      cancellation: {
        id: "op",
        status: "REVIEW_REQUIRED",
        requestedAt: new Date().toISOString(),
        confirmedAt: null,
        lastErrorCode: "MP_UNAVAILABLE",
      },
    };
    vi.mocked(billingApi.cancelRenewal)
      .mockResolvedValueOnce(result)
      .mockResolvedValueOnce({
        ...result,
        cancellation: {
          ...result.cancellation,
          status: "PENDING_VERIFICATION",
        },
      });
    render(<Tree />);
    await ready();
    for (const name of ["Cancelar renovación", "Reintentar cancelación"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      await act(async () =>
        vi
          .mocked(Alert.alert)
          .mock.calls.at(-1)![2]!
          .find((button) => button.style === "destructive")!.onPress!(),
      );
    }
    expect(vi.mocked(billingApi.cancelRenewal).mock.calls[0][0]).not.toBe(
      vi.mocked(billingApi.cancelRenewal).mock.calls[1][0],
    );
    expect(
      screen.queryByRole("button", { name: "Cancelar renovación" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Reintentar cancelación" }),
    ).toBeNull();
  });

  it("polls only a bounded number of reads after checkout return, grants only verified coverage and cleans timers", async () => {
    vi.useFakeTimers();
    const view = render(<Tree />);
    await act(async () => {});
    await act(async () =>
      fireEvent.click(
        screen.getByRole("button", { name: "Pagar con Mercado Pago" }),
      ),
    );
    await act(async () => {
      setAppState("background");
      setAppState("active");
    });
    expect(screen.queryByRole("img", { name: "Discordia Premium" })).toBeNull();
    vi.mocked(billingApi.getBenefits).mockResolvedValue({
      active: true,
      validUntil: until(),
    });
    await act(async () => vi.advanceTimersByTimeAsync(1500));
    expect(
      screen.getByRole("img", { name: "Discordia Premium" }),
    ).toBeVisible();
    const reads = vi.mocked(billingApi.getBenefits).mock.calls.length;
    view.unmount();
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(billingApi.getBenefits).toHaveBeenCalledTimes(reads);
    expect(billingApi.startCheckout).toHaveBeenCalledOnce();
  });

  it("stops polling after five reads if the payment remains unknown, without making another payment request", async () => {
    vi.useFakeTimers();
    render(<Tree />);
    await act(async () => {});
    await act(async () =>
      fireEvent.click(
        screen.getByRole("button", { name: "Pagar con Mercado Pago" }),
      ),
    );
    const before = vi.mocked(billingApi.getBenefits).mock.calls.length;
    await act(async () => {
      setAppState("background");
      setAppState("active");
    });
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(billingApi.getBenefits).toHaveBeenCalledTimes(before + 5);
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(billingApi.getBenefits).toHaveBeenCalledTimes(before + 5);
    expect(screen.queryByRole("img", { name: "Discordia Premium" })).toBeNull();
    expect(billingApi.startCheckout).toHaveBeenCalledOnce();
  });
  it("shows plans, selects one and opens only the hosted checkout with actor email and an idempotency key", async () => {
    const annual = { ...plan, id: "plan-2", name: "Anual", frequency: 12 };
    vi.mocked(billingApi.listPlans).mockResolvedValue([plan, annual]);
    render(<Tree />);
    await ready();
    fireEvent.click(screen.getByRole("radio", { name: /Anual/ }));
    const button = screen.getByRole("button", {
      name: "Pagar con Mercado Pago",
    });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() =>
      expect(Linking.openURL).toHaveBeenCalledExactlyOnceWith(checkoutUrl),
    );
    expect(billingApi.startCheckout).toHaveBeenCalledExactlyOnceWith(
      { planId: annual.id, payerEmail: "ana@example.test" },
      expect.any(String),
    );
    expect(
      screen.queryByRole("img", { name: "Discordia Premium" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Tu pago está pendiente de confirmación/)).toBeVisible();
  });

  it("returning from the browser refetches Billing without granting Premium or auto-submitting another payment", async () => {
    render(<Tree />);
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Pagar con Mercado Pago" }),
    );
    await waitFor(() => expect(Linking.openURL).toHaveBeenCalledOnce());
    vi.mocked(billingApi.getSubscription).mockResolvedValue(pending());
    const before = vi.mocked(billingApi.getBenefits).mock.calls.length;
    act(() => {
      setAppState("background");
      setAppState("active");
    });
    await ready();
    expect(billingApi.getBenefits).toHaveBeenCalledTimes(before + 1);
    expect(
      screen.queryByRole("img", { name: "Discordia Premium" }),
    ).not.toBeInTheDocument();
    expect(billingApi.startCheckout).toHaveBeenCalledOnce();
    expect(screen.getByText(/Tu suscripción está pendiente de pago o de confirmación/)).toBeVisible();
    vi.mocked(billingApi.getBenefits).mockResolvedValue({
      active: true,
      validUntil: until(),
    });
    act(() => {
      setAppState("background");
      setAppState("active");
    });
    expect(
      await screen.findByRole("img", { name: "Discordia Premium" }),
    ).toBeVisible();
    expect(billingApi.startCheckout).toHaveBeenCalledOnce();
  });

  it.each(["CONFIRMED", "PENDING_VERIFICATION"] as const)(
    "keeps paid coverage after cancellation (%s) and requires confirmation",
    async (resultStatus) => {
      const validUntil = until();
      vi.mocked(billingApi.getBenefits).mockResolvedValue({
        active: true,
        validUntil,
      });
      vi.mocked(billingApi.getSubscription).mockResolvedValue({
        ...pending(),
        status: "ACTIVE",
      });
      const result: PremiumCancellationResult = {
        subscriptionId: "subscription-1",
        renewalStatus: resultStatus === "CONFIRMED" ? "CANCELED" : "ENABLED",
        cancellation: {
          id: "cancel-1",
          status: resultStatus,
          requestedAt: new Date().toISOString(),
          confirmedAt: null,
          lastErrorCode: null,
        },
        premiumActive: true,
        validUntil,
      };
      vi.mocked(billingApi.cancelRenewal).mockResolvedValue(result);
      render(<Tree />);
      await ready();
      fireEvent.click(
        screen.getByRole("button", { name: "Cancelar renovación" }),
      );
      expect(billingApi.cancelRenewal).not.toHaveBeenCalled();
      const buttons = vi.mocked(Alert.alert).mock.calls.at(-1)![2]!;
      await act(async () => {
        buttons.find((button) => button.style === "destructive")!.onPress!();
        buttons.find((button) => button.style === "destructive")!.onPress!();
      });
      expect(billingApi.cancelRenewal).toHaveBeenCalledOnce();
      expect(
        screen.getByRole("img", { name: "Discordia Premium" }),
      ).toBeVisible();
      expect(screen.getByText(/Cobertura pagada hasta/)).toHaveTextContent(
        new Date(validUntil).toLocaleString("es-AR"),
      );
      expect(
        screen.queryByRole("button", { name: "Cancelar renovación" }),
      ).not.toBeInTheDocument();
      if (resultStatus === "PENDING_VERIFICATION")
        expect(
          screen.getByText("Tu cancelación está pendiente de confirmación."),
        ).toBeVisible();
    },
  );

  it("canceling the confirmation does not send a cancellation request", async () => {
    vi.mocked(billingApi.getSubscription).mockResolvedValue(pending());
    render(<Tree />);
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Cancelar renovación" }),
    );
    expect(
      vi
        .mocked(Alert.alert)
        .mock.calls.at(-1)![2]!
        .some((button) => button.style === "cancel"),
    ).toBe(true);
    expect(billingApi.cancelRenewal).not.toHaveBeenCalled();
  });

  it("shows a badge for paid coverage even with cancelled renewal, but not for expired coverage", async () => {
    vi.mocked(billingApi.getBenefits).mockResolvedValue({
      active: true,
      validUntil: until(),
    });
    vi.mocked(billingApi.getSubscription).mockResolvedValue({
      ...pending(),
      status: "CANCELED",
      renewalStatus: "CANCELED",
    });
    render(<Tree />);
    await ready();
    expect(
      screen.getByRole("img", { name: "Discordia Premium" }),
    ).toBeVisible();
    vi.mocked(billingApi.getBenefits).mockResolvedValue({
      active: false,
      validUntil: new Date(Date.now() - 1000).toISOString(),
    });
    fireEvent.click(screen.getByRole("button", { name: "Actualizar estado" }));
    await ready();
    expect(
      screen.queryByRole("img", { name: "Discordia Premium" }),
    ).not.toBeInTheDocument();
  });

  it("expires the badge by time without a provider status change or another request", async () => {
    vi.useFakeTimers();
    vi.mocked(billingApi.getBenefits).mockResolvedValue({
      active: true,
      validUntil: new Date(Date.now() + 1000).toISOString(),
    });
    render(<Tree screen={false} />);
    await act(async () => {});
    expect(
      screen.getByRole("img", { name: "Discordia Premium" }),
    ).toBeVisible();
    await act(async () => vi.advanceTimersByTime(1001));
    expect(
      screen.queryByRole("img", { name: "Discordia Premium" }),
    ).not.toBeInTheDocument();
  });

  it("distinguishes unknown status from inactive, allows retry and does not grant coverage after a network failure", async () => {
    vi.mocked(billingApi.getBenefits).mockRejectedValueOnce(
      new Error("offline"),
    );
    render(<Tree />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "estado de Premium no está confirmado",
    );
    expect(
      screen.queryByText("No tenés una suscripción Premium activa"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Pagar con Mercado Pago" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Actualizar estado" }));
    await ready();
    expect(screen.getByText("No tenés una suscripción Premium activa")).toBeVisible();
  });

  it("reuses the checkout request key after a network error and resumes an existing checkout if the browser fails", async () => {
    vi.mocked(billingApi.startCheckout)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(pending());
    vi.mocked(Linking.openURL)
      .mockRejectedValueOnce(new Error("no browser"))
      .mockResolvedValueOnce(undefined);
    render(<Tree />);
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Pagar con Mercado Pago" }),
    );
    await screen.findByRole("alert");
    fireEvent.click(
      screen.getByRole("button", { name: "Pagar con Mercado Pago" }),
    );
    await waitFor(() => expect(Linking.openURL).toHaveBeenCalledOnce());
    expect(vi.mocked(billingApi.startCheckout).mock.calls[0][1]).toBe(
      vi.mocked(billingApi.startCheckout).mock.calls[1][1],
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Continuar en Mercado Pago" }),
    );
    await waitFor(() => expect(Linking.openURL).toHaveBeenCalledTimes(2));
    expect(billingApi.startCheckout).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByRole("img", { name: "Discordia Premium" }),
    ).not.toBeInTheDocument();
  });

  it("preserves coverage and retries with the same cancellation key after an uncertain result", async () => {
    vi.mocked(billingApi.getBenefits).mockResolvedValue({
      active: true,
      validUntil: until(),
    });
    vi.mocked(billingApi.getSubscription).mockResolvedValue({
      ...pending(),
      status: "ACTIVE",
    });
    vi.mocked(billingApi.cancelRenewal).mockRejectedValue(new Error("offline"));
    render(<Tree />);
    await ready();
    for (let i = 0; i < 2; i++) {
      fireEvent.click(
        screen.getByRole("button", { name: "Cancelar renovación" }),
      );
      const buttons = vi.mocked(Alert.alert).mock.calls.at(-1)![2]!;
      await act(async () =>
        buttons.find((button) => button.style === "destructive")!.onPress!(),
      );
    }
    expect(
      screen.getByRole("img", { name: "Discordia Premium" }),
    ).toBeVisible();
    expect(vi.mocked(billingApi.cancelRenewal).mock.calls[0][0]).toBe(
      vi.mocked(billingApi.cancelRenewal).mock.calls[1][0],
    );
    expect(screen.getByRole("alert")).toBeVisible();
  });

  it("isolates users and discards an old actor response after logout or account switch", async () => {
    let resolve!: (value: PremiumBenefits) => void;
    vi.mocked(billingApi.getBenefits).mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const view = render(<Tree screen={false} />);
    session("another-actor");
    view.rerender(<Tree id="another-actor" screen={false} />);
    await ready();
    await act(async () => resolve({ active: true, validUntil: until() }));
    expect(
      screen.queryByRole("img", { name: "Discordia Premium" }),
    ).not.toBeInTheDocument();
    view.rerender(<Tree id={null} screen={false} />);
    expect(
      screen.queryByRole("img", { name: "Discordia Premium" }),
    ).not.toBeInTheDocument();
  });

  it("accepts an empty catalog without enabling checkout", async () => {
    vi.mocked(billingApi.listPlans).mockResolvedValue([]);
    render(<Tree />);
    await ready();
    expect(screen.getByText("No hay planes disponibles.")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Pagar con Mercado Pago" }),
    ).not.toBeInTheDocument();
  });
});

describe("Premium navigation after merging the rail entry", () => {
  function Destination({ back }: { back?: Route }) {
    const { route, go, exitRevokedServer } = useNav();
    useEffect(() => go({ name: "premium", back }), [go, back]);
    return route.name === "premium" ? (
      <>
        <PremiumScreen back={route.back} />
        <button onClick={() => exitRevokedServer("revoked-server")}>
          Revoke return destination
        </button>
      </>
    ) : (
      <p data-testid="destination">{route.name}</p>
    );
  }
  function renderNavigation(back?: Route) {
    return render(
      <AuthContext.Provider value={auth(actor)}>
        <NavigationProvider>
          <PremiumProvider>
            <Destination back={back} />
            <Probe />
          </PremiumProvider>
        </NavigationProvider>
      </AuthContext.Provider>,
    );
  }

  it.each(["button", "hardware"])(
    "returns to the rail origin using %s",
    async (control) => {
      renderNavigation({ name: "home" });
      await ready();
      if (control === "button")
        fireEvent.click(screen.getByRole("button", { name: "Volver" }));
      else
        act(() => {
          pressHardwareBack();
        });
      expect(screen.getByTestId("destination")).toHaveTextContent("home");
    },
  );

  it("keeps profile as the default return destination", async () => {
    renderNavigation();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Volver" }));
    expect(screen.getByTestId("destination")).toHaveTextContent("profile");
  });

  it("blocks hardware back during a checkout request and keeps the real Billing flow", async () => {
    let complete!: (value: PremiumSubscription) => void;
    vi.mocked(billingApi.startCheckout).mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve;
      }),
    );
    renderNavigation({ name: "home" });
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Pagar con Mercado Pago" }),
    );
    act(() => {
      pressHardwareBack();
    });
    expect(Alert.alert).toHaveBeenCalledWith(
      "Operación en curso",
      expect.any(String),
    );
    expect(screen.queryByTestId("destination")).not.toBeInTheDocument();
    expect(billingApi.startCheckout).toHaveBeenCalledOnce();
    await act(async () => complete(pending()));
    expect(Linking.openURL).toHaveBeenCalledWith(checkoutUrl);
    act(() => {
      pressHardwareBack();
    });
    expect(screen.getByTestId("destination")).toHaveTextContent("home");
  });

  it("does not return from Premium to a server revoked while the screen is open", async () => {
    renderNavigation({
      name: "server",
      server: {
        id: "revoked-server",
        name: "Servidor",
        ownerId: actor,
        iconUrl: null,
      },
    });
    await ready();
    fireEvent.click(screen.getByText("Revoke return destination"));
    expect(screen.queryByTestId("destination")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Volver" }));
    expect(screen.getByTestId("destination")).toHaveTextContent("home");
  });
});

describe("Billing shared HTTP contract", () => {
  it("uses Gateway, JWT, full DTOs, Idempotency-Key and an empty cancellation body including 202", async () => {
    vi.restoreAllMocks();
    const subscription = pending();
    const get = vi
      .spyOn(apiClient, "get")
      .mockResolvedValueOnce({ data: [plan] })
      .mockResolvedValueOnce({ data: { active: false, validUntil: null } })
      .mockResolvedValueOnce({ data: subscription });
    expect(await billingApi.listPlans()).toEqual([plan]);
    expect(await billingApi.getBenefits()).toEqual({
      active: false,
      validUntil: null,
    });
    expect(await billingApi.getSubscription()).toEqual(subscription);
    expect(get.mock.calls.map((call) => call[0])).toEqual([
      "/billing/plans",
      "/billing/me/premium/benefits",
      "/billing/me/premium/subscription",
    ]);
    expect(get.mock.calls[0][1]).toMatchObject({
      headers: { Authorization: "Bearer test-token" },
      cache: "no-store",
    });
    const post = vi
      .spyOn(apiClient, "post")
      .mockResolvedValueOnce({ data: pending() });
    await billingApi.startCheckout(
      { planId: plan.id, payerEmail: "ana@example.test" },
      "checkout-key",
    );
    expect(
      new Headers(post.mock.calls[0][2]?.headers).get("Idempotency-Key"),
    ).toBe("checkout-key");
    const cancellation: PremiumCancellationResult = {
      subscriptionId: "subscription-1",
      renewalStatus: "UNKNOWN",
      cancellation: {
        id: "cancel-1",
        status: "PENDING_VERIFICATION",
        requestedAt: new Date().toISOString(),
        confirmedAt: null,
        lastErrorCode: null,
      },
      premiumActive: false,
      validUntil: null,
    };
    post.mockResolvedValueOnce({ data: cancellation });
    expect(await billingApi.cancelRenewal("cancel-key")).toEqual(cancellation);
    expect(post.mock.calls[1][0]).toBe(
      "/billing/me/premium/subscription/cancel",
    );
    expect(post.mock.calls[1][1]).toEqual({});
    expect(
      new Headers(post.mock.calls[1][2]?.headers).get("Idempotency-Key"),
    ).toBe("cancel-key");
  });

  it("rejects malformed benefits and unsafe checkout URLs without assuming inactive or opening them", async () => {
    vi.restoreAllMocks();
    vi.spyOn(apiClient, "get").mockResolvedValue({
      data: { active: "true", validUntil: null },
    });
    await expect(billingApi.getBenefits()).rejects.toThrow(
      "Respuesta de Billing inválida",
    );
    expect(isPremiumCheckoutUrl(checkoutUrl)).toBe(true);
    for (const url of [
      "http://mercadopago.com.ar/subscriptions/checkout?preapproval_id=x",
      "https://evil.test/subscriptions/checkout?preapproval_id=x",
      "javascript:alert(1)",
      "https://mercadopago.com.ar/subscriptions/checkout?preapproval_plan_id=x",
    ])
      expect(isPremiumCheckoutUrl(url)).toBe(false);
  });
});
