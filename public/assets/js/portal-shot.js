// Worker: draws the portal's frame at the hand-off moment and returns it as a JPEG data URL, so the next page can
// cover its first paint with exactly what was on screen. Off the main thread, so the portal never drops a frame for
// it (reading the visible canvas back on the way out cost ~100 ms and held up the swap).
import { render } from './portal.js';

self.onmessage = async ({ data: { t, w, h, look } }) => {
  try {
    const c = new OffscreenCanvas(w, h);
    render(c.getContext('2d'), t, { ...look, W: w, H: h });
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
    self.postMessage({ t, img: new FileReaderSync().readAsDataURL(blob) });
  } catch {
    self.postMessage(null);
  }
};
