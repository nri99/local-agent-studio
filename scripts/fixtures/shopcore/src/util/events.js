// A tiny synchronous event bus.
export class EventBus {
  constructor() { this.handlers = new Map(); }
  on(name, fn) { if (!this.handlers.has(name)) this.handlers.set(name, []); this.handlers.get(name).push(fn); return () => this.off(name, fn); }
  off(name, fn) { this.handlers.set(name, (this.handlers.get(name) || []).filter((h) => h !== fn)); }
  emit(name, payload) { for (const h of this.handlers.get(name) || []) h(payload); }
}
