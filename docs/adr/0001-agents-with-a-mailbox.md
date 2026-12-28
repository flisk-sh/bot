# 0001. Flisk agents with a mailbox, written in code

- Date: 2026-12-26

## Status

Accepted (2026-12-26, by the owner: "Yes, put Mara live").

## In short

- **A Flisk agent is one entry in a list**: a name, a mail address and a job. The next nine are nine more entries.
- **The first one is Mara de Mara**, `mara.de.mara@mail.flisk.si`. A student mails a lab report and gets back what is missing or unclear.
- **The second is Zeno van Zanten**, `zeno.van.zanten@mail.flisk.si`. He explains a maths or physics problem step by step.
- **It says that it is an AI**, in its name and under every mail.
- **It uses Flisk's one OpenRouter account**, at most 5 answers a day for all agents together.

## Context

The owner wants agents that help students, first 10 and later hundreds, with everything made from code: names, mailboxes, mail routing and AI access. On 2026-12-26 the owner asked to start with one, built the way ten would be.

What was there already: this Worker (a database, limits, a deploy), mail for `mail.flisk.si` ([connectors ADR 0147](https://github.com/flisk-sh/connectors/blob/main/docs/adr/0147-a-mailbox-for-one-task.md)), and a rotator that makes OpenRouter keys ([secrets ADR 0036](https://github.com/flisk-sh/secrets/blob/main/docs/adr/0036-provider-keys.md)).

## Decision

1. **The list is `src/agents.ts`.** First and last name differ and start with the same letter, with a small word between them (the owner's rule since 2026-12-26). Each letter belongs to one agent, so no two share their initials. Mara de Mara is older than the rule and keeps her name. The address follows from the name.
2. **Mail routing is `scripts/agent-rules.ts`**, which runs after each deploy. It makes one Cloudflare rule for each agent and takes away the rule of an agent that is switched off. It stops when an address already has somebody else's rule, and it never changes such a rule.
3. **An agent only answers.** One mail in, at most one answer, to the person who wrote. It has no tools, opens no links, reads no attachments and cannot write first.
4. **It says what it is.** The From name starts with "Flisk AI agent", and the code, not the model, puts the signature under every mail. The From address is on `flisk.si` and Reply-To is the agent's own address on `mail.flisk.si`: Cloudflare refuses a reply from a subdomain ("mail from is not from the correct domain", seen on 2026-12-26 and [reported since 2024](https://community.cloudflare.com/t/email-worker-cannot-reply-to-emails-received-on-a-subdomain/719852)).
5. **One key for all agents**, `AGENT_OPENROUTER_KEY`, made and replaced by flisk-sh/secrets, at most 1 dollar a month, free models only.
6. **No accounts in an agent's name**, at OpenRouter or anywhere else. OpenRouter's [terms](https://openrouter.ai/terms) (section 7) forbid false identities and several accounts for one user to get around limits. Its [FAQ](https://openrouter.ai/docs/faq) ties the free limit to credits: 50 requests a day, or 1,000 once 10 credits were bought.
7. **Limits, for a UTC day:** 5 answers for everybody together, 5 mails for one person (3 until the owner asked for more on 2026-12-26). A mail that we could not answer does not count for the person. Mails from programs are dropped, so two machines never write to each other.
8. **Nothing of a mail is stored.** Counters are kept until the first mail of a later day: answers, mails of one person, and how mails ended (for a refused reply also Cloudflare's reason, with no address or mail text). Each deploy prints the totals, never a person's. The person's is a short hash of the day and the address.

## Consequences

- **Chat has up to 5 fewer of the account's 50 free answers a day.** `AGENT_ANSWERS_PER_DAY = "0"` gives them back.
- A free model reads what students send. The signature says so, and so does `PRIVACY.md`.
- Anybody can use up the day's 5 answers. The cost is that others wait until tomorrow.
- **The deploy token of this repository can now change the mail rules of flisk.si.** Connectors ADR 0147 keeps such a token away from a Worker that reads mail. That still holds: GitHub Actions has this one, the Worker does not. But whoever can change this repository's workflows could redirect mail of flisk.si.
- **Taking one away:** set `enabled: false`, or delete the entry. The next deploy takes its mail rule away.
- **Room for more:** a domain can have 200 mail rules and connectors may use 150. So about 40 agents fit this way. For hundreds, one address with a tag for each agent (`agents+mara@...`) needs one rule; Cloudflare calls it subaddressing and has a setting for it.

## Considered options

- **The `addresses` line of Wrangler.** Tried first. Wrangler plans it with a call for the whole account, and Cloudflare refused that call to our deploy token. Which permission it needs is not documented, and a wider token is not worth one line less code.
- **The mailbox of connectors.** It belongs to one task of one person and never sends. An agent for everybody breaks both rules.
- **A repository and a Worker for each agent.** Ten deploys, ten tokens and ten databases for ten lines of text.
- **A key for each agent.** OpenRouter counts the account, so it gives no more answers, and there are more keys to replace.
- **The model of flisk-inference, which this Worker already uses.** Its daily allowance is what chat's visitors use first, and it ran out before noon on 2026-12-25.

## Checked with real mail

On 2026-12-26 a mail from Gmail reached the Worker, and the reply from `flisk.si` arrived in the Gmail inbox, not in spam. The free AI did not answer that mail. On 2026-12-28, after the model order changed (nemotron-3.5-lightning first), an answer written by the model arrived in the same inbox about a minute after the question, and its physics was right.
