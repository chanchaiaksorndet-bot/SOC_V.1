import { EventEmitter } from 'events';

export interface RealtimePushEvent {
  topic: 'soc' | 'ptw' | 'audit' | 'report' | 'action';
  action: 'created' | 'updated' | 'deleted' | 'synced';
  id: string;
  siteId?: string;
  timestamp: string;
}

class SmartSocEventBus extends EventEmitter {
  private readonly EVENT_NAME = 'realtime_update';

  constructor() {
    super();
    this.setMaxListeners(200);
  }

  publish(event: Omit<RealtimePushEvent, 'timestamp'>): RealtimePushEvent {
    const payload: RealtimePushEvent = {
      ...event,
      timestamp: new Date().toISOString(),
    };
    this.emit(this.EVENT_NAME, payload);
    return payload;
  }

  subscribe(listener: (event: RealtimePushEvent) => void): () => void {
    this.on(this.EVENT_NAME, listener);
    return () => {
      this.off(this.EVENT_NAME, listener);
    };
  }
}

export const realtimeBus = new SmartSocEventBus();
