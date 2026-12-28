// Local diagnostics contain only fixed operation names and numeric HTTP statuses.
// Never log request/response bodies, URLs, headers or credential values.
const operations = new Map([
  ['/auth/v1/signup', 'signup'], ['/auth/v1/resend', 'resend_signup'],
  ['/auth/v1/recover', 'request_recovery'], ['/auth/v1/verify', 'verify_code'],
  ['/auth/v1/token', 'sign_in_or_refresh'], ['/auth/v1/user', 'account'],
  ['/auth/v1/logout', 'sign_out'],
]);
const emailOperations = new Set(['signup', 'resend_signup', 'request_recovery']);

export function createAuthFetch({ supabaseUrl, fetchImpl = fetch, report = () => {}, onSendRateLimit = () => {}, clock = Date.now, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  const origin = new URL(supabaseUrl).origin;
  const notify = (callback, value) => { try { callback(value); } catch { /* Diagnostics must never affect Auth. */ } };
  return async (input, init) => {
    let operation;
    try {
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
      if (url.origin === origin) operation = operations.get(url.pathname);
    } catch { /* Pass invalid input to the native fetch implementation. */ }
    let response;
    try { response = await fetchImpl(input, init); }
    catch (error) {
      if (operation) notify(report, { operation, status: 0 });
      throw error;
    }
    if (operation) notify(report, { operation, status: response.status });
    // A 500 during verified user lookup is sometimes a transient Auth timeout.
    // Retry exactly once, and only this idempotent GET. Never replay password,
    // refresh-token, OTP, sign-out, or account update requests.
    const method = String(init?.method ?? (typeof input === 'object' ? input?.method : undefined) ?? 'GET').toUpperCase();
    const signal = init?.signal ?? (typeof input === 'object' ? input?.signal : undefined);
    if (operation === 'account' && method === 'GET' && response.status === 500 && !signal?.aborted) {
      await wait(250);
      if (!signal?.aborted) {
        // Leave the first response intact if the request was cancelled while waiting.
        try { void response.body?.cancel().catch(() => {}); } catch {}
        try { response = await fetchImpl(input, init); }
        catch (error) { notify(report, { operation, status: 0 }); throw error; }
        notify(report, { operation, status: response.status });
      }
    }
    if (response.status === 429 && emailOperations.has(operation)) {
      // Read only the retry interval; preserve the entire response for the SDK.
      const retry = response.headers.get('Retry-After');
      const seconds = retry && /^\d+$/.test(retry.trim()) ? Number(retry)
        : retry ? Math.ceil((Date.parse(retry) - clock()) / 1000) : NaN;
      notify(onSendRateLimit, Number.isFinite(seconds) && seconds > 0 ? seconds : 60);
    }
    return response;
  };
}
