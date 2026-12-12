export const columns = 12;
export function position(n: number, sport = false) {
  const row = Math.floor((n - 1) / columns);
  const col = (n - 1) % columns;
  return {
    x: (col - 5.5) * 0.76 + (col < 3 ? -0.9 : col > 8 ? 0.9 : 0),
    z: 8 + row * 1.1 + (sport ? 32 : 0),
    floor: row * 0.24 + (sport ? 9 : 0),
  };
}

// Score uninterrupted blocks by distance from the preferred seat. An aisle breaks a run.
export function together(
  capacity: number,
  taken: Set<number>,
  size: number,
  anchor: number,
) {
  if (size < 1 || size > 6) return [];
  const preferred = position(anchor);
  let best: number[] = [];
  let score = Infinity;
  for (let row = 0; row < capacity; row += columns) {
    for (const [first, last] of [
      [1, 3],
      [4, 9],
      [10, 12],
    ]) {
      for (
        let i = row + first;
        i + size - 1 <= Math.min(row + last, capacity);
        i++
      ) {
        const group = Array.from({ length: size }, (_, j) => i + j);
        if (group.some((n) => taken.has(n))) continue;
        const start = position(i);
        const distance =
          Math.abs(start.z - preferred.z) * 12 +
          Math.abs(start.x + 0.38 * (size - 1) - preferred.x);
        if (distance < score) {
          score = distance;
          best = group;
        }
      }
    }
  }
  return best;
}
