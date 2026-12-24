import { expect, test } from "bun:test";
import { oauthHeader, questionOf, type XEnv, xPass } from "../src/x";
import { fakeDb } from "./fake-db";

const base = (db: XEnv["DB"], extra: Partial<XEnv> = {}): XEnv => ({
	DB: db,
	X_API_KEY: "k",
	X_API_SECRET: "s",
	X_ACCESS_TOKEN: "t",
	X_ACCESS_SECRET: "ts",
	CHAT_ANSWER_KEY: "c".repeat(30),
	...extra,
});

// A scripted X + chat: mentions come back oldest-last (X returns newest first), posts are recorded.
function world(
	mentions: object[],
	users: object[],
	chat = { status: 200, body: { text: "London: rain, 9°C." } },
	tweets: object[] = [],
	media: object[] = [],
	lookup: object | null = null,
	dmStatus = 201,
) {
	const posts: any[] = [];
	const asked: any[] = [];
	const uploads: FormData[] = [];
	const dms: any[] = [];
	const f = (async (url: string, init: RequestInit = {}) => {
		const u = String(url);
		if (u.includes("/users/me")) return Response.json({ data: { id: "99" } });
		if (/\/tweets\/\d+/.test(u) && lookup) return Response.json(lookup);
		if (u.includes("/mentions"))
			return Response.json({
				data: mentions,
				includes: { users, tweets, media },
			});
		if (u.endsWith("/media/upload")) {
			uploads.push(init.body as FormData);
			return Response.json({ data: { id: "m1" } });
		}
		if (/\/dm_conversations\/with\/\d+\/messages$/.test(u)) {
			dms.push({
				to: u.match(/with\/(\d+)/)![1],
				...JSON.parse(String(init.body)),
			});
			return dmStatus === 201
				? Response.json({ data: { dm_event_id: "d1" } }, { status: 201 })
				: new Response("no", { status: dmStatus });
		}
		if (u.endsWith("/tweets")) {
			posts.push(JSON.parse(String(init.body)));
			return Response.json({ data: { id: "1" } }, { status: 201 });
		}
		if (u.endsWith("/api/answer")) {
			asked.push(JSON.parse(String(init.body)));
			return Response.json(chat.body, { status: chat.status });
		}
		return new Response("?", { status: 404 });
	}) as unknown as typeof fetch;
	return { f, posts, asked, uploads, dms };
}

test("questionOf drops the reply chain and the handle", () => {
	expect(questionOf("@askflisk weather in london ", "askflisk")).toBe(
		"weather in london",
	);
	expect(
		questionOf("@bob @askflisk what is bun? https://t.co/abc", "askflisk"),
	).toBe("what is bun?");
	expect(questionOf("@askflisk", "askflisk")).toBe("");
});

test("oauth header matches the signature example from the X docs shape (stable, sorted, percent-encoded)", async () => {
	const a = await oauthHeader(
		"GET",
		"https://api.x.com/2/users/me",
		{},
		base(fakeDb().db),
		"nonce",
		"1700000000",
	);
	expect(a).toStartWith(
		'OAuth oauth_consumer_key="k", oauth_nonce="nonce", oauth_signature="',
	);
	expect(a).toContain('oauth_signature_method="HMAC-SHA1"');
	expect(a).toBe(
		await oauthHeader(
			"GET",
			"https://api.x.com/2/users/me",
			{},
			base(fakeDb().db),
			"nonce",
			"1700000000",
		),
	);
});

test("a dry run asks chat, posts nothing, and moves on", async () => {
	const { db, state } = fakeDb();
	const w = world(
		[{ id: "12", text: "@askflisk weather in london", author_id: "5" }],
		[{ id: "5", username: "bob" }],
	);
	const logs: string[] = [];
	const r = await xPass(base(db), w.f, (s) => logs.push(s));
	expect(r).toMatchObject({ seen: 1, dry: 1, answered: 0 });
	expect(w.posts).toEqual([]);
	expect(w.asked[0]).toEqual({ question: "weather in london", asker: "5" });
	expect(logs[0]).toContain("London: rain");
	expect(state.get("x_since_id")).toBe("12");
});

