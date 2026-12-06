/** Server-only gateway configuration. Never return or log the API credentials. */
export function getLiveKitConfig() {
  const apiKey = process.env.LIVEKIT_API_KEY?.trim();
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();
  const rawUrl = process.env.LIVEKIT_URL?.trim();
  if (!apiKey || !apiSecret || !rawUrl) return null;
  try {
    const url = new URL(rawUrl);
    if (!['wss:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    return { apiKey, apiSecret, url: url.toString() };
  } catch {
    return null;
  }
}
