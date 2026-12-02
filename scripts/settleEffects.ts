import { act } from "@testing-library/react";

/**
 * Deja correr los efectos de React que quedaron pendientes de un render hecho fuera de
 * act (p. ej. cuando resuelve el fetch que muestra la pantalla).
 *
 * findBy* devuelve el elemento después de un setTimeout(0), pero el Scheduler de React
 * corre esos efectos en un setImmediate. Sin carga gana el setImmediate; con la suite en
 * paralelo pasa más de 1 ms, el setTimeout ya venció y el test interactúa antes de los
 * efectos de montaje. Si uno de esos efectos reinicia estado (p. ej. "sin cambios:
 * sincronizar el borrador"), pisa lo que el test acaba de hacer.
 *
 * Un setImmediate encolado ahora corre después del del Scheduler (orden de llegada), y
 * dentro de act los renders que disparen esos efectos se aplican antes de seguir.
 */
export async function settleEffects(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => setImmediate(resolve));
  });
}
