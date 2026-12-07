/**
 * Fetch wrapper enforcing explicit AbortSignal timeouts on outbound calls (ADR-022).
 */
export async function fetchWithTimeout(
  url: string | URL,
  init: RequestInit = {},
  timeoutMs = 8000
): Promise<Response> {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = init.signal
    ? AbortSignal.any([init.signal, timeoutSignal])
    : timeoutSignal;

  return fetch(url, {
    ...init,
    signal,
  });
}
