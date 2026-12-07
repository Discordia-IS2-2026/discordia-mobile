import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@discordia/core";
import type {
  BoostMutation,
  BoostQuote,
  ServerBoosts,
  ServerSummary,
} from "@discordia/core";

import { NavigationProvider, routeServerId, useNav } from "../src/navigation";
import type { Route } from "../src/navigation";
import {
  ServerBoostsScreen,
  type ServerBoostsApi,
} from "../src/screens/ServerBoostsScreen";

vi.mock("react-native", () => import("./nativeTestHost"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const server: ServerSummary = {
  id: "server-1",
  name: "Alpha",
  iconUrl: null,
  ownerId: "owner",
};

const levels: ServerBoosts["levels"] = [
  { level: 1, requiredBoosts: 5, benefits: { emojiCapacity: 100, customBanner: false } },
  { level: 2, requiredBoosts: 15, benefits: { emojiCapacity: 150, customBanner: true } },
  { level: 3, requiredBoosts: 30, benefits: { emojiCapacity: 250, customBanner: true } },
];

const summary = (
  boostCount: number,
  level: ServerBoosts["level"],
  myBoosts: ServerBoosts["myBoosts"] = [],
): ServerBoosts => {
  const next = levels.find((candidate) => candidate.level > level);
  return {
    serverId: server.id,
    boostCount,
    level,
    benefits: { emojiCapacity: 50, customBanner: false },
    nextLevel: next ? { ...next, missingBoosts: next.requiredBoosts - boostCount } : null,
    levels,
    myBoosts,
  };
};
const quote = (balance: number): BoostQuote => ({
  pricePoints: "100",
  balance: String(balance),
  missingPoints: String(Math.max(0, 100 - balance)),
});
const mine = { id: "boost-1", pricePoints: 100, boostedAt: "2026-11-20T12:00:00Z" };

const renderScreen = (overrides: Partial<ServerBoostsApi> = {}) => {
  const api: ServerBoostsApi = {
    get: vi.fn().mockResolvedValue(summary(4, 0)),
    quote: vi.fn().mockResolvedValue(quote(250)),
    boost: vi.fn(),
    withdraw: vi.fn(),
    ...overrides,
  };
  function Screen() {
    const { route, go } = useNav();
    useEffect(() => go({ name: "server-boosts", server }), [go]);
    return route.name === "server-boosts" ? (
      <ServerBoostsScreen api={api} server={route.server} />
    ) : (
      <p>{route.name}</p>
    );
  }
  render(
    <NavigationProvider>
      <Screen />
    </NavigationProvider>,
  );
  return api;
};
const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("boosts del servidor (mobile)", () => {
  it("la ruta pertenece al servidor", () => {
    const route: Route = { name: "server-boosts", server };
    expect(routeServerId(route)).toBe(server.id);
  });

  it("muestra nivel, progreso, beneficios y precio", async () => {
    renderScreen();
    expect(await screen.findByText("4 boosts")).toBeInTheDocument();
    expect(screen.getByText("Falta 1 boost para el nivel 1")).toBeInTheDocument();
    expect(screen.getByText(/Hasta 250 emojis personalizados/)).toBeInTheDocument();
    expect(screen.getByText(/Cada boost cuesta 100 puntos/)).toBeInTheDocument();
    expect(
      screen.getByText(/Todavía ninguno: el servidor desbloquea el nivel 1 con 5 boosts/),
    ).toBeInTheDocument();
  });

  it("US nivel CA1/CA2: lista los beneficios desbloqueados y lo que falta", async () => {
    renderScreen({
      get: vi.fn().mockResolvedValue({
        ...summary(16, 2),
        benefits: { emojiCapacity: 150, customBanner: true },
      }),
    });
    const section = await screen.findByLabelText("Beneficios desbloqueados");
    expect(section).toHaveTextContent("Hasta 150 emojis personalizados");
    expect(section).toHaveTextContent("Banner personalizado del servidor");
    expect(screen.getByText("16 boosts")).toBeInTheDocument();
    expect(screen.getByText("Faltan 14 boosts para el nivel 3")).toBeInTheDocument();
  });

  it("CA1/CA3: confirma, gasta los puntos y avisa el nivel nuevo", async () => {
    const result: BoostMutation = {
      ...summary(5, 1, [mine]),
      boostId: "boost-1",
      levelChanged: true,
    };
    const api = renderScreen({ boost: vi.fn().mockResolvedValue(result) });
    await screen.findByText("4 boosts");
    press("Boostear servidor");
    expect(screen.getByText(/los puntos no\s+se devuelven/)).toBeInTheDocument();
    press("Confirmar boost");
    expect(
      await screen.findByText("¡Gracias! El servidor subió al nivel 1."),
    ).toBeInTheDocument();
    expect(api.boost).toHaveBeenCalledWith(server.id);
    expect(screen.getByText("5 boosts")).toBeInTheDocument();
  });

  it("boostea varias veces de una, con el tope que permite el saldo", async () => {
    const after = (count: number): BoostMutation => ({
      ...summary(4 + count, 1),
      boostId: `boost-${count}`,
      levelChanged: count === 1,
    });
    const boost = vi
      .fn()
      .mockResolvedValueOnce(after(1))
      .mockResolvedValueOnce(after(2))
      .mockResolvedValueOnce(after(3));
    renderScreen({ boost, quote: vi.fn().mockResolvedValue(quote(350)) });
    await screen.findByText("4 boosts");
    press("Máx (3)");
    expect(screen.getByRole("button", { name: "Un boost más" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    press(/Boostear ×3/);
    expect(
      screen.getByText(/Gastar 300 puntos\s+para\s+sumar 3 boosts a\s+Alpha/),
    ).toBeInTheDocument();
    press("Confirmar 3 boosts");
    expect(
      await screen.findByText("¡Gracias por los 3 boosts! El servidor subió al nivel 1."),
    ).toBeInTheDocument();
    expect(boost).toHaveBeenCalledTimes(3);
    expect(screen.getByText("7 boosts")).toBeInTheDocument();
  });

  it("si falla un boost de la tanda, conserva los ya cobrados", async () => {
    const boost = vi
      .fn()
      .mockResolvedValueOnce({ ...summary(5, 1), boostId: "b1", levelChanged: true })
      .mockRejectedValueOnce(
        new ApiError("Payment Required", 402, {
          code: "BOOST_INSUFFICIENT_POINTS",
          missingPoints: 40,
        }),
      );
    renderScreen({ boost, quote: vi.fn().mockResolvedValue(quote(260)) });
    await screen.findByText("4 boosts");
    press("Un boost más");
    press(/Boostear ×2/);
    press("Confirmar 2 boosts");
    expect(await screen.findByText("Se aplicaron 1 de 2 boosts.")).toBeInTheDocument();
    expect(screen.getByText("5 boosts")).toBeInTheDocument();
    expect(boost).toHaveBeenCalledTimes(2);
  });

  it("CA2: sin saldo no deja boostear e informa lo que falta", async () => {
    renderScreen({ quote: vi.fn().mockResolvedValue(quote(30)) });
    expect(
      await screen.findByText("Te faltan 70 puntos para boostear este servidor."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Boostear servidor" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("CA2: un 402 del servidor informa el saldo faltante", async () => {
    renderScreen({
      boost: vi.fn().mockRejectedValue(
        new ApiError("Payment Required", 402, {
          code: "BOOST_INSUFFICIENT_POINTS",
          missingPoints: 20,
        }),
      ),
    });
    await screen.findByText("4 boosts");
    press("Boostear servidor");
    press("Confirmar boost");
    expect(
      (await screen.findAllByText("Te faltan 20 puntos para boostear este servidor."))
        .length,
    ).toBeGreaterThan(0);
  });

  it("CA4: retira un boost propio sin reembolso", async () => {
    const result: BoostMutation = {
      ...summary(14, 1),
      boostId: "boost-1",
      levelChanged: true,
    };
    const api = renderScreen({
      get: vi.fn().mockResolvedValue(summary(15, 2, [mine])),
      withdraw: vi.fn().mockResolvedValue(result),
    });
    await screen.findByText("15 boosts");
    press("Retirar");
    press("Retirar sin reembolso");
    expect(
      await screen.findByText("Retiraste tu boost. El servidor bajó a nivel 1."),
    ).toBeInTheDocument();
    expect(api.withdraw).toHaveBeenCalledWith(server.id, "boost-1");
    expect(screen.queryByText(/Tus boosts en este servidor/)).not.toBeInTheDocument();
  });

  it("‹ vuelve al servidor", async () => {
    renderScreen();
    await screen.findByText("4 boosts");
    press("Volver al servidor");
    expect(await screen.findByText("server")).toBeInTheDocument();
  });
});
