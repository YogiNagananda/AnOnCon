export const CALL_SAFETY_METADATA_KEY = 'anon_call_safety_tip_seen_v1';

const memory = new Set<string>();

export function claimFirstCallTip(
  userId: string,
  alreadySeen: boolean,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
) {
  if (alreadySeen || memory.has(userId)) return false;
  const key = `${CALL_SAFETY_METADATA_KEY}:${userId}`;
  try {
    if (storage?.getItem(key) === 'yes') return false;
    storage?.setItem(key, 'yes');
  } catch {
    // Keep the UI functional when storage is restricted.
  }
  memory.add(userId);
  return true;
}

export const CALL_AUDIO_CAPTURE = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

export function getCallAudioProcessing(track?: Pick<MediaStreamTrack, 'getSettings'>) {
  const settings = track?.getSettings();
  if (!settings) return null;
  return {
    echoCancellation: typeof settings.echoCancellation === 'boolean' ? settings.echoCancellation : null,
    noiseSuppression: typeof settings.noiseSuppression === 'boolean' ? settings.noiseSuppression : null,
  };
}

export function canCaptureCallVideo(localConfirmed: boolean, localOptIn: boolean, remoteOptIn: boolean) {
  return localConfirmed && localOptIn && remoteOptIn;
}
