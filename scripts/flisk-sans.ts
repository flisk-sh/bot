// Flisk Sans is the one typeface of every Flisk site (flisk-sh/flisk-themes, docs/adr/0001): one shared stylesheet, no font file in this repo.
// The board page is written in run-my-agents with Geist, so sync-rma.ts runs it through this once, and the page the bot serves says Flisk Sans.
export const FLISK_SANS_LINK = '<link rel="stylesheet" href="https://flisk.si/assets/fonts/flisk-sans.css?v=1">';

export function fliskSansPage(page: string): string {
  const out = page
    .replace(/@font-face\{font-family:"Geist";[^}]*\}\n?/, '')
    .replace('--body:"Geist",system-ui', '--body:"Flisk Sans",system-ui')
    // Flisk Sans 400 draws a light cut: lift the grey text on the dark board so it stays readable.
    .replace('--muted:rgba(236,236,241,.55)', '--muted:rgba(236,236,241,.7)')
    .replace('*{box-sizing:border-box}', 'h1,h2,h3{font-weight:450;letter-spacing:-.016em}\n*{box-sizing:border-box}')
    .replace('<title>Run My Agents</title>', `<title>Run My Agents</title>${FLISK_SANS_LINK}`);
  if (out.includes('"Geist"') || !out.includes(FLISK_SANS_LINK)) throw new Error('flisk-sans: the board page did not match, check scripts/flisk-sans.ts');
  return out;
}
