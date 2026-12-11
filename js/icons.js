// Simple line icons for the topic cards, drawn for Branch (24×24, stroked in the current text color).
const PATHS = {
  anchor: '<circle cx="12" cy="5" r="2"/><path d="M12 7v14M7 11h10M4 14a8 8 0 0 0 16 0"/>',
  // Peace: an olive branch (Genesis 8:11), three leaves and one olive (ink 19.1%).
  olive: '<path d="M6 20C9.5 15.5 13 10.5 18.5 5"/><path d="M9 16.8c-2.8-.2-4.3-2.2-3.8-4.9 2.6.4 4.1 2.3 3.8 4.9z"/><path d="M13.2 11.2c-2.6-1-3.6-3.4-2.6-5.9 2.4 1 3.5 3.4 2.6 5.9z"/><path d="M14.6 9.6c2.4-1.6 4.8-1.4 6.3.6-2.3 1.5-4.7 1.4-6.3-.6z"/><circle cx="13.2" cy="16" r="1.4"/>',
  storm: '<path d="M6.5 16.5a4.5 4.5 0 0 1-.4-9 6 6 0 0 1 11.6 1.7 3.8 3.8 0 0 1-.2 7.3"/><path d="M12.5 13l-2.5 4h3l-2 4"/><path d="M7.5 18.8l-.8 1.8M16.8 18.8l-.8 1.8"/>',
  mountain: '<path d="M2 20.5l7-14 4.5 7 2.5-3.5 6 10.5z"/><path d="M7 10.5l2 1.8 2-1.8"/>',
  heart: '<path d="M12 20.5s-8.8-5-8.8-11.3A4.8 4.8 0 0 1 12 6.4a4.8 4.8 0 0 1 8.8 2.8c0 6.3-8.8 11.3-8.8 11.3z"/><path d="M6.6 9.6a2.6 2.6 0 0 1 2.2-2"/>',
  sun: '<circle cx="12" cy="12" r="4.6"/><path d="M12 1.8v2.8M12 19.4v2.8M4.8 4.8l2 2M17.2 17.2l2 2M1.8 12h2.8M19.4 12h2.8M4.8 19.2l2-2M17.2 6.8l2-2"/>',
  candle: '<rect x="8.5" y="10" width="7" height="10" rx="1"/><path d="M13.3 10v2.4"/><path d="M6 21h12"/><path d="M12 10V8.2"/><path d="M12 2.5c1.8 2 2.3 3.4 0 5.6-2.3-2.2-1.8-3.6 0-5.6z"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  book: '<path d="M12 6.5c-2-1.4-5-1.9-8.5-1.9v13c3.5 0 6.5.5 8.5 1.9 2-1.4 5-1.9 8.5-1.9v-13c-3.5 0-6.5.5-8.5 1.9z"/><path d="M12 6.5V19.5"/>',
  sprout: '<path d="M12 21v-9"/><path d="M12 12c0-4.4-3.3-6.6-7.7-6.6 0 4.4 3.3 6.6 7.7 6.6zM12 14.5c0-3.9 2.8-6.1 7.7-6.1 0 3.9-2.8 6.1-7.7 6.1z"/><path d="M6.5 21h11"/>',
  friends: '<circle cx="8.5" cy="8" r="3"/><circle cx="16" cy="9" r="2.5"/><path d="M3 20c0-3.5 2.5-6 5.5-6s5.5 2.5 5.5 6M14 14.5c.6-.3 1.3-.5 2-.5 2.8 0 5 2.2 5 5.5"/>',
  lily: '<path d="M12 14.5a5.5 5.5 0 0 1-5.5-5.5V4.5l2.8 2.4L12 3l2.7 3.9 2.8-2.4V9a5.5 5.5 0 0 1-5.5 5.5z"/><path d="M12 14.5V21"/><path d="M12 19.5c-2.8 0-5-1.6-5.6-4.3 2.8 0 5 1.6 5.6 4.3z"/>',
  // Forgiveness: a chunky outlined cross. The first-aid shape says healing; the raised crossbar
  // keeps it Christ's cross. Outline only, in the app's colours (not the protected red-on-white emblem).
  healcross: '<path d="M9.2 2.5h5.6v4.7h5.7v5.6h-5.7v8.7H9.2v-8.7H3.5V7.2h5.7z"/>',
  cup: '<path d="M6 3h12v3.5a6 6 0 0 1-12 0z"/><path d="M6.3 6h11.4"/><path d="M12 12.5V18M8 21c0-1.7 1.8-3 4-3s4 1.3 4 3z"/>',
  // Courage: a fortress tower, "The LORD is my rock, my fortress" (Psalm 18:2) (ink 20.8%).
  fortress: '<path d="M5.5 21V8.5H8v2h2.5v-2h3v2H16v-2h2.5V21z"/><path d="M10 21v-3.2a2 2 0 0 1 4 0V21"/>',
  hourglass: '<path d="M6 2.5h12M6 21.5h12"/><path d="M7.5 2.5v2.2c0 2.6 4.5 4.6 4.5 7.3s-4.5 4.7-4.5 7.3v2.2M16.5 2.5v2.2c0 2.6-4.5 4.6-4.5 7.3s4.5 4.7 4.5 7.3v2.2"/><path d="M10 19.3h4"/>',
  handheart: '<path d="M12 10.5s-4.5-2.6-4.5-5.6A2.4 2.4 0 0 1 12 3.6a2.4 2.4 0 0 1 4.5 1.3c0 3-4.5 5.6-4.5 5.6z"/><path d="M2.5 15.5H6l3 1.6h3.6a1.5 1.5 0 0 1 0 3H9.5"/><path d="M2.5 21H12l7-4.4a1.6 1.6 0 0 0-1.8-2.6l-4 2.3"/>',
  // Streak badge (not a topic): a small flame.
  flame: '<path d="M12 2.8c.9 3 4.7 4.8 4.7 9.4a4.7 4.7 0 0 1-9.4 0c0-2.1 1-3.6 2.1-4.7.2 1.7 1 2.6 2.1 3-.6-2.7-.3-5.5.5-7.7z"/>',
  crown:'<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 10H5z"/><circle cx="12" cy="14.5" r="1.2"/>',
};

// Lines are a fixed 1.75 screen pixels at every icon size (cards, large cards, strip chips, header),
// so a bigger icon never looks bolder. The .icon class in app.css turns on non-scaling strokes.
export const LINE_PX = 1.75;

export function icon(name, size = 32) {
  return `<svg class="icon" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor"
    stroke-width="${LINE_PX}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] ?? PATHS.heart}</svg>`;
}
