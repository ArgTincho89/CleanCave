// Generates every PWA icon and iOS splash screen from the brand mark
// (public/brand/logo-mark.svg), so the installed app always matches the logo.
//
//   node scripts/generate-icons.js
//
// App icons and splash screens sit on the brand's dark ink, the same colour
// as the top of the login screen, so launching the app flows into it.
const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const PUBLIC = path.join(__dirname, '..', 'public');
const MARK = fs.readFileSync(path.join(PUBLIC, 'brand', 'logo-mark.svg'), 'utf8');
const INK = '#14204A';

// The mark's house is ink; on the dark background it becomes white.
const onDark = MARK.replace('fill="#14204A"', 'fill="#FFFFFF"');
// Notification badge: a flat white silhouette (Android only uses the alpha).
const silhouette = MARK.replace(/#[0-9A-Fa-f]{6}/g, '#FFFFFF').replace(/ opacity="[^"]*"/g, '');

async function renderMark(svg, px) {
  return sharp(Buffer.from(svg), { density: Math.max(72, Math.ceil((72 * px) / 64)) })
    .resize(px, px)
    .png()
    .toBuffer();
}

async function icon(file, size, { svg = onDark, scale, background = INK }) {
  const markPx = Math.round(size * scale);
  const base = background
    ? { width: size, height: size, channels: 4, background }
    : { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } };
  await sharp({ create: base })
    .composite([{ input: await renderMark(svg, markPx), gravity: 'center' }])
    .png()
    .toFile(path.join(PUBLIC, file));
  console.log(`Generated ${file} (${size}x${size})`);
}

// iPhone portrait screens: device px and the css size used in the media query.
const SPLASHES = [
  { w: 750, h: 1334, cw: 375, ch: 667, dpr: 2 },
  { w: 828, h: 1792, cw: 414, ch: 896, dpr: 2 },
  { w: 1125, h: 2436, cw: 375, ch: 812, dpr: 3 },
  { w: 1242, h: 2688, cw: 414, ch: 896, dpr: 3 },
  { w: 1170, h: 2532, cw: 390, ch: 844, dpr: 3 },
  { w: 1179, h: 2556, cw: 393, ch: 852, dpr: 3 },
  { w: 1206, h: 2622, cw: 402, ch: 874, dpr: 3 },
  { w: 1284, h: 2778, cw: 428, ch: 926, dpr: 3 },
  { w: 1290, h: 2796, cw: 430, ch: 932, dpr: 3 },
  { w: 1320, h: 2868, cw: 440, ch: 956, dpr: 3 }
];

async function splash({ w, h }) {
  const markPx = Math.round(w * 0.34);
  const file = `splash/apple-splash-${w}x${h}.png`;
  await sharp({ create: { width: w, height: h, channels: 4, background: INK } })
    .composite([{ input: await renderMark(onDark, markPx), left: Math.round((w - markPx) / 2), top: Math.round(h * 0.46 - markPx / 2) }])
    .png({ compressionLevel: 9 })
    .toFile(path.join(PUBLIC, file));
  console.log(`Generated ${file}`);
}

async function main() {
  // "any" icons: launchers that do not mask get a full-bleed dark square.
  await icon('icon-192.png', 192, { scale: 0.74 });
  await icon('icon-512.png', 512, { scale: 0.74 });
  // Maskable icons: the whole ring stays inside the 80% safe zone.
  await icon('icon-maskable-192.png', 192, { scale: 0.62 });
  await icon('icon-maskable-512.png', 512, { scale: 0.62 });
  // iOS home screen icon (iOS rounds the corners itself).
  await icon('apple-touch-icon.png', 180, { scale: 0.72 });
  // Browser tab and notification badge.
  await icon('favicon.png', 48, { svg: MARK, scale: 1, background: null });
  await icon('badge.png', 96, { svg: silhouette, scale: 0.92, background: null });

  fs.mkdirSync(path.join(PUBLIC, 'splash'), { recursive: true });
  for (const s of SPLASHES) await splash(s);

  // Print the <link> tags for index.html.
  console.log('\n' + SPLASHES.map(s =>
    `<link rel="apple-touch-startup-image" href="/splash/apple-splash-${s.w}x${s.h}.png" media="(device-width: ${s.cw}px) and (device-height: ${s.ch}px) and (-webkit-device-pixel-ratio: ${s.dpr}) and (orientation: portrait)">`
  ).join('\n'));
}

main().catch(err => { console.error(err); process.exit(1); });
