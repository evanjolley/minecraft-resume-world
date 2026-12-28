/* Durable Object namespaces over a Map, for running the guard in Node. */
export function mapStorage() {
  const m = new Map()
  return {
    get: async (k) => structuredClone(m.get(k)),
    put: async (k, v) => { m.set(k, structuredClone(v)) },
    delete: async (k) => m.delete(k),
    list: async ({ prefix = '', reverse = false, limit = Infinity } = {}) => {
      let keys = [...m.keys()].filter((k) => k.startsWith(prefix)).sort()
      if (reverse) keys.reverse()
      return new Map(keys.slice(0, limit).map((k) => [k, structuredClone(m.get(k))]))
    },
  }
}

export function fakeNamespace(Cls) {
  const objects = new Map()
  return {
    idFromName: (n) => n,
    get(id) {
      if (!objects.has(id)) objects.set(id, new Cls({ storage: mapStorage() }, {}))
      const o = objects.get(id)
      return { fetch: (url, init) => o.fetch(new Request(url, init)) }
    },
  }
}
