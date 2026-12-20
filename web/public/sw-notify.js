// مقعد — الضغط على إشعار يفتح التطبيق على الصفحة المعنية
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const route = (event.notification.data && event.notification.data.route) || '';
  const url = new URL('./' + (route ? '#' + route : ''), self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if (c.url.indexOf(self.registration.scope) === 0) {
        c.postMessage({ type: 'maqad-go', route });
        return c.focus();
      }
    }
    return self.clients.openWindow(url);
  }));
});
