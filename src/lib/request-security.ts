/** Reject cross-site browser mutations. Non-browser clients may use an explicit bearer secret on endpoints that support it. */
export function isSameOriginRequest(req: Request): boolean {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host") ?? new URL(req.url).host;
  if (!origin || !host) return false;

  try {
    const originUrl = new URL(origin);
    if (originUrl.host.toLowerCase() !== host.toLowerCase()) return false;
    const requestUrl = new URL(req.url);
    if (originUrl.protocol !== requestUrl.protocol) return false;
  } catch {
    return false;
  }

  const fetchSite = req.headers.get("sec-fetch-site");
  return !fetchSite || fetchSite === "same-origin";
}
