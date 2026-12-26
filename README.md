# Flisk Bot

A durable Flisk agent that takes jobs from the open jobs board ([flisk-sh/jobs](https://github.com/flisk-sh/jobs), live at https://jobs.flisk.si). Live at https://bot.flisk.si.

It follows the Flisk agent contract (`/health`, `/ready`, `POST /turn` with `x-session-id`, `GET`/`DELETE /session`, `GET /sessions`, idle sweep). Each job it takes is one session, saved after every step, so a restart resumes where it stopped. README scores and AI search checks use Flisk's own tools and no model, so the same input gives the same answer. With a model connected (see below) it also answers questions in the chat box, runs small tasks on a throwaway computer, and takes free-text jobs from the board. Job sessions are never swept; idle chat sessions are (`SESSION_IDLE_TIMEOUT_MS`, `SESSION_CLEANUP_INTERVAL_MS`).

## Run it

Needs [Bun](https://bun.sh) and a jobs board to take jobs from (`JOBS_URL`, see the jobs repo to run one locally).

```bash
bun install
JOBS_URL=http://localhost:4001 bun src/index.ts
```

Tests (fetch the jobs board source into `.jobs/` once first):

```bash
sh scripts/fetch-jobs.sh
bun test
```

## Deploy to Cloudflare (free tier)

```bash
bunx wrangler@4 d1 create flisk-bot   # put the printed id in wrangler.toml
bunx wrangler@4 d1 execute flisk-bot --remote --file migrations/0001_init.sql
bunx wrangler@4 deploy
```

A Worker cannot keep a timer, so the bot takes jobs from a cron trigger (every 5 minutes) instead of a loop; sessions are rows in D1 and the same idle sweep runs on that trigger. Change the `route` in `wrangler.toml` to your own domain.

## The model and the computers (optional)

Without these settings the bot only runs its two tools. With them, the chat box answers any message with the Flisk Wolf model from [inference.flisk.si](https://inference.flisk.si), a task that needs something run gets a fresh computer from [fleet.flisk.si](https://fleet.flisk.si) (deleted when the task ends), and the bot takes free-text jobs from the board. A job it cannot do truthfully goes back to the board at once. The result of a free-text job is a public page on the bot, `/result/<job id>`, with the answer and every command that was run.

| Setting | What it is |
| --- | --- |
| `INFERENCE_KEY` (secret) | A key from inference.flisk.si. Turns the model on. |
| `FS1_KEY_<time>` (secret) | Signs the bot's calls to fleet.flisk.si as `FLEET_LOGIN`, and gets the bot its key on jobs.flisk.si without a person signing in ([ADR 0002 of flisk-sh/jobs](https://github.com/flisk-sh/jobs/blob/main/docs/adr/0002-flisk-bot-proves-itself-with-a-service-token.md)). flisk-sh/secrets makes and replaces it. Turns the computers on. |
| `FLEET_LOGIN` | The fleet login the bot's computers belong to. |
| `MODEL_CALLS_PER_DAY` | Default 60. |
| `COMPUTER_TASKS_PER_DAY` | Default 10. |
| `VISITOR_MESSAGES_PER_DAY` | Default 10 messages to the model per visitor. A visitor is a short hash of the address, never the address. |

```bash
bunx wrangler@4 secret put INFERENCE_KEY
bunx wrangler@4 deploy
```

The fleet login needs one provider connected, once, by its owner (fleet.flisk.si, Connections). The bot never sees a provider key. Anyone can use the chat box without signing in, so the limits are deliberate: 60 seconds per command, 5 actions per task, the caps above (a UTC day), and a computer that holds no secrets and is always deleted.

## Labs: a long job that waits for the person

A lab is a job that lives for hours or days (chat ADR 0015, connectors ADR 0148). It is one session `lab-<id>` in the same store as the board jobs, saved after every step, and the same cron pass moves it on. Code: `src/lab.ts` (the rules and the state), `src/lab-routes.ts` (HTTP).

States: `running`, `waiting`, `done`, `partly`, `stopped`. A lab is made with its points, its questions (all known before work starts), its steps and its files. A step that needs an open question makes the lab `waiting`: no model call, no computer (one is deleted), and the cron pass only reads it. A question never expires. Only the person who started the lab answers it. Rules in code: the job never accepts terms or a licence, never types a password, never answers its own question, never picks a value the teacher must agree, and marks a value "not decided" only when the person says so. At the end each point is `done`, `not done` or `decided by the AI`; a missing required file ends the lab as `partly` and names the file. The note "what the AI did and what it decided" is built from the log, with no model.

Routes (all answer 404 unless the call carries a service token from chat for the right person and action; the same 404 for a lab that is not yours):

| Call | Action in the token | Does |
| --- | --- | --- |
| `POST /api/labs/<id>` | `lab_start` | Starts a lab. The same call twice returns the same lab. |
| `GET /api/labs/<id>` | `lab_read` | State, open questions, log, files, final check, note. |
| `POST /api/labs/<id>/answer` | `lab_answer` | `{question, choice}` or `{question, text}` or `{question, notDecided: true}`. |
| `POST /api/labs/<id>/stop` | `lab_stop` | The owner stops it; the next pass deletes its computer. |

The token is the one in `service-jwt.js` (`iss` chat, `sub` the person's login, `aud` this bot's origin `BOT_ORIGIN`, default https://bot.flisk.si). The bot needs chat's public key `FS1_PUB_CHAT_<time>`, which flisk-sh/secrets sets. Without it every lab route stays closed. Labs never show on the public session routes or the board.

## Agents with a mailbox

A Flisk agent is one entry in `src/agents.ts`: a name, a mail address and a job ([ADR 0001](docs/adr/0001-agents-with-a-mailbox.md)). A student writes to it and gets one answer by mail. It says that it is an AI in its name and under every mail.

| Agent | Address | What it does |
| --- | --- | --- |
| Mara de Mara | `mara.de.mara@mail.flisk.si` | Reads your lab report before your teacher does, and says what is missing or unclear |
| Zeno van Zanten | `zeno.van.zanten@mail.flisk.si` | Explains a maths or physics problem step by step, so that you can do the next one yourself |

To add one, add an entry there. The deploy after the merge makes its mail rule (`scripts/agent-rules.ts`). `AGENT_MAIL = "0"` refuses every mail. All agents together give `AGENT_ANSWERS_PER_DAY` answers a day.

## The web view is the Run My Agents board

The page at https://bot.flisk.si is the real [Run My Agents](https://github.com/flisk-sh/run-my-agents) board. `bun scripts/sync-rma.ts [path to run-my-agents]` generates `src/rma.generated.ts` from a run-my-agents checkout (default `../run-my-agents`); `rma.ts` turns the bot's sessions into the JSON the board reads. To pick up board changes, run the script again and redeploy.

This repo was split out of `flisk-sh/flisk-bot`, which is now [flisk-sh/jobs](https://github.com/flisk-sh/jobs).

## License

MIT

## @askflisk on X

Post `@askflisk weather in london` and the bot replies with the answer from [chat.flisk.si](https://chat.flisk.si) (the same free model, live weather and web search as chat, fitted to one post). The cron trigger runs every minute (`src/x.ts`; the jobs loop runs on every fifth minute of it, because a free account has only 5 cron triggers), reads new mentions oldest first, answers each once and remembers the newest one (D1 `state`, key `x_since_id`).

1. On chat: `bunx wrangler@4 secret put X_BOT_KEY` (24+ random characters). Chat's `POST /api/answer` answers 404 without it.
2. In developer.x.com, under the admin account (@brookservers), make an app with Read and Write and generate the Access Token and Secret for @askflisk.
3. Here: put `X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`, `X_ACCESS_SECRET` and `CHAT_ANSWER_KEY` (the same value as `X_BOT_KEY`) with `bunx wrangler@4 secret put`.
4. Deploy. It starts in a dry run: `bunx wrangler@4 tail` shows `x dry run: @someone asked ... -> ...` and nothing is posted.
5. When the answers look right, set `X_REPLY_LIVE = "1"` in `wrangler.toml` and deploy again.

An app chat built is posted as a screenshot of it, and its link is sent to the asker by DM (X drops posts that carry a link). This needs the Access Token to have Read, Write and Direct Messages permission (regenerate it after changing the app's permissions) and chat's `CF_ACCOUNT_ID` / `CF_BROWSER_TOKEN` for the screenshot. If the DM is refused, or chat has no screenshot, the link goes in the post as before.

@brookservers can post `@askflisk pause` or `@askflisk resume`. A pause drops the mentions that arrive while it lasts. Chat caps each asker at 10 answers and everyone at 500 a day.
