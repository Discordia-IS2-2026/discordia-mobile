import { screen } from "@testing-library/react";

/**
 * Consultas por rol y nombre para los adaptadores de scripts/nativeTestHost.tsx, que
 * ponen el nombre accesible en aria-label y el rol en role="...".
 *
 * Equivalen a getByRole(role, { name }) para esos elementos, pero sin calcular el árbol
 * de accesibilidad de toda la pantalla: en jsdom getByRole hace getComputedStyle de cada
 * nodo y tarda ~0,5 s la primera vez y decenas de ms cada consulta. Con la suite en
 * paralelo, eso alcanzaba para que un findByRole agotara su segundo (sin dejar correr
 * las promesas que esperaba) o que un test de muchas interacciones pasara de 5 s.
 */
const selector = (role: string) => `[role="${role}"]`;

export const getByRoleName = (role: string, name: string | RegExp): HTMLElement =>
  screen.getByLabelText(name, { selector: selector(role) });

export const getAllByRoleName = (role: string, name: string | RegExp): HTMLElement[] =>
  screen.getAllByLabelText(name, { selector: selector(role) });

export const findByRoleName = (role: string, name: string | RegExp): Promise<HTMLElement> =>
  screen.findByLabelText(name, { selector: selector(role) });
