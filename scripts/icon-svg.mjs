// The De Munnik app icon, shared by make-icons.mjs (PWA) and make-android-icons.mjs (APK).

export const BACKGROUND = '#14161a';

/** The three shapes on a 512×512 grid: melody bar, second-voice bar, pitch line. */
export const GLYPH = `<rect x="70" y="150" width="250" height="64" rx="32" fill="#7c8594"/>
<rect x="190" y="290" width="250" height="64" rx="32" fill="#f5a524"/>
<path d="M70 380 C 170 380, 200 322, 270 322 S 390 322, 442 322" fill="none" stroke="#38d6f5" stroke-width="30" stroke-linecap="round"/>`;

/** The full icon on its background; `pad` shrinks the glyph (maskable and touch icons). */
export const iconSvg = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<rect width="512" height="512" fill="${BACKGROUND}"/>
<g transform="translate(${pad} ${pad}) scale(${(512 - 2 * pad) / 512})">
${GLYPH}
</g></svg>`;
