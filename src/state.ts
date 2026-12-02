import type { Concept, Config, ReaderState, User } from "./types.js";

/** Shared application state. */
export const state = {
  user: null as User | null,
  concepts: [] as Concept[],
  config: {
    grades: [6, 7, 8, 9, 10, 11],
    sections: ["A", "B", "C"],
    lessonCategories: ["saving", "budget", "consumption", "security", "tip", "challenge"],
  } as Config,
  reader: { connected: false, error: null } as ReaderState,
  /** Prevents recording two transactions at once on a double click. */
  busy: false,
};

/** The signed-in user; throws if called without a session. */
export function me(): User {
  if (!state.user) throw new Error("No session");
  return state.user;
}
