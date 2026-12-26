// The Flisk agents that have a mailbox (ADR 0001). One entry is one agent. To add an agent: add an entry here and its address to
// `addresses` in wrangler.toml (a test keeps the two the same). The merge makes the mail rule; there is nothing to click.
//
// An agent is an AI and says so: `signature` below goes under every mail, written by the code and not by the model.

export interface Agent {
  /** Permanent. Part of its counters. */
  id: string;
  /** First and last name are the same word, with a small word between them: "Mara de Mara". */
  name: string;
  /** On mail.flisk.si, so the mail of flisk.si itself is never touched. */
  address: string;
  /** One line a person reads: what it does for a student. */
  job: string;
  /** What the model is told to do with a mail. */
  instructions: string;
  /** false: the address stays, and every mail to it is refused. Do this instead of deleting an entry (ADR 0001, "Taking one away"). */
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
];

/** The agent a mail is for, or null. "mara.de.mara+physics@..." is Mara too. */
export function agentFor(to: string, agents: readonly Agent[] = AGENTS): Agent | null {
  const [local, domain, ...more] = String(to ?? '').trim().toLowerCase().split('@');
  if (!domain || more.length) return null;
  const address = `${local.split('+')[0]}@${domain}`;
  return agents.find((a) => a.enabled && a.address === address) ?? null;
}

/** The name in the From line of its mails. */
export const fromName = (a: Agent) => `${a.name} (Flisk AI agent)`;

export const signature = (a: Agent) =>
  [
    '-- ',
    fromName(a),
    'I am an AI agent made by Flisk, not a person. I can be wrong, so check what matters.',
    'A free AI model, reached through OpenRouter, read your mail. Please send no private data.',
    'https://bot.flisk.si',
  ].join('\n');
