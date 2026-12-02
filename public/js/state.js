/** Shared application state. */
export const state = {
    user: null,
    concepts: [],
    config: {
        grades: [6, 7, 8, 9, 10, 11],
        sections: ["A", "B", "C"],
        lessonCategories: ["saving", "budget", "consumption", "security", "tip", "challenge"],
    },
    reader: { connected: false, error: null },
    /** Prevents recording two transactions at once on a double click. */
    busy: false,
};
/** The signed-in user; throws if called without a session. */
export function me() {
    if (!state.user)
        throw new Error("No session");
    return state.user;
}
