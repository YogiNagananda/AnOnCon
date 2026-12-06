/** Only select hardware explicitly identified as a speaker; the default may be a headset. */
export function findCallSpeaker(devices: readonly Pick<MediaDeviceInfo, 'deviceId' | 'kind' | 'label'>[]) {
  return devices.find(({ deviceId, kind, label }) =>
    kind === 'audiooutput' && deviceId && deviceId !== 'default' && deviceId !== 'communications' &&
    /speakers?|loudspeaker/i.test(label) &&
    !/headphones?|headset|earpieces?|bluetooth|airpods|earbuds/i.test(label)
  );
}

export function microphoneFailure(error: unknown) {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'Microphone access is blocked. Allow the microphone in site settings, then tap the mic button to retry.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was found. Connect a microphone, then tap the mic button to retry.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'The microphone is unavailable. Close other apps using it, then tap the mic button to retry.';
  }
  return 'Could not turn on the microphone. Tap the mic button to retry.';
}
