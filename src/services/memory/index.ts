/**
 * Memory Provider Module
 *
 * Product-neutral memory storage abstraction for claude-mem.
 * Supports multiple backends: SQLite (default), EverMemOS, mem0.
 *
 * Usage:
 * ```typescript
 * import { createMemoryProvider, type MemoryProvider, type SearchProvider } from './services/memory';
 *
 * // Create a provider
 * const provider = createMemoryProvider({ type: 'sqlite' });
 * await provider.initialize();
 *
 * // Use it
 * provider.storeObservation(sessionId, project, observation);
 * const results = provider.searchObservations(undefined, { project: 'my-project' });
 *
 * // Clean up
 * await provider.close();
 * ```
 */

// Interfaces
export type { MemoryProvider, SearchProvider } from './MemoryProvider.js';

// Types
export type { MemoryProviderConfig } from './types.js';

// Implementations
export { SQLiteMemoryProvider } from './SQLiteMemoryProvider.js';
export { EverMemOSProvider } from './EverMemOSProvider.js';
export { Mem0Provider } from './Mem0Provider.js';

// Factory
export { createMemoryProvider, createMemoryProviderFromEnv, type FullMemoryProvider } from './MemoryProviderFactory.js';
