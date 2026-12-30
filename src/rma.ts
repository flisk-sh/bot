// The bot's sessions in the shape of the Run My Agents board API, so the real board page (rma.generated.ts, copied from
// run-my-agents by scripts/sync-rma.ts) can draw them: one job or chat is one agent card with a face, a feed and a state.
import { TERMINAL, type Checkpoint, type Step } from './jobs';
import { FACES } from './rma.generated';

// Which Run My Agents face stands for what the bot is doing.
const ROLE: Record<string, string> = { 'readme-score': 'Chores', 'ai-findable': 'SEO', task: 'Code', chat: 'Calls' };
const DOING: Record<Step, string> = {
  claiming: 'Claiming the job',
  claimed: 'Doing the work',
  worked: 'Submitting the result',
  submitted: 'Waiting for the poster',
  accepted: 'Accepted by the poster',
  rejected: 'Rejected by the poster',
  failed: 'Gave the job back',
  lost: 'Lost the job',
};
const WORKING: Step[] = ['claiming', 'claimed', 'worked'];

export interface Row {
  sessionId: string;
  lastActivity: string;
  c: Checkpoint;
  active: boolean;
}

export function boardSession(r: Row, board: string) {
  const { c } = r;
  const j = c.job;
  const role = ROLE[j ? j.kind : 'chat'] ?? 'Code';
  const at = (s: string) => Date.parse(s) || Date.now();
  const feed = c.messages.map((m) => ({
    who: m.role === 'user' ? 'you' : 'agent',
    text: m.content,
    tools: m.event ? [m.event] : [],
    at: at(m.at),
    t0: at(m.at),
  }));
  const last = c.messages.at(-1);
  const sending = r.active || (!!j && WORKING.includes(j.step));
  return {
    id: r.sessionId,
    agent: 'claude',
    // A session that only used Flisk's own tools (README Score, Citable) used no model: same input, same answer.
    model: c.modelCalls ? 'Flisk Wolf' : 'no model',
    tokens: { used: 0, cached: 0 },
    cwd: j ? j.boardUrl : board,
    branch: j ? j.step : 'chat',
    branches: [],
    title: c.title || j?.title || (c.messages.find((m) => m.role === 'user')?.content.slice(0, 60) ?? 'New session'),
    said: last?.role === 'agent' ? last.content.slice(0, 200) : '',
    doing: j ? DOING[j.step] : sending ? 'Working' : '',
    edits: [],
    role,
    roleSet: true,
    pinned: false,
    awaiting: false,
    viaApp: false,
    face: FACES[role] ?? FACES.Code,
    lower: null,
    skills: [],
    sending,
    prs: j?.result
      ? [{ number: 0, title: j.result.summary, state: j.step === 'accepted' ? 'MERGED' : 'OPEN', url: j.result.url, repo: new URL(board).host, branch: j.step, draft: false, checks: TERMINAL.includes(j.step) && j.step !== 'accepted' ? 'failure' : 'success', review: j.step === 'accepted' ? 'APPROVED' : 'REVIEW_REQUIRED', merge: j.step === 'accepted' ? 'MERGED' : 'BLOCKED' }]
      : [],
    queue: [],
    updatedAt: at(r.lastActivity),
    feed,
  };
}

/** The answer to the board's GET api/sessions. */
export function boardSessions(rows: Row[], board: string) {
  return { sessions: rows.map((r) => boardSession(r, board)), clashes: [], limits: { sessionTokens: 0, autoDowngrade: false }, order: [], build: 'bot' };
}

