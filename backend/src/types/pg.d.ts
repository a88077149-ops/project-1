declare module 'pg' {
  export class Pool {
    constructor(config?: Record<string, unknown>);
    query<T = Record<string, any>>(
      sql: string,
      params?: any[]
    ): Promise<{ rows: T[]; rowCount: number | null }>;
    end(): Promise<void>;
  }
}
