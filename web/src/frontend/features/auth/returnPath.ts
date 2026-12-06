export function localReturnPath(path: string | null, origin: string) {
  if (!path?.startsWith("/") || path.startsWith("//")) return null;
  const url = new URL(path, origin);
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (
    url.origin !== origin ||
    url.pathname.startsWith("//") ||
    /^\/oauth(?:\/|$)/i.test(pathname)
  ) {
    return null;
  }
  return url.pathname + url.search + url.hash;
}

export function loginReturnPath(here: URL) {
  let destination = new URL(here);
  if (here.pathname === "/" && here.searchParams.get("login") === "1") {
    const next = localReturnPath(here.searchParams.get("next"), here.origin);
    if (next) destination = new URL(next, here.origin);
    else destination.searchParams.delete("next");
  }
  if (destination.searchParams.get("login") === "1") {
    destination.searchParams.delete("login");
    if (destination.pathname === "/") destination.searchParams.delete("next");
  }
  return (
    localReturnPath(
      destination.pathname + destination.search + destination.hash,
      here.origin,
    ) ?? "/"
  );
}
