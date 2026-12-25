export function normalizeExternalUrl(value) {
  const input = String(value ?? '').trim();
  if (!input) return '';

  const hasHttpScheme = /^https?:\/\//i.test(input);
  const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(input);
  const isHostWithPort = /^[^/:?#]+:\d+(?:[/?#]|$)/.test(input);
  if (hasScheme && !hasHttpScheme && !isHostWithPort) return '';

  try {
    const url = new URL(hasHttpScheme ? input : `https://${input}`);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname ? url.href : '';
  } catch {
    return '';
  }
}
