/**
 * MemoryProviderFactory
 *
 * Factory for creating memory provider instances based on configuration.
 * Supports product-neutral provider selection via settings or environment variables.
 *
 * Supported providers:
 * - 'sqlite' (default): Built-in SQLite storage
 * - 'evermemos': EverMemOS (https://github.com/EverMind-AI/EverMemOS)
 * - 'mem0': mem0 (https://github.com/mem0ai/mem0)
 */

import type { MemoryProvider, SearchProvider } from './MemoryProvider.js';
import type { MemoryProviderConfig } from './types.js';
import { SQLiteMemoryProvider } from './SQLiteMemoryProvider.js';
import { EverMemOSProvider } from './EverMemOSProvider.js';
import { Mem0Provider } from './Mem0Provider.js';
import { logger } from '../../utils/logger.js';

/**
 * Combined interface when a provider implements both storage and search.
 */
export type FullMemoryProvider = MemoryProvider & SearchProvider;

/**
 * Create a memory provider based on configuration.
 *
 * @param config - Provider configuration. If not provided, defaults to SQLite.
 * @returns An initialized MemoryProvider (and SearchProvider for unified providers)
 *
 * @example
 * ```typescript
 * // Default SQLite provider
 * const provider = createMemoryProvider({ type: 'sqlite' });
 *
 * // EverMemOS provider
 * const provider = createMemoryProvider({
 *   type: 'evermemos',
 *   baseUrl: 'http://localhost:8080',
 *   organizationId: 'org_123',
 *   spaceId: 'space_456',
 * });
 *
 * // mem0 provider
 * const provider = createMemoryProvider({
 *   type: 'mem0',
 *   apiKey: 'your-api-key',
 *   mem0UserId: 'user_123',
 * });
 * ```
 */
export function createMemoryProvider(config: MemoryProviderConfig): FullMemoryProvider {
  switch (config.type) {
    case 'sqlite':
      logger.info('MEMORY', 'Creating SQLite memory provider');
      return new SQLiteMemoryProvider(config.dbPath);

    case 'evermemos':
      logger.info('MEMORY', `Creating EverMemOS memory provider (${config.baseUrl})`);
      return new EverMemOSProvider(config);

    case 'mem0':
      logger.info('MEMORY', `Creating mem0 memory provider (${config.baseUrl || 'api.mem0.ai'})`);
      return new Mem0Provider(config);

    default:
      logger.warn('MEMORY', `Unknown provider type '${config.type}', falling back to SQLite`);
      return new SQLiteMemoryProvider(config.dbPath);
  }
}

/**
 * Create a memory provider from environment variables and settings.
 *
 * Reads configuration from:
 * - CLAUDE_MEM_MEMORY_PROVIDER: 'sqlite' | 'evermemos' | 'mem0'
 * - CLAUDE_MEM_EVERMEMOS_BASE_URL: EverMemOS API base URL
 * - CLAUDE_MEM_EVERMEMOS_API_KEY: EverMemOS API key
 * - CLAUDE_MEM_EVERMEMOS_ORG_ID: EverMemOS organization ID
 * - CLAUDE_MEM_EVERMEMOS_SPACE_ID: EverMemOS space ID
 * - CLAUDE_MEM_MEM0_API_KEY: mem0 API key
 * - CLAUDE_MEM_MEM0_BASE_URL: mem0 API base URL (optional, defaults to hosted)
 * - CLAUDE_MEM_MEM0_ORG_ID: mem0 organization ID
 * - CLAUDE_MEM_MEM0_PROJECT_ID: mem0 project ID
 * - CLAUDE_MEM_MEM0_USER_ID: mem0 user ID
 */
export function createMemoryProviderFromEnv(): FullMemoryProvider {
  const providerType = (process.env.CLAUDE_MEM_MEMORY_PROVIDER || 'sqlite') as MemoryProviderConfig['type'];

  const config: MemoryProviderConfig = {
    type: providerType,
    // EverMemOS settings
    baseUrl: process.env.CLAUDE_MEM_EVERMEMOS_BASE_URL || process.env.CLAUDE_MEM_MEM0_BASE_URL,
    apiKey: process.env.CLAUDE_MEM_EVERMEMOS_API_KEY || process.env.CLAUDE_MEM_MEM0_API_KEY,
    organizationId: process.env.CLAUDE_MEM_EVERMEMOS_ORG_ID,
    spaceId: process.env.CLAUDE_MEM_EVERMEMOS_SPACE_ID,
    // mem0 settings
    mem0OrgId: process.env.CLAUDE_MEM_MEM0_ORG_ID,
    mem0ProjectId: process.env.CLAUDE_MEM_MEM0_PROJECT_ID,
    mem0UserId: process.env.CLAUDE_MEM_MEM0_USER_ID,
  };

  return createMemoryProvider(config);
}