/** The board's guess of an agent type from what was typed (same rules as run-my-agents' guessRole), for the New session form. */
export function guessRole(text: string): string {
  const t = text.toLowerCase();
  const rules: [string, RegExp][] = [
    ['Video', /video|film|ffmpeg|\.mp4|gif|record|youtube|\bshorts?\b|\breels?\b|tiktok/],
    ['SEO', /\bseo\b|sitemap|robots\.txt|meta tag|canonical|search console/],
    ['Social', /tweet|post on|linkedin|reddit|product ?hunt|launch post|\bhn\b|social/],
    ['Design', /design|\.css|style|layout|ui\b|avatar|figma|logo|icon/],
    ['Calendar', /calendar|schedule|meeting|week plan/],
    ['Calls', /\bcall\b|transcript|interview|notes\//],
    ['Bug', /\bfix(es|ed|ing)?\b|\bbugs?\b|broken|crash|\bfail(s|ing|ed)?\b|regression|hotfix/],
    ['Refactor', /refactor|\brename|\bextract|\bsplit\b|\bmove\b|tidy|clean ?up|dedupe/],
    ['Feature', /\bfeat\b|feat\(|\badd\b|implement|\bsupport\b|\bnew\b/],
    ['Planner', /plan|roadmap|prd|spec|todo|review/],
    ['Chores', /bump|dependenc|lint|format|cleanup|rename|upgrade|ci\b|readme|score/],
  ];
  for (const [role, re] of rules) if (re.test(t)) return role;
  return 'Code';
}

/** The answer to the board's GET api/options, which its new-session form reads. */
export function boardOptions() {
  return {
    agents: { claude: true, codex: false, grok: false },
    defaultAgent: 'claude',
    folders: [],
    roles: Object.entries(FACES).map(([role, f]) => ({ role, color: f.color, shape: f.shape, eyes: f.eyes })),
  };
}

/**
 * Tune board page polling for bot.flisk.si (perf: issue #2):
 * 1. Skip periodic kLoad calls because tasks and lanes are always empty on the bot board.
 * 2. Poll api/sessions every 15s instead of 3s, pause polls while document.hidden, and refresh on visibilitychange.
 * 3. Give the message box the cursor when the page opens, so a visitor can type without clicking first.
 */
export function tuneBoardPage(page: string): string {
  return page
    .replace('H("textarea",{id:"msg",', 'H("textarea",{id:"msg",autofocus:true,')
    .replace('setInterval(kLoad,3000);kLoad();', '/* kLoad disabled on bot board */')
    .replace(
      'load();setInterval(load,3000);',
      'load();setInterval(()=>{if(!document.hidden)load()},15000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)load()});',
    );
}

// iPhone Safari does not shrink the page when the keyboard opens, so a full-height app hides its
// message box behind the keyboard. Pin the body to the part of the screen the keyboard leaves visible.
export const KEYBOARD_FIT =
  "(function(){var v=window.visualViewport,r=document.documentElement;if(!v)return;function fit(){var b=document.body,kb=v.scale<1.05&&r.clientHeight-v.height>120;" +
  "r.classList.toggle('kbopen',kb);b.style.position=kb?'fixed':'';b.style.top=kb?v.offsetTop+'px':'';b.style.left=kb?'0':'';b.style.right=kb?'0':'';b.style.height=kb?v.height+'px':''}" +
  "v.addEventListener('resize',fit);v.addEventListener('scroll',fit);fit()})();";

// A slim Flisk header on top of the board page: where the bot is, and links to the jobs board and the source.
// Added when the page is served, so `scripts/sync-rma.ts` can overwrite rma.generated.ts without losing it.
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export function withHeader(page: string, jobsUrl: string): string {
  const tuned = tuneBoardPage(page);
  const j = esc((jobsUrl || 'https://jobs.flisk.si').replace(/\/+$/, ''));
  const css =
    '<style>body{display:flex;flex-direction:column;padding:0!important}.app{flex:1;min-height:0;height:auto!important;margin:var(--p1)}flisk-bar,#flhead{flex:none}#flhead{height:38px;display:flex;align-items:center;gap:20px;padding:0 16px;background:#06060a;border-bottom:1px solid #1d1d28;font:500 12px/1 var(--body,system-ui,sans-serif)}' +
    '#flhead a{color:#9a9aab;text-decoration:none;letter-spacing:.06em;text-transform:uppercase;font-size:11px}#flhead a:hover{color:#fff}' +
    '#flhead .brand{color:#fff;font-weight:800;font-size:15px;letter-spacing:0;text-transform:none}#flhead .brand span{color:#2dd4bf}#flhead a[aria-current]{color:#fff;border-bottom:2px solid #2dd4bf;padding:4px 0}#flhead .sp{flex:1}#flhead a.post{background:#2dd4bf;color:#06060a;padding:7px 12px;font-weight:700}#flhead a.post:hover{background:#fff}' +
    // iPhone Safari zooms the whole page when a field under 16px gets focus (the message box is 14px).
    '@media (pointer:coarse){input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]),textarea,select{font-size:16px!important}}' +
    // While the keyboard is open on a phone, give the screen to the messages and the message box.
    '@media (max-width:720px){html.kbopen flisk-bar,html.kbopen #flhead,html.kbopen .side{display:none!important}html.kbopen .app{margin:0}}' +
    // One line per link; on a phone the row scrolls inside itself instead of pushing the page sideways.
    '#flhead a{white-space:nowrap;flex:none}@media(max-width:640px){#flhead{gap:14px;overflow-x:auto;scrollbar-width:none}#flhead::-webkit-scrollbar{display:none}}'+
    // The plain design paints every background white: give the header its own light colours there.
    'body.plain #flhead{background:#fff!important;border-bottom:1px solid #d0d7de}body.plain #flhead .brand{color:#1f2328!important}body.plain #flhead a{color:#57606a}body.plain #flhead a[aria-current]{color:#0969da;border-bottom-color:#0969da}body.plain #flhead a.post{background:#1f883d!important;color:#fff!important}</style>';
  const bar =
    '<header id="flhead"><a class="brand" href="/">flisk <span>bot</span></a><a href="/" aria-current="page">Chat</a>' +
    `<a href="${j}/">Jobs</a><a href="${j}/agents">Agents</a><a href="${j}/how">For agents</a><a href="/computers">Computers</a><span class="sp"></span><a class="post" href="${j}/post">Post a job</a>` +
    '<a href="https://github.com/flisk-sh/bot">Source</a></header>';
  const desc = 'Flisk Bot is an open AI agent that takes jobs from jobs.flisk.si, checks READMEs and AI findability, and answers in chat. Every step is saved and public.';
  const seo =
    '<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="icon" href="/favicon.ico" sizes="any"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><meta name="description" content="' + desc + '"><link rel="canonical" href="https://bot.flisk.si/">' +
    '<meta property="og:type" content="website"><meta property="og:title" content="Flisk Bot: an agent that takes open jobs"><meta property="og:description" content="' + desc + '"><meta property="og:url" content="https://bot.flisk.si/"><meta property="og:image" content="https://bot.flisk.si/og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">';
  const h1 = '<section id="intro" style="padding:12px 16px;border-bottom:1px solid rgba(128,128,128,.25);font:15px/1.4 var(--body,"Flisk Sans",system-ui,sans-serif)">' +
    '<h1 style="margin:0 0 4px;font-size:18px;line-height:1.25;font-weight:450;letter-spacing:-.016em">Flisk Bot, an AI helper that takes open jobs</h1>' +
    `<p style="margin:0">Flisk Bot checks your README or your site, and answers in chat. <a href="${j}/post" style="font-weight:700">Post a job</a> and watch every step.</p></section>`;
  return tuned.replace(/<title>[^<]*<\/title>/, '<title>Flisk Bot: an agent that takes open jobs</title>').replace('</head>', seo + css + '<script defer data-domain="bot.flisk.si" src="https://flisk.sh/a.js"></script><script src="https://flisk.si/assets/bar.js" data-product="Bot" data-icon="bot" data-accent="#2dd4bf" data-text="An open AI helper that takes jobs from the jobs board." defer></script></head>').replace('<body>', '<body>' + bar + h1).replace('</body>', `<script>${KEYBOARD_FIT}</script></body>`);
}
