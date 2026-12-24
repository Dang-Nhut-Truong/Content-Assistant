// Runs on the Finnish Content Assistant web app (localhost only). It tells the app the extension
// is installed and passes "start collection" requests from the app page to the background worker.
(() => {
  if (window.__fcaBridge) return; // may be injected twice (manifest + on install)
  window.__fcaBridge = true;
  const VERSION = chrome.runtime.getManifest().version;

  const announce = () => {
    document.documentElement.dataset.fcaCollector = VERSION;
    window.postMessage({ source: 'fca-collector', type: 'ready', version: VERSION }, window.location.origin);
  };

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || msg.source !== 'fca-app') return;

    if (msg.type === 'ping') return announce();

    if (msg.type === 'start-video' && msg.run) {
      chrome.runtime.sendMessage({ type: 'start-video', run: msg.run }, (reply) => {
        const error = chrome.runtime.lastError?.message || reply?.error;
        window.postMessage(
          { source: 'fca-collector', type: error ? 'video-start-failed' : 'video-started', runId: msg.run.runId, error },
          window.location.origin,
        );
      });
      return;
    }

    if (msg.type === 'fill-meta' && (msg.job || msg.jobs)) {
      chrome.runtime.sendMessage({ type: 'fill-meta', jobs: msg.jobs || [msg.job] }, (reply) => {
        const error = chrome.runtime.lastError?.message || reply?.error;
        window.postMessage({ source: 'fca-collector', type: error ? 'fill-meta-failed' : 'fill-meta-started', requestId: msg.requestId, error }, window.location.origin);
      });
      return;
    }

    if (msg.type === 'start' && msg.job) {
      chrome.runtime.sendMessage({ type: 'start', job: msg.job }, (reply) => {
        const error = chrome.runtime.lastError?.message || reply?.error;
        window.postMessage(
          { source: 'fca-collector', type: error ? 'start-failed' : 'started', jobId: msg.job.jobId, error },
          window.location.origin,
        );
      });
    }
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', announce, { once: true });
  else announce();
})();
