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

  function show(el, { label, title, text, next, back, skip }) {
    target = el;
    $('#tour-label').textContent = label;
    $('#tour-title').textContent = title;
    $('#tour-text').textContent = text;
    $('#tour-next').textContent = next;
    $('#tour-back').hidden = !back;
    $('#tour-back').textContent = t('tour.back');
    $('#tour-skip').textContent = skip;
    pop.hidden = false; ring.hidden = mode === 'offer';
    pop.classList.toggle('offer', mode === 'offer');
    pop.classList.remove('in'); void pop.offsetWidth; pop.classList.add('in');
    place();
    $('#tour-next').focus({ preventScroll: true });
  }

  function go(i) {
    step = i;
    const s = STEPS()[i], n = STEPS().length;
    document.body.classList.toggle('tour-box', !!s.inBox);
    const el = $(s.el);
    el.scrollIntoView({ block: 'center', behavior: rm() ? 'auto' : 'smooth' });
    // Wait for the scroll to settle before pointing.
    setTimeout(() => show(el, {
      label: t('tour.step', { i: i + 1, n }), title: s.title, text: s.text,
      next: i === n - 1 ? t('tour.done') : t('tour.next'), back: i > 0, skip: t('tour.skip'),
    }), rm() ? 0 : 380);
  }

  function start() {
    returnFocus = document.activeElement;
    mode = 'tour'; remember(); go(0);
  }
  function close() {
    mode = 'off'; step = -1; target = null;
    pop.hidden = true; ring.hidden = true;
    document.body.classList.remove('tour-box');
    (returnFocus && document.contains(returnFocus) ? returnFocus : guideBtn)?.focus({ preventScroll: true });
  }
  function offerTour() {
    returnFocus = document.activeElement;
    mode = 'offer';
    show(guideBtn, { label: t('tour.offerLabel'), title: t('tour.offerTitle'), text: t('tour.offerText'), next: t('tour.take'), back: false, skip: t('tour.alone') });
  }

  $('#tour-next').addEventListener('click', () => {
    if (mode === 'offer') { mode = 'tour'; remember(); go(0); return; }
    if (step < STEPS().length - 1) go(step + 1); else close();
  });
  $('#tour-back').addEventListener('click', () => { if (step > 0) go(step - 1); });
  $('#tour-skip').addEventListener('click', () => { remember(); close(); });
  guideBtn.addEventListener('click', () => (mode === 'tour' ? close() : start()));
  pop.addEventListener('keydown', (e) => {
    e.stopPropagation(); // arrows here drive the tour, not the player
    if (e.key === 'Escape') { remember(); close(); }
    else if (e.key === 'ArrowRight' && mode === 'tour') $('#tour-next').click();
    else if (e.key === 'ArrowLeft' && mode === 'tour' && step > 0) go(step - 1);
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { remember(); close(); } });
  addEventListener('resize', place);
  addEventListener('scroll', place, { passive: true });

  return {
    start, close,
    // Offer the tour once per browser; the host calls this when the page is ready to be looked at.
    offerOnce() { if (offer && !seen()) offerTour(); },
    get open() { return !pop.hidden; },
  };
}
