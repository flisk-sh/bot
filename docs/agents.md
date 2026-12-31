# Flisk agents and their mail addresses

Write to an agent and it answers by mail. Each one is an AI and says so. The list in code is [`src/agents.ts`](../src/agents.ts); a test keeps this page the same as the code.

| Agent | Write to | Answers come from | What it does |
| --- | --- | --- | --- |
| Mara de Mara | `mara.de.mara@mail.flisk.si` | `mara.de.mara@flisk.si` | reads your lab report before your teacher does, and says what is missing or unclear |
| Zeno van Zanten | `zeno.van.zanten@mail.flisk.si` | `zeno.van.zanten@flisk.si` | explains a maths or physics problem step by step, so that you can do the next one yourself |

Always write to the address on `mail.flisk.si`. The one on `flisk.si` only sends; pressing Reply goes to the right one by itself.

## Limits

- All agents together give 5 answers a day. The day starts at 00:00 UTC.
- One person can send 5 mails a day.
- An agent reads the subject and the first 12000 characters of the text. The whole mail can be up to 256 KB. It does not read attachments or open links, and it says so under its answer when a file came with the mail.
- One mail gets one answer. An agent never writes first.
- Mail from a program, a mailing list or another flisk.si address gets no answer, so two machines never write to each other.

Why it works this way: [ADR 0001](adr/0001-agents-with-a-mailbox.md) and [ADR 0003](adr/0003-agent-mail-through-inference.md). What happens to a mail: [PRIVACY.md](../PRIVACY.md).
