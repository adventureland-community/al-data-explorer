/** High HP so on-hit burn/condition procs are not suppressed by lethal-hit guard. */
export const DEFAULT_COMBAT_TEST_HP = 50_000;

/** Target entity with enough HP for non-lethal proc formulation tests. */
export function tankyTarget<T extends object>(
  entity: T,
  hp = DEFAULT_COMBAT_TEST_HP,
): T & { hp: number } {
  return { ...entity, hp };
}

/** Player combat entity with enough HP for incoming/outgoing proc tests. */
export function tankyPlayer<T extends { hp?: number }>(
  player: T,
  hp = DEFAULT_COMBAT_TEST_HP,
): T {
  return { ...player, hp };
}
