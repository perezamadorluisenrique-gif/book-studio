// Moving the web app to a new address. The browser keeps books per address, so the old address stays up and
// hands them over: it opens the new one in a tab and sends the copy of all books to it (postMessage, checked
// against the exact address on both sides; nothing goes through a server). The build writes move.json;
// until a move is configured it is empty and none of this shows.

export interface MoveConfig {
  /** Set on the old address: where the app lives now. */
  to?: string;
  /** Set on the new address: the old one, the only page books are accepted from. */
  from?: string;
}

const READY = "bs-ready";
const LIBRARY = "bs-library";
const DONE = "bs-done";
const FAILED = "bs-failed";

export async function readMoveConfig(fetcher: (url: URL) => Promise<Response>, base: string): Promise<MoveConfig> {
  try {
    const res = await fetcher(new URL("move.json", base));
    return res.ok ? ((await res.json()) as MoveConfig) : {};
  } catch {
    return {};
  }
}

/** Old address: open the new one and give it the books. Call from a click. Resolves with the number added. */
export function sendBooks(to: string, copy: () => Promise<Uint8Array>): Promise<number> {
  const target = new URL(to);
  target.searchParams.set("receive", "1");
  const tab = window.open(target.href, "_blank");
  if (!tab) return Promise.reject(new Error("blocked"));
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => finish(() => reject(new Error("timeout"))), 120_000);
    const finish = (then: () => void) => {
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      then();
    };
    const onMessage = (e: MessageEvent<{ type?: string; added?: number }>) => {
      if (e.origin !== target.origin || e.source !== tab) return;
      if (e.data?.type === READY) void copy().then((bytes) => tab.postMessage({ type: LIBRARY, bytes }, target.origin), (err: Error) => finish(() => reject(err)));
      else if (e.data?.type === FAILED) finish(() => reject(new Error("failed")));
      else if (e.data?.type === DONE) finish(() => resolve(e.data.added ?? 0));
    };
    window.addEventListener("message", onMessage);
  });
}

/** New address: if the old one opened this tab, ask for the books and take them. */
export function receiveBooks(from: string, take: (bytes: Uint8Array) => Promise<number>): void {
  const opener = window.opener as Window | null;
  if (!opener) return;
  const origin = new URL(from).origin;
  const onMessage = (e: MessageEvent<{ type?: string; bytes?: Uint8Array }>) => {
    if (e.origin !== origin || e.source !== opener || e.data?.type !== LIBRARY || !e.data.bytes) return;
    window.removeEventListener("message", onMessage);
    void take(e.data.bytes).then(
      (added) => opener.postMessage({ type: DONE, added }, origin),
      () => opener.postMessage({ type: FAILED }, origin),
    );
  };
  window.addEventListener("message", onMessage);
  opener.postMessage({ type: READY }, origin);
}
