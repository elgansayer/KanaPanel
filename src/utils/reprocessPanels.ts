/** Remove every panel replaced by a whole-page OCR pass, keeping the untouched panels in their original order. */
export function keepUnreplacedPanels<T>(
  panels: readonly T[],
  groups: Iterable<{ replaces: readonly number[] }>,
): T[] {
  const replaced = new Set<number>();
  for (const group of groups) for (const index of group.replaces) replaced.add(index);
  return panels.filter((_, index) => !replaced.has(index));
}
