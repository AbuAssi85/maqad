import { h, render } from 'preact';
import '@fontsource/ibm-plex-sans-arabic/arabic-400.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-500.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-600.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-700.css';
import '@fontsource/ibm-plex-sans-arabic/latin-400.css';
import '@fontsource/ibm-plex-sans-arabic/latin-700.css';
import './styles.css';
import { App } from './ui/app';
import { loadLocal, startAutoSync } from './lib/store';
import { startAlerts } from './lib/alerts';

render(<App />, document.getElementById('app'));
loadLocal().then(() => { startAutoSync(); startAlerts(); });

// العمل بدون إنترنت: تسجيل عامل الخدمة (يُتجاهل حيث لا يُسمح)
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  import('virtual:pwa-register').then(({ registerSW }) => {
    try { registerSW({ immediate: true }); } catch { /* غير مسموح في هذا المكان */ }
  }).catch(() => {});
}
