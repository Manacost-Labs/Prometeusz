export type Speed = 1 | 2 | 4;

export const SPEEDS: readonly Speed[] = [1, 2, 4];

export function isSpeed(value: unknown): value is Speed {
  return value === 1 || value === 2 || value === 4;
}

/** + and −: one step up or down, stopping at ×1 and ×4. */
export function faster(speed: Speed): Speed {
  return speed === 1 ? 2 : 4;
}

export function slower(speed: Speed): Speed {
  return speed === 4 ? 2 : 1;
}

/** The narrow layout's single button: ×1 → ×2 → ×4 → ×1. */
export function cycle(speed: Speed): Speed {
  return speed === 1 ? 2 : speed === 2 ? 4 : 1;
}
