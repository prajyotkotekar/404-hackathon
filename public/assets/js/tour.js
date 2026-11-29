// A short guided tour: one small popover at a time, pointing at one thing, with Back / Next / Skip.
// On a first visit it only offers the tour (take it, or explore alone). The Guide button runs it any time.
const $ = (s) => document.querySelector(s);
const KEY = 'orix404.tour';
const remember = () => { try { localStorage.setItem(KEY, '1'); } catch { /* private mode */ } };
const seen = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

// Steps come from the host page: { el, title, text, inBox }. inBox: the target sits inside the game box,
// so the start card steps aside while we point at it. t(key, vars) supplies the button words.
export function initTour({ steps: STEPS, t, offer = true }) {
  const rm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ring = document.createElement('div');
  ring.className = 'tour-ring'; ring.hidden = true; ring.setAttribute('aria-hidden', 'true');
  const pop = document.createElement('div');
  pop.className = 'tour-pop'; pop.hidden = true;
  pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-labelledby', 'tour-title'); pop.setAttribute('aria-describedby', 'tour-text');
  pop.innerHTML = `
    <i class="tour-arrow" aria-hidden="true"></i>
    <p class="tour-label" id="tour-label"></p>
    <p class="tour-title" id="tour-title"></p>
    <p class="tour-text" id="tour-text"></p>
    <div class="tour-actions">
      <button type="button" class="tour-skip" id="tour-skip"></button>
      <span class="tour-gap"></span>
      <button type="button" class="tour-btn ghost" id="tour-back"></button>
      <button type="button" class="tour-btn" id="tour-next"></button>
    </div>`;
  document.body.append(ring, pop);
  const guideBtn = $('#guide-btn');
  let step = -1, mode = 'off', target = null, returnFocus = null;

  function place() {
    if (pop.hidden || !target) return;
    const r = target.getBoundingClientRect();
    const pad = 6;
    Object.assign(ring.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
    const pw = pop.offsetWidth, ph = pop.offsetHeight, gap = 14, vw = innerWidth, vh = innerHeight;
    // Below the target if it fits, else above; a target bigger than the screen (the box on a phone) gets it inside, at its top.
    let below = r.bottom + gap + ph < vh - 8, top;
    if (below) top = r.bottom + gap;
    else if (r.top - gap - ph > 8) top = r.top - gap - ph;
    else { top = Math.max(8, r.top + 12); below = true; }
    const left = Math.min(Math.max(12, r.left + r.width / 2 - pw / 2), vw - pw - 12);
    Object.assign(pop.style, { left: left + 'px', top: top + 'px' });
    pop.dataset.side = below ? 'below' : 'above';
    const ax = Math.min(Math.max(14, r.left + r.width / 2 - left), pw - 14);
    pop.style.setProperty('--ax', ax + 'px');
  }

