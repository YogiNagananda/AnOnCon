export type BrowserLocation = { lat: number; lon: number; accuracy: number };
export type LocationIssue =
  | 'insecure'
  | 'unsupported'
  | 'policy'
  | 'denied'
  | 'unavailable'
  | 'timeout';

export class BrowserLocationError extends Error {
  readonly issue: LocationIssue;

  constructor(issue: LocationIssue) {
    super(issue);
    this.issue = issue;
    this.name = 'BrowserLocationError';
  }
}

type BrowserLocationContext = {
  secure: boolean;
  geolocation?: Pick<Geolocation, 'getCurrentPosition'> & Partial<Pick<Geolocation, 'watchPosition' | 'clearWatch'>>;
  policyAllows?: boolean;
};

function readPosition(
  geolocation: NonNullable<BrowserLocationContext['geolocation']>,
  options: PositionOptions,
): Promise<BrowserLocation> {
  return new Promise((resolve, reject) => {
    geolocation.getCurrentPosition(({ coords }) => {
      if (!Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude)) {
        reject(new BrowserLocationError('unavailable'));
        return;
      }
      resolve({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy });
    }, ({ code }) => {
      reject(new BrowserLocationError(code === 1 ? 'denied' : code === 3 ? 'timeout' : 'unavailable'));
    }, options);
  });
}

function refineLocation(
  geolocation: NonNullable<BrowserLocationContext['geolocation']>,
  initial: BrowserLocation,
  targetAccuracy: number,
): Promise<BrowserLocation> {
  if (initial.accuracy <= targetAccuracy || !geolocation.watchPosition || !geolocation.clearWatch) {
    return Promise.resolve(initial);
  }
  return new Promise((resolve) => {
    let best = initial;
    let handle: number | undefined;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (handle !== undefined) geolocation.clearWatch!(handle);
      resolve(best);
    };
    const budget = 3500;
    const timer = setTimeout(finish, budget);
    try {
      // Start a short refinement only after an explicit tap and a successful
      // permission grant. Never keep watching or store extra coordinates.
      handle = geolocation.watchPosition!(({ coords }) => {
        if (finished || !Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude) ||
            !Number.isFinite(coords.accuracy) || coords.accuracy < 0) return;
        if (!Number.isFinite(best.accuracy) || coords.accuracy < best.accuracy) {
          best = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy };
        }
        if (best.accuracy <= targetAccuracy) finish();
      }, finish, { enableHighAccuracy: true, maximumAge: 0, timeout: budget });
      if (finished) geolocation.clearWatch!(handle);
    } catch {
      finish();
    }
  });
}

export function getBrowserLocationContext(): BrowserLocationContext {
  // Chromium still exposes featurePolicy; use policy detection only when supported.
  const doc = document as Document & {
    permissionsPolicy?: { allowsFeature(feature: string): boolean };
    featurePolicy?: { allowsFeature(feature: string): boolean };
  };
  const policy = doc.permissionsPolicy ?? doc.featurePolicy;
  return {
    secure: window.isSecureContext,
    geolocation: navigator.geolocation,
    policyAllows: policy?.allowsFeature('geolocation'),
  };
}

export async function getBrowserLocation(
  context: BrowserLocationContext,
  preferPrecise = false,
  targetAccuracy?: number,
): Promise<BrowserLocation> {
  if (!context.secure) throw new BrowserLocationError('insecure');
  if (context.policyAllows === false) throw new BrowserLocationError('policy');
  if (!context.geolocation) throw new BrowserLocationError('unsupported');

  try {
    // This call starts synchronously from the user's button press. Don't await a
    // permission preflight first; getCurrentPosition is what asks permission.
    const position = await readPosition(context.geolocation, {
      enableHighAccuracy: preferPrecise,
      maximumAge: preferPrecise ? 0 : 60_000,
      timeout: preferPrecise ? 8_000 : 5_000,
    });
    return preferPrecise && targetAccuracy !== undefined
      ? refineLocation(context.geolocation, position, targetAccuracy)
      : position;
  } catch (error) {
    // A real denial must never cause a second prompt; retry only acquisition errors.
    if (!(error instanceof BrowserLocationError) || error.issue === 'denied') throw error;
    return readPosition(context.geolocation, {
      enableHighAccuracy: !preferPrecise,
      maximumAge: preferPrecise ? 60_000 : 0,
      timeout: preferPrecise ? 5_000 : 8_000,
    });
  }
}

export async function hasGrantedBrowserLocation(): Promise<boolean> {
  try {
    return (await navigator.permissions?.query({ name: 'geolocation' }))?.state === 'granted';
  } catch {
    return false; // Older browsers can still request location from a user tap.
  }
}
