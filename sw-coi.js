// Retired. This helper used to make the page "cross-origin isolated" for a multi-core radio voice, but the voice
// runs on one core everywhere now, and the isolated mode is the one thing that differs between the first visit
// (worked in Chrome) and every later visit (Chrome reset the 3D). It now removes itself and reloads open pages once.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url);
})()));
