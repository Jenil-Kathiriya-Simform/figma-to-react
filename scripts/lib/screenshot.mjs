// Downloads a screenshot from the short-lived URL a design-source tool returns.
// HTTPS only, image content types only, size-capped, written atomically.
// TLS verification is never disabled; behind a TLS-intercepting proxy set
// NODE_EXTRA_CA_CERTS (see the README).
import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 30 * 1024 * 1024;

/** First https URL in the text, preferring one that looks like an image. */
export function findScreenshotUrl(text) {
  const urls = [...String(text).matchAll(/https:\/\/[^\s"'<>()`\]]+/g)].map((m) => m[0].replace(/[.,;]+$/, ''));
  if (!urls.length) return null;
  return urls.find((u) => /\.(png|jpe?g|webp)(\?|$)|\/(images?|screenshots?|renders?|assets?)\//i.test(u)) ?? urls[0];
}

export async function downloadScreenshot(url, target, { timeoutMs = 20_000, fetchImpl = fetch } = {}) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, error: 'Invalid URL' };
  }
  if (parsed.protocol !== 'https:') return { ok: false, error: 'Only https URLs are downloaded' };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(parsed, { signal: controller.signal, redirect: 'follow' });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const type = res.headers.get('content-type') ?? '';
    if (!/^image\//i.test(type)) return { ok: false, error: `Not an image (content-type "${type}")` };
    const declared = Number(res.headers.get('content-length') ?? 0);
    if (declared > MAX_BYTES) return { ok: false, error: 'Image is too large' };
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) return { ok: false, error: 'Image is too large' };
    if (!buf.length) return { ok: false, error: 'Empty response' };
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, target);
    return { ok: true, bytes: buf.length, contentType: type };
  } catch (err) {
    const code = err?.cause?.code ?? err?.code;
    if (err?.name === 'AbortError') return { ok: false, error: `Timed out after ${timeoutMs} ms` };
    if (code && /CERT|SELF_SIGNED|UNABLE_TO/.test(code)) {
      return { ok: false, error: `TLS certificate error (${code}). Set NODE_EXTRA_CA_CERTS to your company root CA; see the README.` };
    }
    return { ok: false, error: `${code ? `${code}: ` : ''}${err?.message ?? String(err)}` };
  } finally {
    clearTimeout(timer);
  }
}
