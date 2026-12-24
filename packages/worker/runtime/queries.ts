/** The Worker of issue-limits.test.ts: runs the queries that it is sent, all in one batch. */
export default {
  async fetch(request, env) {
    const queries = (await request.json()) as { sql: string; values: unknown[] }[];
    return Response.json(await env.DB.batch(queries.map(({ sql, values }) => env.DB.prepare(sql).bind(...values))));
  },
} satisfies ExportedHandler<{ DB: D1Database }>;
