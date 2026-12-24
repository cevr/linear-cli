// Loaded before the original's own modules (original.ts): its two production hosts become
// the offline fake, and any other host that is not the fake is refused, so the
// original can reach no real service.
const api = process.env.LINEAR_PARITY_ORIGIN;
const storage = process.env.LINEAR_PARITY_STORAGE_ORIGIN;
if (!api || !storage) throw new Error("the original runs only against the offline fake");

const hosts: Record<string, string> = {
  "https://api.linear.app": api,
  "https://uploads.linear.app": `${api}/uploads`,
};
const real = globalThis.fetch;

function offline(href: string): string {
  const url = new URL(href);
  if (url.origin === api || url.origin === storage) return href;
  const to = hosts[url.origin];
  if (!to) throw new TypeError(`offline: ${url.origin} is not the fake`);
  return to + url.pathname + url.search;
}

globalThis.fetch = Object.assign(
  (input: Parameters<typeof fetch>[0], init?: RequestInit) =>
    input instanceof Request
      ? real(new Request(offline(input.url), input), init)
      : real(offline(String(input)), init),
  { preconnect: real.preconnect },
);
