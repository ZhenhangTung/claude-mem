/**
 * MemoryProvider Interface
 *
 * Product-neutral abstraction for memory storage backends.
 * This interface defines the contract that all memory providers must implement,
 * enabling claude-mem to work with different memory systems:
 * - SQLite (built-in, default)
 * - EverMemOS (https://github.com/EverMind-AI/EverMemOS)
 * - mem0 (https://github.com/mem0ai/mem0)
 *
 * Design Principles:
 * - Operations mirror the existing SessionStore/SessionSearch CRUD patterns
 * - Search operations are separated into a SearchProvider interface
 * - All methods use product-neutral types from ./types.ts
 * - Implementations handle mapping to/from their native formats
 */

import type { ObservationInput, StoreObservationResult } from '../sqlite/observations/types.js';
import type { SummaryInput, StoreSummaryResult } from '../sqlite/summaries/types.js';
import type {
  ObservationRow,
  SessionSummaryRow,
  ObservationSearchResult,
  SessionSummarySearchResult,
  UserPromptSearchResult,
  SearchOptions,
} from '../sqlite/types.js';
import type { ObservationRecord, SdkSessionRecord, UserPromptRecord, LatestPromptResult } from '../../types/database.js';
import type { ObservationSessionRow, AllRecentObservationRow, RecentObservationRow, GetObservationsByIdsOptions } from '../sqlite/observations/types.js';
import type { RecentSummary, FullSummary, SessionSummary, GetByIdsOptions } from '../sqlite/summaries/types.js';
import type { SessionBasic } from '../sqlite/sessions/types.js';

/**
 * Core memory storage provider interface.
 * Handles CRUD operations for observations, summaries, sessions, and prompts.
 */
export interface MemoryProvider {
  // ── Lifecycle ──────────────────────────────────────────────────────

  /** Initialize the provider (open connections, run migrations, etc.) */
  initialize(): Promise<void>;

  /** Close the provider and release resources */
  close(): Promise<void>;

  // ── Sessions ───────────────────────────────────────────────────────

  /** Create or retrieve an SDK session (idempotent) */
  createSession(contentSessionId: string, project: string, userPrompt: string): number;

  /** Update the memory session ID for a session */
  updateMemorySessionId(sessionDbId: number, memorySessionId: string | null): void;

  /** Ensure memory session ID is registered (for FK validation) */
  ensureMemorySessionIdRegistered(sessionDbId: number, memorySessionId: string): void;

  /** Get a session by its database ID */
  getSessionById(sessionDbId: number): SessionBasic | null;

  // ── Observations ───────────────────────────────────────────────────

  /** Store a new observation */
  storeObservation(
    memorySessionId: string,
    project: string,
    observation: ObservationInput,
    promptNumber?: number,
    discoveryTokens?: number,
    overrideTimestampEpoch?: number
  ): StoreObservationResult;

  /** Get a single observation by ID */
  getObservationById(id: number): ObservationRecord | null;

  /** Get observations by array of IDs with filtering */
  getObservationsByIds(ids: number[], options?: GetObservationsByIdsOptions): ObservationRecord[];

  /** Get observations for a specific session */
  getObservationsForSession(memorySessionId: string): ObservationSessionRow[];

  /** Get recent observations for a project */
  getRecentObservations(project: string, limit?: number): RecentObservationRow[];

  /** Get recent observations across all projects */
  getAllRecentObservations(limit?: number): AllRecentObservationRow[];

  // ── Summaries ──────────────────────────────────────────────────────

  /** Store a session summary */
  storeSummary(
    memorySessionId: string,
    project: string,
    summary: SummaryInput,
    promptNumber?: number,
    discoveryTokens?: number,
    overrideTimestampEpoch?: number
  ): StoreSummaryResult;

  /** Get recent summaries for a project */
  getRecentSummaries(project: string, limit?: number): RecentSummary[];

  /** Get recent summaries across all projects */
  getAllRecentSummaries(limit?: number): FullSummary[];

  // ── User Prompts ───────────────────────────────────────────────────

  /** Get recent user prompts across all projects */
  getAllRecentUserPrompts(limit?: number): UserPromptRecord[];

  /** Get the latest user prompt for Chroma sync */
  getLatestUserPrompt(contentSessionId: string): LatestPromptResult | null;
}

/**
 * Search provider interface.
 * Handles search/filter operations across memory entities.
 * Separated from MemoryProvider to allow independent search backends (e.g., ChromaDB).
 */
export interface SearchProvider {
  /** Initialize the search provider */
  initialize(): Promise<void>;

  /** Close the search provider */
  close(): Promise<void>;

  /** Search observations with filters (no text query - use vector search for that) */
  searchObservations(query: string | undefined, options?: SearchOptions): ObservationSearchResult[];

  /** Search session summaries with filters */
  searchSessions(query: string | undefined, options?: SearchOptions): SessionSummarySearchResult[];

  /** Search user prompts with filters */
  searchUserPrompts(query: string | undefined, options?: SearchOptions): UserPromptSearchResult[];

  /** Find observations by concept tag */
  findByConcept(concept: string, options?: SearchOptions): ObservationSearchResult[];

  /** Find observations and summaries by file path */
  findByFile(filePath: string, options?: SearchOptions): {
    observations: ObservationSearchResult[];
    sessions: SessionSummarySearchResult[];
  };

  /** Find observations by type */
  findByType(
    type: ObservationRow['type'] | ObservationRow['type'][],
    options?: SearchOptions
  ): ObservationSearchResult[];
}
