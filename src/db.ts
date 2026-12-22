// The small part of Cloudflare D1's API that Porchlight uses. D1 matches it, and the
// tests run the same SQL on Node's built-in SQLite through an adapter of this shape.

export interface Statement {
  bind(...values: unknown[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

export interface Database {
  prepare(sql: string): Statement;
  /** Runs them all or none. Each answer has the rows its statement gave back, such as from RETURNING. */
  batch<T = Record<string, unknown>>(statements: Statement[]): Promise<Array<{ results: T[] }>>;
}