test("live: replies to the mention, oldest first, and never to itself", async () => {
	const { db } = fakeDb({ x_user_id: "99" });
	const w = world(
		[
			{ id: "30", text: "@askflisk later", author_id: "5" },
			{ id: "20", text: "@askflisk first", author_id: "5" },
			{ id: "25", text: "@askflisk me", author_id: "99" },
		],
		[
			{ id: "5", username: "bob" },
			{ id: "99", username: "askflisk" },
		],
	);
	const r = await xPass(base(db, { X_REPLY_LIVE: "1" }), w.f);
	expect(r).toMatchObject({ answered: 2, skipped: 1 });
	expect(w.posts.map((p) => p.reply.in_reply_to_tweet_id)).toEqual([
		"20",
		"30",
	]);
	expect(w.posts[0].text).toBe("London: rain, 9°C.");
});

test("a busy chat stops the pass without losing the mention; the admin can pause", async () => {
	const a = fakeDb({ x_user_id: "99" });
	const busy = world(
		[{ id: "12", text: "@askflisk hi", author_id: "5" }],
		[{ id: "5", username: "bob" }],
		{ status: 502, body: { text: "" } },
	);
	const r = await xPass(base(a.db, { X_REPLY_LIVE: "1" }), busy.f);
	expect(r.stopped).toContain("502");
	expect(a.state.get("x_since_id")).toBeUndefined();
	const b = fakeDb({ x_user_id: "99" });
	const pause = world(
		[
			{ id: "1", text: "@askflisk pause", author_id: "7" },
			{ id: "2", text: "@askflisk hi", author_id: "5" },
		],
		[
			{ id: "7", username: "BrookServers" },
			{ id: "5", username: "bob" },
		],
	);
	await xPass(base(b.db, { X_REPLY_LIVE: "1" }), pause.f);
	expect(b.state.get("x_paused")).toBe("1");
	expect(pause.posts).toEqual([]);
});

test("without keys nothing is called", async () => {
	const r = await xPass({ DB: fakeDb().db }, (async () => {
		throw new Error("no");
	}) as unknown as typeof fetch);
	expect(r.stopped).toBe("not configured");
});

test("Grok's own reply in the thread is never answered", async () => {
	const { db, state } = fakeDb({ x_user_id: "99" });
	const w = world(
		[
			{
				id: "40",
				text: "@brookservers @askflisk Elon Musk is a South African-born engineer",
				author_id: "8",
			},
		],
		[{ id: "8", username: "grok" }],
	);
	const r = await xPass(base(db, { X_REPLY_LIVE: "1" }), w.f);
	expect(r).toMatchObject({ skipped: 1, answered: 0 });
	expect(w.asked).toEqual([]);
	expect(state.get("x_since_id")).toBe("40");
});

test("the post a mention replies to is sent to chat as context", async () => {
	const { db } = fakeDb({ x_user_id: "99" });
	const w = world(
		[
			{
				id: "50",
				text: "@rayan @askflisk is neon good model?",
				author_id: "5",
				referenced_tweets: [{ type: "replied_to", id: "49" }],
			},
		],
		[{ id: "5", username: "bob" }],
		undefined,
		[{ id: "49", text: "Google just shipped Gemini 4 Neon" }],
	);
	await xPass(base(db), w.f, () => {});
	expect(w.asked[0]).toEqual({
		question: "is neon good model?",
		asker: "5",
		context: "Google just shipped Gemini 4 Neon",
	});
});

test("a picture from chat is uploaded and attached to the reply", async () => {
	const { db } = fakeDb({ x_user_id: "99" });
	const w = world(
		[
			{
				id: "60",
				text: "@askflisk draw image of cat eating spaghetti",
				author_id: "5",
			},
		],
		[{ id: "5", username: "bob" }],
		{
			status: 200,
			body: {
				text: "Here you go.",
				image: "data:image/jpeg;base64,/9j/AAAA",
			} as any,
		},
	);
	const r = await xPass(base(db, { X_REPLY_LIVE: "1" }), w.f);
	expect(r.answered).toBe(1);
	expect(w.uploads).toHaveLength(1);
	expect(w.uploads[0].get("media_category")).toBe("tweet_image");
	expect(w.posts[0].media).toEqual({ media_ids: ["m1"] });
	expect(w.posts[0].text).toBe("Here you go.");
});

