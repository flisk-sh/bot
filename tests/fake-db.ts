import type { D1Like } from "../src/stores";

// An in-memory D1 that keeps the rows the passes write: a key and a value.
export function fakeDb(init: Record<string, string> = {}) {
	const state = new Map(Object.entries(init));
	const db = {
		prepare(sql: string) {
			return {
				bind: (...a: unknown[]) => ({
					first: async () =>
						sql.startsWith("SELECT")
							? state.has(String(a[0]))
								? { v: state.get(String(a[0])) }
								: null
							: null,
					all: async () => ({ results: [] }),
					run: async () => {
						if (sql.startsWith("INSERT")) state.set(String(a[0]), String(a[1]));
						return { meta: {} };
					},
				}),
			};
		},
	};
	return { db: db as unknown as D1Like, state };
}
