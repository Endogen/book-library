/*
 * Codex's service worker. Its one job is the share target: an installed Codex receives pictures shared from other apps
 * (public/share-target.js). Registered for the share URL alone (scope `/share-target`, where no page lives; see
 * src/features/add/photo/share-worker.tsx), so it controls no page and caches nothing. The GitHub Pages demo
 * has its own worker (demo/sw.js), which imports the same share target.
 */
importScripts("share-target.js")

self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))
