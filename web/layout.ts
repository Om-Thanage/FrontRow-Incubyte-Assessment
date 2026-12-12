export const columns = 12;
export function accessType(n: number, rows: number) {
  if (n > rows * columns) return "";
  return ["Wheelchair space", "Companion seat"][(n - 1) % columns] ?? "";
}
export function recommend(
  capacity: number,
  blocked: Set<number>,
  size: number,
  price: number,
  budget: number,
  maxAngle: number,
  sport: boolean,
) {
  if (
    Math.round(price * 100) * size > Math.round(budget * 100) ||
    size < 1 ||
    size > 6
  )
    return [];
  let score = Infinity;
  let best: number[] = [];
  for (let start = 1; start <= capacity - size + 1; start++) {
    const group = Array.from({ length: size }, (_, i) => start + i);
    const first = position(start, sport);
    const last = position(start + size - 1, sport);
    if (
      first.z !== last.z ||
      last.x - first.x > 0.76 * (size - 1) + 0.01 ||
      group.some((n) => blocked.has(n))
    )
      continue;
    const angle =
      (Math.atan2(Math.max(Math.abs(first.x), Math.abs(last.x)), first.z) *
        180) /
      Math.PI;
    const rank = first.z + angle * 0.6;
    if (angle <= maxAngle && rank < score) {
      score = rank;
      best = group;
    }
  }
  return best;
}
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
