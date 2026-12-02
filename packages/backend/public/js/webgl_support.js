/**
 * WebGL capability probe (SPEC 0016, CA1). Pure & defensive — never throws.
 */

/**
 * Detect whether a WebGL rendering context can be created.
 * Pure & defensive: constructs a throwaway <canvas> and probes 'webgl' then
 * 'experimental-webgl'. NEVER throws — any error/absence yields false.
 * @param {Document} [doc=document] - injected for testability (jsdom mock).
 * @returns {boolean} true iff a non-null WebGL context object is obtained.
 */
export function isWebGLAvailable(doc = document) {
  try {
    const canvas = doc.createElement('canvas');
    if (!canvas) return false;
    const ctx = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    return Boolean(ctx);
  } catch {
    return false;
  }
}
