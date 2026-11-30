import type { Kind } from '../main/providers'
import type { SearchKind } from '../main/search'

/** Known services: the settings form pre-fills from these; local ones are probed by "find local servers". */
export const presets: { name: string; kind: Kind; base_url: string; local?: true }[] = [
  { name: 'OpenAI', kind: 'openai-compatible', base_url: 'https://api.openai.com/v1' },
  { name: 'Anthropic', kind: 'anthropic', base_url: 'https://api.anthropic.com/v1' },
  { name: 'Google Gemini', kind: 'gemini', base_url: 'https://generativelanguage.googleapis.com/v1beta' },
  { name: 'OpenRouter', kind: 'openai-compatible', base_url: 'https://openrouter.ai/api/v1' },
  // 127.0.0.1, not localhost: these servers listen on IPv4 only.
  { name: 'Ollama', kind: 'openai-compatible', base_url: 'http://127.0.0.1:11434/v1', local: true },
  { name: 'LM Studio', kind: 'openai-compatible', base_url: 'http://127.0.0.1:1234/v1', local: true }
]

/** Search engines: Brave's API endpoint, and where a SearXNG started on this machine usually listens. */
export const searchPresets: Record<SearchKind, { name: string; base_url: string }> = {
  searxng: { name: 'SearXNG', base_url: 'http://127.0.0.1:8888' },
  brave: { name: 'Brave Search API', base_url: 'https://api.search.brave.com/res/v1' }
}

/**
 * The SearXNG address versions before the built-in engine (ADR 021) pre-filled: often saved with no server behind it,
 * but possibly the user's own SearXNG. Never replaced by the app: the user is told, and chooses.
 */
export const isOldSearxngDefault = (engine: { kind: string; base_url: string } | null): boolean =>
  engine?.kind === 'searxng' && ['http://127.0.0.1:8888', 'http://localhost:8888'].includes(engine.base_url.replace(/\/+$/, ''))
