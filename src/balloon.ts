/** Inline SVG for the hot air balloon. Original art, drawn for Updraft. */
export const balloonSvg = `
<svg viewBox="0 0 120 170" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <clipPath id="envelope">
      <path d="M60 4 C24 4 6 30 6 58 C6 86 30 104 46 118 L74 118 C90 104 114 86 114 58 C114 30 96 4 60 4 Z" />
    </clipPath>
  </defs>
  <g clip-path="url(#envelope)">
    <rect x="0" y="0" width="120" height="120" fill="#ef6f6c" />
    <rect x="22" y="0" width="16" height="120" fill="#f7b267" />
    <rect x="52" y="0" width="16" height="120" fill="#fff3e0" />
    <rect x="82" y="0" width="16" height="120" fill="#f7b267" />
    <rect x="0" y="92" width="120" height="8" fill="#5b8e7d" opacity="0.85" />
  </g>
  <path d="M60 4 C24 4 6 30 6 58 C6 86 30 104 46 118 L74 118 C90 104 114 86 114 58 C114 30 96 4 60 4 Z"
        fill="none" stroke="#3d2c2e" stroke-width="3" />
  <line x1="47" y1="118" x2="50" y2="146" stroke="#3d2c2e" stroke-width="2" />
  <line x1="73" y1="118" x2="70" y2="146" stroke="#3d2c2e" stroke-width="2" />
  <rect x="46" y="144" width="28" height="20" rx="4" fill="#a0673c" stroke="#3d2c2e" stroke-width="3" />
  <line x1="46" y1="152" x2="74" y2="152" stroke="#3d2c2e" stroke-width="1.5" />
</svg>`;
