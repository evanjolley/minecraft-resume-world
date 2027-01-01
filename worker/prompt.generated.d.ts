// Types for the gitignored prompt.generated.js (built from corpus/), so lint sees the same types with or without it.
export interface Chunk { id: string; label: string; source: string; text: string; context: string }
export const BM25_INDEX: { ids: string[]; tf: Record<string, number>[]; len: number[]; df: Record<string, number>; avg: number }
export const CHUNKS: Chunk[] | undefined
export const COMP_PATTERNS: string[]
export const GATE_LINE: string
export const IS_STUB: boolean | undefined
export const SYSTEM_PROMPT: string
export const WITHHELD_TERMS: string[]
