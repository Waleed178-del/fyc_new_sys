import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

export interface OperationalEvent {
  id: number;
  timestamp: string;
  department: string;
  eventType: string;
  summary: string;
  actor: string;
}

export class FycDatabase {
  public db: DatabaseSync;

  constructor(dbPath?: string) {
    const resolved =
      dbPath ??
      (process.env.NODE_ENV === 'test'
        ? ':memory:'
        : path.resolve(process.cwd(), 'fyc-aviation-os.db'));
    this.db = new DatabaseSync(resolved);
    this.migrate();
  }

  private migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS kv_state (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS operational_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp TEXT NOT NULL,
        department TEXT NOT NULL,
        event_type TEXT NOT NULL,
        summary TEXT NOT NULL,
        actor TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_log (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        actor TEXT NOT NULL,
        role TEXT NOT NULL,
        action TEXT NOT NULL,
        target TEXT NOT NULL,
        allowed INTEGER NOT NULL,
        reason TEXT NOT NULL
      );
    `);
  }

  public saveCollection(key: string, data: unknown): void {
    const stmt = this.db.prepare(
      `INSERT INTO kv_state (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    );
    stmt.run(key, JSON.stringify(data), new Date().toISOString());
  }

  public loadCollection<T>(key: string): T | null {
    const stmt = this.db.prepare('SELECT value_json FROM kv_state WHERE key = ?');
    const row = stmt.get(key) as { value_json: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.value_json) as T;
    } catch {
      return null;
    }
  }

  public appendEvent(department: string, eventType: string, summary: string, actor = 'SYSTEM'): OperationalEvent {
    const timestamp = new Date().toISOString();
    const stmt = this.db.prepare(
      'INSERT INTO operational_events (timestamp, department, event_type, summary, actor) VALUES (?, ?, ?, ?, ?)',
    );
    const res = stmt.run(timestamp, department, eventType, summary, actor);
    return {
      id: Number(res.lastInsertRowid),
      timestamp,
      department,
      eventType,
      summary,
      actor,
    };
  }

  public listRecentEvents(limit = 30): OperationalEvent[] {
    const stmt = this.db.prepare(
      'SELECT id, timestamp, department, event_type as eventType, summary, actor FROM operational_events ORDER BY id DESC LIMIT ?',
    );
    return stmt.all(limit) as unknown as OperationalEvent[];
  }

  public appendAudit(entry: {
    id: string;
    timestamp: string;
    actor: string;
    role: string;
    action: string;
    target: string;
    allowed: boolean;
    reason: string;
  }): void {
    const stmt = this.db.prepare(
      'INSERT OR IGNORE INTO audit_log (id, timestamp, actor, role, action, target, allowed, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    stmt.run(
      entry.id,
      entry.timestamp,
      entry.actor,
      entry.role,
      entry.action,
      entry.target,
      entry.allowed ? 1 : 0,
      entry.reason,
    );
  }
}
