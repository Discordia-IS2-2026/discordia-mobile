import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { AppState, Linking } from "react-native";
import { randomUUID } from "expo-crypto";
import {
  ApiError,
  billingApi,
  getStoredSession,
  getUserErrorMessage,
  isPremiumCheckoutUrl,
  useAuth,
} from "@discordia/core";
import type {
  PremiumBenefits,
  PremiumPlan,
  PremiumSubscription,
} from "@discordia/core";

interface Snapshot {
  benefits: PremiumBenefits | null;
  subscription: PremiumSubscription | null;
  plans: PremiumPlan[];
}
interface PremiumValue extends Snapshot {
  status: "loading" | "ready" | "error";
  refreshing: boolean;
  busy: boolean;
  error: string | null;
  notice: string | null;
  isPremium: boolean;
  refresh: (includePlans?: boolean) => Promise<Snapshot | null>;
  checkout: (planId: string) => Promise<void>;
  resumeCheckout: () => Promise<void>;
  cancelRenewal: () => Promise<void>;
}
const Context = createContext<PremiumValue | null>(null);
export const usePremium = () => useContext(Context);
const empty: Snapshot = { benefits: null, subscription: null, plans: [] };
const openStatuses = new Set([
  "CREATING",
  "PENDING",
  "RECONCILIATION_REQUIRED",
  "ACTIVE",
  "PAUSED",
]);
export const hasOpenSubscription = (subscription: PremiumSubscription | null) =>
  Boolean(subscription && openStatuses.has(subscription.status));
export const canCancelRenewal = (subscription: PremiumSubscription | null) =>
  Boolean(
    subscription &&
    ["PENDING", "ACTIVE", "PAUSED"].includes(subscription.status) &&
    subscription.renewalStatus !== "CANCELED" &&
    !["PENDING_VERIFICATION", "CONFIRMED"].includes(
      subscription.cancellation?.status ?? "",
    ),
  );
const newKeyRequired = (error: unknown) =>
  error instanceof ApiError &&
  (["PROVIDER_REQUEST_REJECTED", "IDEMPOTENCY_KEY_REUSED"].includes(
    String(error.body?.code),
  ) ||
    (error.status >= 400 &&
      error.status < 500 &&
      ![409, 429].includes(error.status)));
const message = (error: unknown, fallback: string) => {
  if (error instanceof ApiError && error.status === 409)
    return "La suscripción cambió o ya existe una contratación. Actualizá el estado antes de continuar.";
  return getUserErrorMessage(error, fallback);
};

/** In-memory, actor-isolated cache. Never stores MP tokens or payment/card data. */
export function PremiumProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return (
    <PremiumSession key={user?.id ?? "anonymous"}>{children}</PremiumSession>
  );
}

