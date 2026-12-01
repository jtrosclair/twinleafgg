import { simulatorStaticBundle } from './simulator-static';
import { nativePuzzleSessionId, PuzzleLoadRequest } from './webview-bridge.service';

const VERSION = /^\d{1,9}(?:\.\d{1,9}){0,3}$/;
const SESSION_ID = /^[A-Za-z0-9_-]{1,96}$/;

function storePlatform(window: Window, platform: string | null): string | null {
  if (platform === 'ios' || platform === 'android') { return platform; }
  const webkit = (window as Window & { webkit?: { messageHandlers?: { ReactNativeWebView?: unknown } } }).webkit;
  if (webkit?.messageHandlers?.ReactNativeWebView) { return 'ios'; }
  // Legacy PrizeMap WebViews on both platforms can report an iPhone user agent.
  if (/^Linux\b/i.test(window.navigator.platform) || /\bAndroid\b/i.test(window.navigator.userAgent)) {
    return 'android';
  }
  if (/^(iPhone|iPad|iPod)/i.test(window.navigator.platform)) { return 'ios'; }
  return null;
}

export function showNativeAppUpdate(window: Window): boolean {
  const bridge = window.ReactNativeWebView;
  if (typeof bridge?.postMessage !== 'function') { return false; }

  const params = new URLSearchParams(window.location.search);
  if (VERSION.test(params.get('appVersion') ?? '')) { return false; }

  const notice = window.document.getElementById('native-app-update');
  // Require a replacement only on platforms where it is publicly available.
  const platform = storePlatform(window, params.get('appPlatform'));
  if (!notice || platform !== 'ios') { return false; }
  notice.querySelectorAll<HTMLElement>('[data-app-store]').forEach(link => {
    link.hidden = link.dataset.appStore !== platform;
  });
  const logo = notice.querySelector<HTMLImageElement>('.native-app-update-logo');
  const bundledLogo = simulatorStaticBundle()?.urls['assets/prizemap-glass-white.svg'];
  if (logo && bundledLogo) { logo.src = bundledLogo; }
  notice.hidden = false;
  window.document.title = 'Update PrizeMap';

  const send = (type: string, sessionId?: string, fields = {}) =>
    bridge.postMessage(JSON.stringify({ type, sessionId, ...fields }));
  // Shared WebViews in older builds stay hidden until both messages arrive.
  // Their history logic ignores a state with a pending prompt. This only
  // reveals the notice and never creates a game or reports a result.
  const stateData = window.btoa(JSON.stringify([null, { prompts: [{}] }]));
  const ready = (sessionId?: string) => send('StateUpdate', sessionId, { data: { stateData } });
  const acknowledge = (sessionId: string) => {
    ready(sessionId);
    send('PrizeMapPuzzleLoaded', sessionId, { ok: true });
  };
  let sessionId = nativePuzzleSessionId(window);
  window.PrizeMapSimulator = {
    reset() {
      send('UndoDetected', sessionId);
      ready(sessionId);
    },
    ...(sessionId ? {
      loadPuzzle(request: PuzzleLoadRequest) {
        if (typeof request?.sessionId !== 'string' || !SESSION_ID.test(request.sessionId)) { return; }
        sessionId = request.sessionId;
        acknowledge(sessionId);
      }
    } : {})
  };
  if (sessionId) { acknowledge(sessionId); }
  else { ready(); }
  return true;
}
