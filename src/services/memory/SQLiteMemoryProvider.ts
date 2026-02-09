/**
 * SQLiteMemoryProvider
 *
 * Default memory provider implementation that wraps the existing
 * SessionStore and SessionSearch classes. This preserves full backward
 * compatibility while conforming to the MemoryProvider/SearchProvider interfaces.
 */

import type { MemoryProvider, SearchProvider } from './MemoryProvider.js';
import { SessionStore } from '../sqlite/SessionStore.js';
import { SessionSearch } from '../sqlite/SessionSearch.js';
import type { ObservationInput, StoreObservationResult, ObservationSessionRow, AllRecentObservationRow, RecentObservationRow, GetObservationsByIdsOptions } from '../sqlite/observations/types.js';
import type { SummaryInput, StoreSummaryResult, RecentSummary, FullSummary, GetByIdsOptions } from '../sqlite/summaries/types.js';
import type { SessionBasic } from '../sqlite/sessions/types.js';
import type {
  ObservationRow,
  ObservationSearchResult,
  SessionSummarySearchResult,
  UserPromptSearchResult,
  SearchOptions,
} from '../sqlite/types.js';
import type { ObservationRecord, UserPromptRecord, LatestPromptResult } from '../../types/database.js';
import { logger } from '../../utils/logger.js';

/**
 * SQLite-backed memory provider.
 * Delegates all operations to the existing SessionStore and SessionSearch classes.
 */
export class SQLiteMemoryProvider implements MemoryProvider, SearchProvider {
  private sessionStore: SessionStore | null = null;
  private sessionSearch: SessionSearch | null = null;
  private dbPath?: string;

  constructor(dbPath?: string) {
    this.dbPath = dbPath;
  }

  // ── Lifecycle ──────────────────────────────────────────────────────

  async initialize(): Promise<void> {
    this.sessionStore = this.dbPath ? new SessionStore(this.dbPath) : new SessionStore();
    this.sessionSearch = this.dbPath ? new SessionSearch(this.dbPath) : new SessionSearch();
    logger.info('MEMORY', 'SQLiteMemoryProvider initialized');
  }

  async close(): Promise<void> {
    if (this.sessionStore) {
      this.sessionStore.close();
      this.sessionStore = null;
    }
    if (this.sessionSearch) {
      this.sessionSearch.close();
      this.sessionSearch = null;
    }
    logger.info('MEMORY', 'SQLiteMemoryProvider closed');
  }

  // ── Internal accessors ─────────────────────────────────────────────

  /** Get the underlying SessionStore (for advanced operations not in the interface) */
  getSessionStore(): SessionStore {
    if (!this.sessionStore) throw new Error('SQLiteMemoryProvider not initialized');
    return this.sessionStore;
  }

  /** Get the underlying SessionSearch (for advanced operations not in the interface) */
  getSessionSearch(): SessionSearch {
    if (!this.sessionSearch) throw new Error('SQLiteMemoryProvider not initialized');
    return this.sessionSearch;
  }

  // ── Sessions ───────────────────────────────────────────────────────

  createSession(contentSessionId: string, project: string, userPrompt: string): number {
    return this.getSessionStore().createSDKSession(contentSessionId, project, userPrompt);
  }

  updateMemorySessionId(sessionDbId: number, memorySessionId: string | null): void {
    this.getSessionStore().updateMemorySessionId(sessionDbId, memorySessionId);
  }

  ensureMemorySessionIdRegistered(sessionDbId: number, memorySessionId: string): void {
    this.getSessionStore().ensureMemorySessionIdRegistered(sessionDbId, memorySessionId);
  }

  getSessionById(sessionDbId: number): SessionBasic | null {
    return this.getSessionStore().getSessionById(sessionDbId) || null;
  }

  // ── Observations ───────────────────────────────────────────────────

  storeObservation(
    memorySessionId: string,
    project: string,
    observation: ObservationInput,
    promptNumber?: number,
    discoveryTokens: number = 0,
    overrideTimestampEpoch?: number
  ): StoreObservationResult {
    return this.getSessionStore().storeObservation(
      memorySessionId, project, observation, promptNumber, discoveryTokens, overrideTimestampEpoch
    );
  }

  getObservationById(id: number): ObservationRecord | null {
    return this.getSessionStore().getObservationById(id);
  }

  getObservationsByIds(ids: number[], options?: GetObservationsByIdsOptions): ObservationRecord[] {
    return this.getSessionStore().getObservationsByIds(ids, options);
  }

  getObservationsForSession(memorySessionId: string): ObservationSessionRow[] {
    return this.getSessionStore().getObservationsForSession(memorySessionId);
  }

  getRecentObservations(project: string, limit: number = 20): RecentObservationRow[] {
    return this.getSessionStore().getRecentObservations(project, limit);
  }

  getAllRecentObservations(limit: number = 100): AllRecentObservationRow[] {
    return this.getSessionStore().getAllRecentObservations(limit);
  }

  // ── Summaries ──────────────────────────────────────────────────────

  storeSummary(
    memorySessionId: string,
    project: string,
    summary: SummaryInput,
    promptNumber?: number,
    discoveryTokens: number = 0,
    overrideTimestampEpoch?: number
  ): StoreSummaryResult {
    return this.getSessionStore().storeSummary(
      memorySessionId, project, summary, promptNumber, discoveryTokens, overrideTimestampEpoch
    );
  }

  getRecentSummaries(project: string, limit: number = 10): RecentSummary[] {
    return this.getSessionStore().getRecentSummaries(project, limit) as RecentSummary[];
  }

  getAllRecentSummaries(limit: number = 50): FullSummary[] {
    return this.getSessionStore().getAllRecentSummaries(limit) as FullSummary[];
  }

  // ── User Prompts ───────────────────────────────────────────────────

  getAllRecentUserPrompts(limit: number = 100): UserPromptRecord[] {
    return this.getSessionStore().getAllRecentUserPrompts(limit) as UserPromptRecord[];
  }

  getLatestUserPrompt(contentSessionId: string): LatestPromptResult | null {
    return this.getSessionStore().getLatestUserPrompt(contentSessionId) || null;
  }

  // ── Search (SearchProvider) ────────────────────────────────────────

  searchObservations(query: string | undefined, options?: SearchOptions): ObservationSearchResult[] {
    return this.getSessionSearch().searchObservations(query, options);
  }

  searchSessions(query: string | undefined, options?: SearchOptions): SessionSummarySearchResult[] {
    return this.getSessionSearch().searchSessions(query, options);
  }

  searchUserPrompts(query: string | undefined, options?: SearchOptions): UserPromptSearchResult[] {
    return this.getSessionSearch().searchUserPrompts(query, options);
  }

  findByConcept(concept: string, options?: SearchOptions): ObservationSearchResult[] {
    return this.getSessionSearch().findByConcept(concept, options);
  }

  findByFile(filePath: string, options?: SearchOptions): {
    observations: ObservationSearchResult[];
    sessions: SessionSummarySearchResult[];
  } {
    return this.getSessionSearch().findByFile(filePath, options);
  }

  findByType(
    type: ObservationRow['type'] | ObservationRow['type'][],
    options?: SearchOptions
  ): ObservationSearchResult[] {
    return this.getSessionSearch().findByType(type, options);
  }
}
