"""Stand-in for the Unix-only pwd module on Windows (ADR 021).

searx.valkeydb imports pwd at the top but only calls it when a Valkey server is configured, which LearnAIng never does
(settings.yml: valkey.url false). Shipping this file keeps SearXNG's own sources unmodified.
"""
