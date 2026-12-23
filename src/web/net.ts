// The web app's only network call (besides the service worker, which has its own fetch handler): the
// app's own files (fonts, samples) and, in a build that names a shop, the Pro key check and download. The app runs in a browser, not in
// Obsidian, where `requestUrl` does not exist, so `fetch` is the right call. The directory scan reads
// src/web/ as plugin code and reports it; keeping it here makes that one place, with this reason.

export const webFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => fetch(input, init);
