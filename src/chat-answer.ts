// What chat's /api/answer said to one mention, read the same way for every social network (x.ts, bluesky.ts).

export interface ChatEnv {
	CHAT_URL?: string;
	CHAT_ANSWER_KEY?: string;
}

export interface ChatBody {
	text?: string;
	image?: string;
	link?: string;
	kind?: string;
}

export type ChatVerdict =
	/** An answer to post. */
	| { answer: ChatBody & { text: string } }
	/** Only this one asker is given up on: their daily cap, or a question chat cannot read. */
	| { skip: true }
	/** The pass stops here and the mention is tried again next pass. */
	| { stopped: string };

/**
 * A busy model or an out-of-answers day: stop, the same mention is tried again next pass. A per-asker cap: skip that one.
 * Anything else (a wrong or missing key is a 404, a 401, a 403) is about the service, not the mention: stop too.
 */
export async function readChatAnswer(a: Response | null): Promise<ChatVerdict> {
	if (!a || a.status >= 500)
		return { stopped: `chat answered ${a?.status ?? "nothing"}` };
	const body = (await a.json().catch(() => ({}))) as ChatBody;
	if (a.status === 429 && body.kind === "day")
		return { stopped: "chat is out of answers today" };
	if (a.status === 200 && body.text)
		return { answer: { ...body, text: body.text } };
	if ((a.status === 429 && body.kind === "asker") || a.status === 400)
		return { skip: true };
	return { stopped: `chat answered ${a.status}` };
}

/** Asks chat to answer one mention, and reads what it said. */
export async function askChat(
	fetchImpl: typeof fetch,
	env: ChatEnv,
	ask: {
		question: string;
		asker?: string;
		images: unknown[];
		context?: string;
	},
): Promise<ChatVerdict> {
	const chat = (env.CHAT_URL || "https://chat.flisk.si").replace(/\/+$/, "");
	const a = await fetchImpl(`${chat}/api/answer`, {
		method: "POST",
		headers: {
			authorization: `Bearer ${env.CHAT_ANSWER_KEY}`,
			"content-type": "application/json",
		},
		body: JSON.stringify({
			question: ask.question,
			asker: ask.asker,
			...(ask.images.length ? { images: ask.images } : {}),
			context: ask.context,
		}),
		signal: AbortSignal.timeout(25000),
	}).catch(() => null);
	return readChatAnswer(a);
}
