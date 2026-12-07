import { expect } from 'vitest';

/** Check the structure that protects sibling order from RN's column-reverse cell.
 * JSDOM does not render native transforms or measure visual positions.
 */
export function expectInvertedColumn(element: Element): Element {
  const cell = element.closest('[data-native-list-cell="inverted"]');
  expect(cell).not.toBeNull();
  expect(cell!.children).toHaveLength(1);
  const column = cell!.firstElementChild!;
  expect(JSON.parse(column.getAttribute('data-native-view-style')!))
    .toMatchObject({ flexDirection: 'column' });
  return column;
}
