/** The address a `fetch` was called with, whichever of its three forms (a string, a URL or a Request) the caller used. */
export function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}