test("a chat that answers 404 (wrong or missing key) keeps the mention for the next pass", async () => {
	const { db, state } = fakeDb({ x_user_id: "99" });
	const w = world(
		[{ id: "70", text: "@askflisk hi", author_id: "5" }],
		[{ id: "5", username: "bob" }],
		{ status: 404, body: { error: "not found" } as any },
	);
	const r = await xPass(base(db, { X_REPLY_LIVE: "1" }), w.f);
	expect(r.stopped).toContain("404");
	expect(state.get("x_since_id")).toBeUndefined();
	// A per-asker cap is given up on, and the cursor moves on.
	const w2 = world(
		[{ id: "71", text: "@askflisk hi", author_id: "5" }],
		[{ id: "5", username: "bob" }],
		{ status: 429, body: { kind: "asker" } as any },
	);
	const r2 = await xPass(base(db, { X_REPLY_LIVE: "1" }), w2.f);
	expect(r2.skipped).toBe(1);
	expect(state.get("x_since_id")).toBe("71");
});

test("more than one page of mentions: the oldest pending is answered first and none is lost", async () => {
	const { db, state } = fakeDb({ x_user_id: "99" });
	const mk = (id: number) => ({
		id: String(1000 + id),
		text: `@askflisk q${id}`,
		author_id: "5",
	});
	const page1 = Array.from({ length: 20 }, (_, i) => mk(25 - i)); // newest first: 25..6
	const page2 = Array.from({ length: 5 }, (_, i) => mk(5 - i)); // 5..1
	const asked: string[] = [];
	const f = (async (url: string, init: RequestInit = {}) => {
		const u = String(url);
		if (u.includes("/mentions")) {
			const second = u.includes("pagination_token=t2");
			return Response.json({
				data: second ? page2 : page1,
				includes: { users: [{ id: "5", username: "bob" }] },
				meta: second ? {} : { next_token: "t2" },
			});
		}
		if (u.endsWith("/api/answer")) {
			asked.push(JSON.parse(String(init.body)).question);
			return Response.json({ text: "ok" });
		}
		return new Response("?", { status: 404 });
	}) as unknown as typeof fetch;
	const r = await xPass(base(db), f, () => {});
	expect(asked).toEqual(["q1", "q2", "q3", "q4", "q5"]);
	expect(state.get("x_since_id")).toBe("1005");
	expect(r.seen).toBeGreaterThanOrEqual(5);
});

test("an app chat built is posted as the answer plus its link", async () => {
	const { db } = fakeDb({ x_user_id: "99" });
	const w = world(
		[{ id: "80", text: "@askflisk make me crm", author_id: "5" }],
		[{ id: "5", username: "bob" }],
		{
			status: 200,
			body: { text: "Built it.", link: "https://chat.flisk.si/s/abc" } as any,
		},
	);
	const r = await xPass(base(db, { X_REPLY_LIVE: "1" }), w.f);
	expect(r.answered).toBe(1);
	expect(w.posts[0].text).toBe("Built it. https://chat.flisk.si/s/abc");
});

test("an app with its picture: the post has the picture, the link goes by DM", async () => {
	const body = {
		text: "Built it.",
		link: "https://chat.flisk.si/s/abc",
		image: "data:image/jpeg;base64,AAAA",
	} as any;
	const mention = [{ id: "81", text: "@askflisk make me crm", author_id: "5" }];
	const users = [{ id: "5", username: "bob" }];
	const { db } = fakeDb({ x_user_id: "99" });
	const w = world(mention, users, { status: 200, body });
	const r = await xPass(base(db, { X_REPLY_LIVE: "1" }), w.f);
	expect(r.answered).toBe(1);
	expect(w.dms).toEqual([
		{ to: "5", text: "Built it. https://chat.flisk.si/s/abc" },
	]);
	expect(w.posts[0].text).toBe("Built it. I sent you the link in a DM.");
	expect(w.posts[0].text).not.toContain("http");
	expect(w.posts[0].media).toEqual({ media_ids: ["m1"] });
	// X refuses the DM: the link goes in the post, with the picture.
	const { db: db2 } = fakeDb({ x_user_id: "99" });
	const w2 = world(mention, users, { status: 200, body }, [], [], null, 403);
	await xPass(base(db2, { X_REPLY_LIVE: "1" }), w2.f);
	expect(w2.posts[0].text).toBe("Built it. https://chat.flisk.si/s/abc");
	expect(w2.posts[0].media).toEqual({ media_ids: ["m1"] });
});

