// Where motions are kept: IndexedDB in the phone's browser (survives between sessions), or memory if
// the browser blocks storage (private tabs). Same interface either way.
import type { Motion } from './motion.ts'

export interface MotionStore {
  readonly persistent: boolean
  list(): Promise<Motion[]>
  save(m: Motion): Promise<void>
  remove(name: string): Promise<void>
}

export class MemoryStore implements MotionStore {
  readonly persistent = false
  private items = new Map<string, Motion>()
  async list() {
    return [...this.items.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }
  async save(m: Motion) {
    this.items.set(m.name, m)
  }
  async remove(name: string) {
    this.items.delete(name)
  }
}

const DB = 'sixeyes-drive'
const TABLE = 'motions'

export class IndexedDbStore implements MotionStore {
  readonly persistent = true
  private constructor(private db: IDBDatabase) {}

  static open(): Promise<IndexedDbStore> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1)
      req.onupgradeneeded = () => req.result.createObjectStore(TABLE, { keyPath: 'name' })
      req.onsuccess = () => resolve(new IndexedDbStore(req.result))
      req.onerror = () => reject(req.error)
    })
  }

  private run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const req = fn(this.db.transaction(TABLE, mode).objectStore(TABLE))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }
  async list() {
    const all = await this.run('readonly', (s) => s.getAll() as IDBRequest<Motion[]>)
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }
  async save(m: Motion) {
    await this.run('readwrite', (s) => s.put(m))
  }
  async remove(name: string) {
    await this.run('readwrite', (s) => s.delete(name))
  }
}

export async function openStore(): Promise<MotionStore> {
  try {
    return await IndexedDbStore.open()
  } catch {
    return new MemoryStore()
  }
}
