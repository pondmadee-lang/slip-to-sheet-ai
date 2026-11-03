// Node 22 and Cloudflare workerd provide the standard constructor natively.
if (typeof globalThis.DOMException !== 'function') {
  throw new Error('This application requires a runtime with native DOMException');
}
module.exports = globalThis.DOMException;
