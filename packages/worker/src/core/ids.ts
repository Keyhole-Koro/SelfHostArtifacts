/** Ids (or names) handed over as one JSON parameter, `id in ${IDS}`: D1 binds at most 100. */
export const IDS = "(select value from json_each(?))";