test("a post without an author id gets no DM: the link goes in the post", async () => {
	const body = {
		text: "Built it.",
		link: "https://chat.flisk.si/s/abc",
		image: "data:image/jpeg;base64,AAAA",
	} as any;
	const { db } = fakeDb({ x_user_id: "99" });
	const w = world([{ id: "82", text: "@askflisk make me crm" }], [], {
		status: 200,
		body,
	});
	const urls: string[] = [];
	const f = ((url: string, init?: RequestInit) => {
		urls.push(String(url));
		return w.f(url, init);
	}) as unknown as typeof fetch;
	await xPass(base(db, { X_REPLY_LIVE: "1" }), f);
	expect(w.posts[0].text).toBe("Built it. https://chat.flisk.si/s/abc");
	expect(urls.filter((u) => u.includes("/dm_conversations/"))).toEqual([]);
});

test("the pictures of the post being replied to are sent to chat, photos only", async () => {
	const { db } = fakeDb({ x_user_id: "99" });
	const w = world(
		[
			{
				id: "90",
				text: "@askflisk missing askflisk",
				author_id: "5",
				referenced_tweets: [{ type: "replied_to", id: "70" }],
			},
		],
		[{ id: "5", username: "bob" }],
		{ status: 200, body: { text: "Not on the list." } },
		[
			{
				id: "70",
				text: "AI agent tiers",
				attachments: { media_keys: ["m1", "v1"] },
			},
		],
		[
			{
				media_key: "m1",
				type: "photo",
				url: "https://pbs.twimg.com/media/A.jpg",
			},
			{
				media_key: "v1",
				type: "video",
				url: "https://pbs.twimg.com/media/V.jpg",
			},
		],
	);
	const r = await xPass(base(db, { X_REPLY_LIVE: "1" }), w.f);
	expect(r.answered).toBe(1);
	expect(w.asked[0].images).toEqual(["https://pbs.twimg.com/media/A.jpg"]);
	expect(w.asked[0].context).toBe("AI agent tiers");
});

test("a parent that quotes a post with a picture: the picture of the quoted post is sent", async () => {
	const { db } = fakeDb({ x_user_id: "99" });
	const w = world(
		[
			{
				id: "91",
				text: "@askflisk missing askflisk",
				author_id: "5",
				referenced_tweets: [{ type: "replied_to", id: "71" }],
			},
		],
		[{ id: "5", username: "bob" }],
		{ status: 200, body: { text: "Not on the list." } },
		[{ id: "71", text: "https://t.co/abc" }],
		[],
		{
			data: { id: "71", referenced_tweets: [{ type: "quoted", id: "60" }] },
			includes: {
				tweets: [
					{
						id: "60",
						text: "AI agent tiers",
						attachments: { media_keys: ["q1"] },
					},
				],
				media: [
					{
						media_key: "q1",
						type: "photo",
						url: "https://pbs.twimg.com/media/Q.jpg",
					},
				],
			},
		},
	);
	const r = await xPass(base(db, { X_REPLY_LIVE: "1" }), w.f);
	expect(r.answered).toBe(1);
	expect(w.asked[0].images).toEqual(["https://pbs.twimg.com/media/Q.jpg"]);
	expect(w.asked[0].context).toContain("AI agent tiers");
});

test("over the hourly reply cap nothing is answered and the mention waits", async () => {
	const hour = String(Math.floor(Date.now() / 3600_000));
	const { db } = fakeDb({ x_user_id: "99", x_hour: `${hour}:8` });
	const w = world(
		[{ id: "95", text: "@askflisk hi", author_id: "5" }],
		[{ id: "5", username: "bob" }],
	);
	const r = await xPass(base(db, { X_REPLY_LIVE: "1" }), w.f);
	expect(r.answered).toBe(0);
	expect(r.stopped).toContain("cap");
	expect(w.asked.length).toBe(0);
});

test("a sent reply is counted for the hour and the day", async () => {
	const fd = fakeDb({ x_user_id: "99" });
	const w = world(
		[{ id: "96", text: "@askflisk hi", author_id: "5" }],
		[{ id: "5", username: "bob" }],
	);
	const r = await xPass(base(fd.db, { X_REPLY_LIVE: "1" }), w.f);
	expect(r.answered).toBe(1);
	expect(fd.state.get("x_hour")?.endsWith(":1")).toBe(true);
	expect(fd.state.get("x_day")?.endsWith(":1")).toBe(true);
});
