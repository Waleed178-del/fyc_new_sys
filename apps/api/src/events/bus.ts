import type { Response } from 'express';
import { FycDatabase, OperationalEvent } from '../store/db.js';

export class EventBus {
  private clients = new Set<Response>();
  private db: FycDatabase;

  constructor(db: FycDatabase) {
    this.db = db;
  }

  public subscribe(res: Response): () => void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    this.clients.add(res);
    return () => {
      this.clients.delete(res);
    };
  }

  public publish(department: string, eventType: string, summary: string, actor = 'SYSTEM'): OperationalEvent {
    const event = this.db.appendEvent(department, eventType, summary, actor);
    const payload = `data: ${JSON.stringify(event)}\n\n`;
    for (const client of this.clients) {
      client.write(payload);
    }
    return event;
  }

  public recent(limit = 30): OperationalEvent[] {
    return this.db.listRecentEvents(limit);
  }
}

export const fycDb = new FycDatabase();
export const eventBus = new EventBus(fycDb);
