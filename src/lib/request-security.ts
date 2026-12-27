/** Reject cross-site browser mutations; compare against the public host as well as Next's internal URL. */
export function isSameOriginRequest(req: Request): boolean {
  const requestUrl = new URL(req.url);
  const hosts = [
    req.headers.get("x-forwarded-host"),
    req.headers.get("host"),
    requestUrl.host,
  ].filter((value): value is string => Boolean(value)).map((value) => value.toLowerCase());
  const protocols = [
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim(),
    requestUrl.protocol,
  ].filter((value): value is string => Boolean(value));
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  if ((!origin && !referer) || !hosts.length) return false;

  try {
    const originUrl = new URL(origin ?? referer!);
    if (!hosts.includes(originUrl.host.toLowerCase())) return false;
    if (!protocols.includes(originUrl.protocol)) return false;
  } catch {
    return false;
  }

  const fetchSite = req.headers.get("sec-fetch-site");
  return !fetchSite || fetchSite === "same-origin";
}
