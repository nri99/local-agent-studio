// Reference solution for c-insane-crdt: RGA (replicated growable array) with Lamport ids, tombstones and a buffer
// for operations whose target hasn't arrived yet.
const key = (id) => id[0] + '@' + id[1];
const greater = (a, b) => (a[0] !== b[0] ? a[0] > b[0] : a[1] > b[1]);
export class Replica {
  constructor(id) { this.id = String(id); this.clock = 0; this.list = []; this.byId = new Map(); this.pending = []; }
  visible() { return this.list.filter((e) => !e.deleted); }
  text() { return this.visible().map((e) => e.ch).join(''); }
  insert(index, ch) { const vis = this.visible(); const op = { type: 'ins', id: [this.clock + 1, this.id], parent: index > 0 ? vis[index - 1].id : null, ch }; this.apply(op); return op; }
  delete(index) { const op = { type: 'del', id: this.visible()[index].id }; this.apply(op); return op; }
  apply(op) {
    this.pending.push(op);
    for (let progress = true; progress;) {
      progress = false;
      for (let j = 0; j < this.pending.length; j++) if (this.tryApply(this.pending[j])) { this.pending.splice(j, 1); j--; progress = true; }
    }
  }
  tryApply(op) {
    if (op.type === 'del') { const e = this.byId.get(key(op.id)); if (!e) return false; e.deleted = true; return true; }
    if (this.byId.has(key(op.id))) return true;
    let pos = 0;
    if (op.parent) { const p = this.byId.get(key(op.parent)); if (!p) return false; pos = this.list.indexOf(p) + 1; }
    while (pos < this.list.length && greater(this.list[pos].id, op.id)) pos++;
    const e = { id: op.id, ch: op.ch, deleted: false };
    this.list.splice(pos, 0, e); this.byId.set(key(op.id), e);
    this.clock = Math.max(this.clock, op.id[0]);
    return true;
  }
}
