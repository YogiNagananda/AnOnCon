export const SAFETY_AGREEMENT_VERSION = 'chat-safety-v1';

export function hasAcknowledgedSafety(metadata: Record<string, unknown> | null | undefined) {
  return metadata?.safety_agreement_version === SAFETY_AGREEMENT_VERSION;
}
