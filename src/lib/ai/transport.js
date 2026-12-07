// Request-side transport rules for the AI engine, kept pure so they can be
// exercised without a network or a live provider.

/**
 * Decides whether a failed JSON-mode chat request should be retried without
 * `response_format`. The retry is deliberately narrow:
 *   - only when the request actually carried response_format,
 *   - only for 400 / 422,
 *   - only when the provider's error message mentions response_format.
 *
 * The retried body no longer carries response_format, so this guard returns
 * false on the second attempt: the retry can never loop.
 */
export function shouldRetryWithoutResponseFormat({ status, detail, hasResponseFormat }) {
  if (!hasResponseFormat) return false;
  if (status !== 400 && status !== 422) return false;
  return /response[_\s-]?format/i.test(String(detail ?? ""));
}