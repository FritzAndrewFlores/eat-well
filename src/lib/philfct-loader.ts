export interface PhilFctFood {
  id: string;
  name: string;
  alt: string;
  group: string;
  kcal: number;
  p: number;
  c: number;
  f: number;
  fib: number;
}

export const PHILFCT_COUNT = 1542;

let cachedFoods: PhilFctFood[] | null = null;
let inflightPromise: Promise<PhilFctFood[]> | null = null;

/**
 * Dynamically loads the 1,542-item DOST-FNRI PhilFCT dataset into its own webpack chunk
 * so initial page load stays fast on mid-end mobile phones.
 */
export function loadPhilFctFoods(): Promise<PhilFctFood[]> {
  if (cachedFoods) return Promise.resolve(cachedFoods);
  if (!inflightPromise) {
    inflightPromise = import("@/data/philfct-foods.json").then((mod) => {
      cachedFoods = (mod.default || mod) as PhilFctFood[];
      return cachedFoods;
    });
  }
  return inflightPromise;
}

export function getCachedPhilFctFoods(): PhilFctFood[] | null {
  return cachedFoods;
}