function PremiumSession({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const actor = user?.id;
  const [snapshot, setSnapshot] = useState<Snapshot>(empty);
  const data = useRef(snapshot);
  data.current = snapshot;
  const [status, setStatus] = useState<PremiumValue["status"]>("loading");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const alive = useRef(true);
  const locked = useRef(false);
  const request = useRef(0);
  const reader = useRef<AbortController | null>(null);
  const checkoutKey = useRef<{ planId: string; key: string } | null>(null);
  const cancellationKey = useRef<{
    subscriptionId: string;
    key: string;
  } | null>(null);
  const wantPlans = useRef(false);
  const reading = useRef(false);
  const readingPlans = useRef(false);
  const awaitingCheckout = useRef(false);
  const pollGeneration = useRef(0);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const current = useCallback(
    () =>
      alive.current && Boolean(actor) && getStoredSession()?.user.id === actor,
    [actor],
  );

  const refresh = useCallback(
    async (includePlans = false) => {
      wantPlans.current ||= includePlans;
      if (!current() || locked.current) return null;
      if (
        reading.current &&
        (!wantPlans.current ||
          readingPlans.current ||
          data.current.plans.length > 0)
      )
        return null;
      reader.current?.abort();
      const controller = new AbortController();
      reader.current = controller;
      const sequence = ++request.current;
      reading.current = true;
      readingPlans.current = wantPlans.current;
      setStatus((previous) => (previous === "ready" ? "ready" : "loading"));
      setRefreshing(true);
      setError(null);
      try {
        const [benefits, subscription, plans] = await Promise.all([
          billingApi.getBenefits(controller.signal),
          billingApi.getSubscription(controller.signal),
          wantPlans.current && !data.current.plans.length
            ? billingApi.listPlans(controller.signal)
            : Promise.resolve(data.current.plans),
        ]);
        if (
          !current() ||
          controller.signal.aborted ||
          sequence !== request.current
        )
          return null;
        const next = { benefits, subscription, plans };
        data.current = next;
        setSnapshot(next);
        setNotice(null);
        if (
          ["FAILED", "REVIEW_REQUIRED"].includes(
            subscription?.cancellation?.status ?? "",
          )
        )
          cancellationKey.current = null;
        if (
          benefits.active ||
          ["FAILED", "CANCELED", "EXPIRED"].includes(subscription?.status ?? "")
        ) {
          awaitingCheckout.current = false;
          checkoutKey.current = null;
        }
        setStatus("ready");
        setNow(Date.now());
        return next;
      } catch (caught) {
        if (
          !current() ||
          controller.signal.aborted ||
          sequence !== request.current
        )
          return null;
        setStatus("error");
        setError(
          message(
            caught,
            "No pudimos consultar Premium. Revisá tu conexión y reintentá.",
          ),
        );
        // Keep the last snapshot for diagnosis, but unknown is never presented as inactive.
        return null;
      } finally {
        if (sequence === request.current) {
          reading.current = false;
          setRefreshing(false);
        }
      }
    },
    [current],
  );

  const stopPolling = useCallback(() => {
    pollGeneration.current++;
    clearTimeout(pollTimer.current);
  }, []);
  const refreshAfterReturn = useCallback(() => {
    stopPolling();
    const generation = pollGeneration.current;
    let attempt = 0;
    const delays = [1500, 3000, 5000, 10000];
    const check = async () => {
      await refresh();
      if (
        !current() ||
        generation !== pollGeneration.current ||
        !awaitingCheckout.current
      )
        return;
      if (attempt < delays.length)
        pollTimer.current = setTimeout(() => void check(), delays[attempt++]);
    };
    void check();
  }, [current, refresh, stopPolling]);

  useEffect(() => {
    alive.current = true;
    if (actor) void refresh();
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        setNow(Date.now());
        refreshAfterReturn();
      } else stopPolling();
    });
    return () => {
      alive.current = false;
      request.current++;
      reader.current?.abort();
      stopPolling();
      listener.remove();
    };
  }, [actor, refresh, refreshAfterReturn, stopPolling]);

  useEffect(() => {
    const until = snapshot.benefits?.validUntil;
    if (!until) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      const remaining = Date.parse(until) - Date.now();
      setNow(Date.now());
      if (remaining > 0)
        timer = setTimeout(check, Math.min(remaining, 2_147_483_647));
    };
    check();
    return () => clearTimeout(timer);
  }, [snapshot.benefits?.validUntil]);

  const begin = () => {
    if (!current() || locked.current || reading.current || status !== "ready")
      return false;
    stopPolling();
    locked.current = true;
    reader.current?.abort();
    request.current++;
    reading.current = false;
    setBusy(true);
    setError(null);
    setNotice(null);
    return true;
  };
  const finish = () => {
    locked.current = false;
    if (current()) setBusy(false);
  };
  const open = async (url: string) => {
    if (!isPremiumCheckoutUrl(url))
      throw new Error("El enlace de pago no es válido. Actualizá el estado.");
    if (current()) {
      awaitingCheckout.current = true;
      try {
        await Linking.openURL(url);
      } catch (caught) {
        awaitingCheckout.current = false;
        throw caught;
      }
    }
  };
  const checkout = async (planId: string) => {
    let recoverExisting = false;
    if (
      !data.current.plans.some((p) => p.id === planId) ||
      hasOpenSubscription(data.current.subscription) ||
      (data.current.benefits?.active &&
        Date.parse(data.current.benefits.validUntil ?? "") > Date.now()) ||
      !begin()
    )
      return;
    if (checkoutKey.current?.planId !== planId)
      checkoutKey.current = { planId, key: randomUUID() };
    try {
      const subscription = await billingApi.startCheckout(
        {
          planId,
          payerEmail:
            process.env.EXPO_PUBLIC_PREMIUM_TEST_PAYER_EMAIL?.trim() || user!.email,
        },
        checkoutKey.current.key,
      );
      if (!current()) return;
      setSnapshot((previous) => ({ ...previous, subscription }));
      setNotice(
        "El pago todavía no está confirmado. Al volver, consultaremos el estado en Billing.",
      );
      if (subscription.checkoutUrl) await open(subscription.checkoutUrl);
      else
        setNotice(
          "Mercado Pago está preparando la contratación. Actualizá el estado en unos segundos.",
        );
    } catch (caught) {
      if (!current()) return;
      recoverExisting =
        caught instanceof ApiError &&
        caught.status === 409 &&
        caught.body?.code === "PREMIUM_SUBSCRIPTION_EXISTS";
      if (newKeyRequired(caught)) checkoutKey.current = null;
      setError(
        message(
          caught,
          "No pudimos abrir o confirmar el checkout. Actualizá el estado antes de reintentar.",
        ),
      );
    } finally {
      finish();
    }
    if (recoverExisting && current()) await refresh(true);
  };
  const resumeCheckout = async () => {
    const url = data.current.subscription?.checkoutUrl;
    if (!url || !begin()) return;
    try {
      await open(url);
    } catch {
      if (current())
        setError(
          "No pudimos abrir el navegador. Reintentá sin crear otra contratación.",
        );
    } finally {
      finish();
    }
  };
  const cancelRenewal = async () => {
    let failureMessage: string | null = null;
    const subscription = data.current.subscription;
    if (!subscription || !canCancelRenewal(subscription) || !begin()) return;
    if (cancellationKey.current?.subscriptionId !== subscription.id)
      cancellationKey.current = {
        subscriptionId: subscription.id,
        key: randomUUID(),
      };
    try {
      const result = await billingApi.cancelRenewal(
        cancellationKey.current.key,
      );
      if (!current()) return;
      if (result.subscriptionId !== subscription.id)
        throw new Error("Unexpected cancellation target");
      setSnapshot((previous) => ({
        ...previous,
        benefits: {
          active: result.premiumActive,
          validUntil: result.validUntil,
        },
        subscription: {
          ...subscription,
          renewalStatus: result.renewalStatus,
          cancellation: result.cancellation,
        },
      }));
      setNow(Date.now());
      setNotice(
        result.cancellation.status === "CONFIRMED"
          ? `Renovación cancelada.${result.premiumActive ? " Conservás Premium hasta el fin del período pagado." : ""}`
          : result.cancellation.status === "PENDING_VERIFICATION"
            ? "La cancelación está pendiente de verificación. No la confirmamos todavía; actualizá el estado más tarde."
            : "La cancelación no está confirmada. Actualizá el estado para revisar el resultado.",
      );
      if (["FAILED", "REVIEW_REQUIRED"].includes(result.cancellation.status))
        cancellationKey.current = null;
    } catch (caught) {
      if (!current()) return;
      failureMessage = message(
        caught,
        "No pudimos confirmar la cancelación. Actualizá el estado o reintentá la misma solicitud.",
      );
      setError(failureMessage);
    } finally {
      finish();
    }
    if (failureMessage && current()) {
      // Billing returns FAILED via HTTP errors. Read its persisted operation
      // before rotating the key; a timeout alone never permits a new operation.
      await refresh();
      if (current()) setError(failureMessage);
    }
  };
  const isPremium =
    status === "ready" &&
    snapshot.benefits?.active === true &&
    Date.parse(snapshot.benefits.validUntil ?? "") > now;
  return (
    <Context.Provider
      value={{
        ...snapshot,
        status,
        busy,
        refreshing,
        error,
        notice,
        isPremium,
        refresh,
        checkout,
        resumeCheckout,
        cancelRenewal,
      }}
    >
      {children}
    </Context.Provider>
  );
}
