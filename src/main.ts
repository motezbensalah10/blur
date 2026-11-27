import './ui/styles.css';
import './ui/login.css';

function showFatalError(error: unknown): void {
  const element = document.getElementById('fatal-error');
  const message = error instanceof Error ? error.message : String(error);

  document.getElementById('loading')?.remove();

  if (element) {
    element.hidden = false;
    element.textContent = `TazBlur failed to start:\n${message}\n\nOpen the browser console (F12) for details.`;
  }
  console.error('[TazBlur]', error);
}

async function bootstrap(): Promise<void> {
  const container = document.getElementById('app');
  if (!container) throw new Error('Missing #app container in index.html');

  const { App } = await import('./app/App');
  const app = new App(container);
  await app.init();
  document.getElementById('loading')?.remove();
}

window.addEventListener('error', (event) => {
  showFatalError(event.error ?? event.message);
});
window.addEventListener('unhandledrejection', (event) => {
  showFatalError(event.reason);
});

void bootstrap().catch(showFatalError);
