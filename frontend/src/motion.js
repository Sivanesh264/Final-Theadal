// THEADAL interaction motion: search-light on cards, scroll reveal, count-up numbers.
// Works from class names, so pages need no changes. It never leaves content hidden.

const CARDS = '.job-card, .recommendation-card, .stat-card, .panel-section, .side-card, .form-card, .settings-card, .calendar-card, .notification-row, .featured-job-card, .reference-preview-card, .reference-interview-card, .reference-assistant-card, .reference-feature-grid article, .employer-content section';
const REVEAL = '.job-card, .recommendation-card, .panel-section, .side-card, .form-card, .settings-card, .calendar-card, .notification-row';
const NUMBERS = '.stat-card > strong, .employer-content [class*="stat"] strong';

export function startMotion() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};

  // 1. a soft light that follows the pointer over a card
  const onMove = event => {
    const card = event.target.closest?.(CARDS);
    if (!card) return;
    const box = card.getBoundingClientRect();
    card.classList.add('has-searchlight');
    card.style.setProperty('--mx', `${event.clientX - box.left}px`);
    card.style.setProperty('--my', `${event.clientY - box.top}px`);
  };
  document.addEventListener('pointermove', onMove, { passive: true });

  // 2. cards rise into place the first time they are scrolled into view
  const seen = new WeakSet();
  const viewer = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    let order = 0;
    entries.forEach(({ isIntersecting, target }) => {
      if (!isIntersecting) return;
      viewer.unobserve(target);
      target.animate?.(
        [{ opacity: 0, translate: '0 24px' }, { opacity: 1, translate: '0 0' }],
        { duration: 650, delay: Math.min(order++, 5) * 80, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' },
      );
    });
  }, { threshold: .08 }) : null;

  // 3. real numbers count up; stops at once if the app updates the value
  const counted = new WeakSet();
  const countUp = element => {
    const node = element.firstChild;
    const match = node?.nodeType === 3 && /^(\d+)(.*)$/.exec(node.nodeValue);
    if (!match || Number(match[1]) < 2) return;
    counted.add(element);
    const [full, digits, suffix] = match;
    let written = full, start = 0;
    const step = now => {
      if (node.nodeValue !== written) return;
      start ||= now;
      const k = Math.min((now - start) / 900, 1);
      written = k === 1 ? full : `${Math.round(Number(digits) * (1 - (1 - k) ** 3))}${suffix}`;
      node.nodeValue = written;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  let queued = 0;
  const scan = () => {
    queued = 0;
    document.querySelectorAll(REVEAL).forEach(element => {
      if (viewer && !seen.has(element)) { seen.add(element); viewer.observe(element); }
    });
    document.querySelectorAll(NUMBERS).forEach(element => { if (!counted.has(element)) countUp(element); });
  };
  const watcher = new MutationObserver(() => { queued ||= requestAnimationFrame(scan); });
  watcher.observe(document.body, { childList: true, subtree: true, characterData: true });
  scan();

  return () => {
    document.removeEventListener('pointermove', onMove);
    cancelAnimationFrame(queued);
    watcher.disconnect();
    viewer?.disconnect();
  };
}
