/**
 * Memory Provider Types
 *
 * Product-neutral type definitions for the memory provider abstraction layer.
 * These types decouple the memory storage interface from any specific backend
 * (SQLite, EverMemOS, mem0, etc.).
 */

// Re-export existing types that are already product-neutral
export type { ObservationInput, StoreObservationResult } from '../sqlite/observations/types.js';
export type { SummaryInput, StoreSummaryResult } from '../sqlite/summaries/types.js';
export type {
  ObservationRow,
  SessionSummaryRow,
  UserPromptRow,
  SDKSessionRow,
  ObservationSearchResult,
  SessionSummarySearchResult,
  UserPromptSearchResult,
  SearchOptions,
  SearchFilters,
  DateRange,
} from '../sqlite/types.js';
export type { ObservationRecord, SdkSessionRecord, SessionSummaryRecord, UserPromptRecord } from '../../types/database.js';
export type { ObservationSessionRow, AllRecentObservationRow, RecentObservationRow } from '../sqlite/observations/types.js';
export type { RecentSummary, FullSummary, SessionSummary } from '../sqlite/summaries/types.js';
export type { SessionBasic } from '../sqlite/sessions/types.js';

/**
 * Configuration for connecting to a memory provider
 */
export interface MemoryProviderConfig {
  /** Provider type identifier */
  type: 'sqlite' | 'evermemos' | 'mem0';

  /** SQLite-specific: path to database file */
  dbPath?: string;

  /** HTTP-based providers: base URL for the API */
  baseUrl?: string;

  /** HTTP-based providers: API key for authentication */
  apiKey?: string;

  /** EverMemOS-specific: organization ID */
  organizationId?: string;

  /** EverMemOS-specific: space ID */
  spaceId?: string;

  /** mem0-specific: organization ID */
  mem0OrgId?: string;

  /** mem0-specific: project ID */
  mem0ProjectId?: string;

  /** mem0-specific: user ID for memory scoping */
  mem0UserId?: string;
}
