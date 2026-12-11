// Share a verse as an image card (best for WhatsApp, Instagram, Facebook), falling back to text.
// Returns 'shared', 'saved', 'copied', 'cancelled' or 'failed' so the caller can show a message.

const W = 1080, H = 1350;              // 4:5 portrait, works well on most social apps
const PAD = 110;
const COLORS = { bg: '#1c1a17', text: '#f1ece3', muted: '#a39b8e', accent: '#e0a458', leaf: '#8fb36a' };
const SERIF = 'Georgia, "Iowan Old Style", "Times New Roman", serif';
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

// Split text into lines that fit maxWidth at the current ctx.font.
function wrap(ctx, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function drawCard(text, ref) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);

  // Small leaf mark at the top (echoes the app icon).
  ctx.fillStyle = COLORS.leaf;
  ctx.beginPath();
  ctx.moveTo(PAD, 150);
  ctx.bezierCurveTo(PAD + 20, 100, PAD + 70, 90, PAD + 100, 96);
  ctx.bezierCurveTo(PAD + 90, 140, PAD + 45, 162, PAD, 150);
  ctx.fill();

  // Largest font size (72 → 34 px) at which the verse fits in the space available.
  const maxTextHeight = H - 2 * PAD - 260;
  const quoted = `“${text.replace(/^[“"]|[”"]$/g, '')}”`;
  let size = 72, lines;
  for (; ; size -= 2) {
    ctx.font = `${size}px ${SERIF}`;
    lines = wrap(ctx, quoted, W - 2 * PAD);
    if (lines.length * size * 1.4 <= maxTextHeight || size === 34) break;
  }
  // A long passage (shared from a topic card) may not fit even at 34 px: show what fits, ending in "…".
  const maxLines = Math.floor(maxTextHeight / (size * 1.4));
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    const last = lines[maxLines - 1];
    // Drop the last (possibly cut) word, unless it is the only word on the line.
    const kept = last.includes(' ') ? last.replace(/[\s,;:.]*\S*$/, '') : last;
    lines[maxLines - 1] = `${kept}…”`;
  }

  const lineHeight = size * 1.4;
  let y = (H - lines.length * lineHeight) / 2;
  ctx.fillStyle = COLORS.text;
  ctx.textBaseline = 'top';
  for (const l of lines) {
    ctx.fillText(l, PAD, y);
    y += lineHeight;
  }

  ctx.fillStyle = COLORS.accent;
  ctx.fillRect(PAD, y + 30, 60, 5);
  ctx.font = `600 40px ${SANS}`;
  ctx.fillText(ref, PAD, y + 60);

  ctx.fillStyle = COLORS.muted;
  ctx.font = `32px ${SANS}`;
  ctx.fillText('Branch · Berean Standard Bible', PAD, H - PAD);
  return canvas;
}

// Built synchronously on purpose: iPhone Safari only allows navigator.share() straight after a tap,
// and waiting for the async canvas.toBlob() can use up that permission.
function toBlob(canvas) {
  const bytes = atob(canvas.toDataURL('image/png').split(',')[1]);
  const arr = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
  return new Blob([arr], { type: 'image/png' });
}
const fileName = (ref) => `${ref.replace(/[^a-z0-9]+/gi, '-').replace(/-$/, '')}.png`;

export async function shareVerse(text, ref) {
  const body = `“${text}”\n— ${ref} (BSB)`;

  // 1. Image card through the phone's share sheet (most Android and iPhone browsers).
  try {
    const blob = toBlob(drawCard(text, ref));
    const file = new File([blob], fileName(ref), { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text: body });
      return 'shared';
    }
    // 2. No file sharing (e.g. desktop browsers): save the image instead.
    if (!navigator.share) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      return 'saved';
    }
  } catch (e) {
    if (e.name === 'AbortError') return 'cancelled';
  }

  // 3. Text through the share sheet, or copied to the clipboard.
  if (navigator.share) {
    try {
      await navigator.share({ text: body });
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    await navigator.clipboard.writeText(body);
    return 'copied';
  } catch {
    return 'failed';
  }
}
