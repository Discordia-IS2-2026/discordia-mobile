import "@testing-library/jest-dom/vitest";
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
import { Alert, Linking, setAppState } from "./nativeTestHost";
import { NavigationProvider } from "../src/navigation";
import { PremiumProvider, usePremium } from "../src/premium/PremiumProvider";
import { PremiumBadge } from "../src/premium/PremiumBadge";
import { PremiumScreen } from "../src/screens/PremiumScreen";

vi.mock("react-native", () => import("./nativeTestHost"));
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
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Native Premium", () => {
  it("shows plans, selects one and opens only the hosted checkout with actor email and an idempotency key", async () => {
    const annual = { ...plan, id: "plan-2", name: "Anual", frequency: 12 };
    vi.mocked(billingApi.listPlans).mockResolvedValue([plan, annual]);
    render(<Tree />);
    await ready();
    fireEvent.click(screen.getByRole("radio", { name: /Anual/ }));
    const button = screen.getByRole("button", {
      name: "Continuar con Mercado Pago",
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
    expect(screen.getByText(/pago todavía no está confirmado/)).toBeVisible();
  });

  it("returning from the browser refetches Billing without granting Premium or auto-submitting another payment", async () => {
    render(<Tree />);
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Continuar con Mercado Pago" }),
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
    expect(screen.getByText(/contratación abierta/)).toBeVisible();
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
          screen.getByText("Cancelación pendiente de verificación."),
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
      screen.queryByText("Sin cobertura Premium vigente"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Continuar con Mercado Pago" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Actualizar estado" }));
    await ready();
    expect(screen.getByText("Sin cobertura Premium vigente")).toBeVisible();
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
      screen.getByRole("button", { name: "Continuar con Mercado Pago" }),
    );
    await screen.findByRole("alert");
    fireEvent.click(
      screen.getByRole("button", { name: "Continuar con Mercado Pago" }),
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
      screen.queryByRole("button", { name: "Continuar con Mercado Pago" }),
    ).not.toBeInTheDocument();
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
