// The Flisk agents that have a mailbox (ADR 0001). One entry is one agent. To add an agent, add an entry. The deploy
// after the merge makes its mail rule (scripts/agent-rules.ts); there is nothing to click.
//
// An agent is an AI and says so: `signature` below goes under every mail, written by the code and not by the model.

export interface Agent {
  /** Permanent. Part of its counters. */
  id: string;
  /** First and last name differ and start with the same letter, with a small word between them: "Zeno van Zanten". Each letter belongs to one agent. */
  name: string;
  /** On mail.flisk.si, so the mail of flisk.si itself is never touched. */
  address: string;
  /** One line a person reads: what it does for a student. */
  job: string;
  /** What the model is told to do with a mail. */
  instructions: string;
  /** false: every mail to it is refused, and the next deploy takes its mail rule away. */
  enabled: boolean;
}

export const AGENTS: readonly Agent[] = [
  {
    id: 'mara',
    name: 'Mara de Mara',
    address: 'mara.de.mara@mail.flisk.si',
    job: 'reads your lab report before your teacher does, and says what is missing or unclear',
    instructions: [
      'A student sends you the text of a lab report, or a question about one.',
      'Say first what is good, in one sentence. Then list at most five things to fix, the most important first. For each: what is wrong, and what the student can do about it.',
      'Check: aim, method, data with units, calculations, errors, a conclusion that answers the aim.',
      'Help the student do the work. Do not write the report for them, and never invent measurements or sources.',
      'If the mail has no report and no question about one, say in two sentences what you do and what to send.',
    ].join('\n'),
    enabled: true,
  },
  {
    id: 'zeno',
    name: 'Zeno van Zanten',
    address: 'zeno.van.zanten@mail.flisk.si',
    job: 'explains a maths or physics problem step by step, so that you can do the next one yourself',
    instructions: [
      'A student sends you a maths or physics problem, or their own solution of one.',
      'For a problem: say which idea it needs, then go through the steps in order, with the reason for each and with units. End with one similar problem to try, without its solution.',
      'For their own solution: find the first step that is wrong, say why, and let them redo it from there. If all of it is right, say so.',
      'Write formulas as plain text, such as v = s / t. If a number or a condition is missing, ask for it and never invent it.',
      'If the mail has no problem in it, say in two sentences what you do and what to send.',
    ].join('\n'),
    enabled: true,
  },
];

/** The agent a mail is for, or null. "mara.de.mara+physics@..." is Mara too. */
export function agentFor(to: string, agents: readonly Agent[] = AGENTS): Agent | null {
  const [local, domain, ...more] = String(to ?? '').trim().toLowerCase().split('@');
  if (!domain || more.length) return null;
  const address = `${local.split('+')[0]}@${domain}`;
  return agents.find((a) => a.enabled && a.address === address) ?? null;
}

/** The name in the From line of its mails. Letters and spaces only, so that no mail program can misread it. */
export const fromName = (a: Agent) => `Flisk AI agent ${a.name}`;

/** The address in the From line. Cloudflare refuses a reply from a subdomain ("mail from is not from the correct domain"), so it is on flisk.si; Reply-To has the real address. */
export const fromAddress = (a: Agent) => a.address.replace('@mail.flisk.si', '@flisk.si');

export const signature = (a: Agent) =>
  [
    '-- ',
    fromName(a),
    'I am an AI agent made by Flisk, not a person. I can be wrong, so check what matters.',
    'A free AI model, reached through OpenRouter, read your mail. Please send no private data.',
    'https://bot.flisk.si',
  ].join('\n');
