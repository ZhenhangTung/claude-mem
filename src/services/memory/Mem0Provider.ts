/**
 * Mem0Provider
 *
 * Memory provider adapter for mem0 (https://github.com/mem0ai/mem0).
 * mem0 provides a universal memory layer for AI agents with both hosted
 * (MemoryClient) and self-hosted (Memory) options via REST API.
 *
 * API Reference:
 * - Add memories: POST /v1/memories/
 * - Search memories: POST /v1/memories/search/
 * - Get memories: GET /v1/memories/
 * - Get memory by ID: GET /v1/memories/{id}/
 * - Delete memory: DELETE /v1/memories/{id}/
 *
 * This adapter maps claude-mem's MemoryProvider interface to mem0 REST endpoints.
 * Supports both the hosted platform (api.mem0.ai) and self-hosted instances.
 */

import type { MemoryProvider, SearchProvider } from './MemoryProvider.js';
import type { MemoryProviderConfig } from './types.js';
import type { ObservationInput, StoreObservationResult, ObservationSessionRow, AllRecentObservationRow, RecentObservationRow, GetObservationsByIdsOptions } from '../sqlite/observations/types.js';
import type { SummaryInput, StoreSummaryResult, RecentSummary, FullSummary } from '../sqlite/summaries/types.js';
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
 * mem0 memory provider.
 *
 * Maps claude-mem operations to mem0 REST API endpoints.
 * Works with both hosted (api.mem0.ai) and self-hosted mem0 instances.
 */
export class Mem0Provider implements MemoryProvider, SearchProvider {
  private baseUrl: string;
  private apiKey: string;
  private orgId?: string;
  private projectId?: string;
  private userId: string;

  constructor(config: MemoryProviderConfig) {
    if (!config.apiKey) throw new Error('mem0 requires apiKey');

    this.baseUrl = (config.baseUrl || 'https://api.mem0.ai').replace(/\/$/, '');
    this.apiKey = config.apiKey;
    this.orgId = config.mem0OrgId;
    this.projectId = config.mem0ProjectId;
    this.userId = config.mem0UserId || 'claude-mem-default';
  }

  /** Build common headers for mem0 API requests */
  private getHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Authorization': `Token ${this.apiKey}`,
    };
    if (this.orgId) {
      headers['x-org-id'] = this.orgId;
    }
    if (this.projectId) {
      headers['x-project-id'] = this.projectId;
    }
    return headers;
  }

  /** Make an HTTP request to the mem0 API */
  private async request(method: string, path: string, body?: unknown): Promise<unknown> {
    const url = `${this.baseUrl}${path}`;
    const options: RequestInit = {
      method,
      headers: this.getHeaders(),
    };
    if (body) {
      options.body = JSON.stringify(body);
    }

    const response = await fetch(url, options);
    if (!response.ok) {
      const text = await response.text().catch(() => 'unknown error');
      throw new Error(`mem0 API error ${response.status}: ${text}`);
    }
    return response.json();
  }

  // ── Lifecycle ──────────────────────────────────────────────────────

  async initialize(): Promise<void> {
    try {
      // Verify connectivity
      await this.request('GET', '/v1/memories/?user_id=' + encodeURIComponent(this.userId) + '&page_size=1');
      logger.info('MEMORY', 'Mem0Provider connected successfully');
    } catch (error) {
      logger.warn('MEMORY', `Mem0Provider connection check failed: ${error}`);
      throw new Error(`Failed to connect to mem0 at ${this.baseUrl}: ${error}`);
    }
  }

  async close(): Promise<void> {
    // HTTP-based provider, no persistent connections to close
    logger.info('MEMORY', 'Mem0Provider closed');
  }

  // ── Sessions ───────────────────────────────────────────────────────
  // mem0 doesn't have explicit session management; we use metadata to track sessions

  createSession(contentSessionId: string, project: string, userPrompt: string): number {
    const timestamp = Date.now();
    const id = Math.abs(this.hashCode(contentSessionId));

    // Store session start as a memory
    this.request('POST', '/v1/memories/', {
      messages: [
        { role: 'user', content: userPrompt },
        { role: 'assistant', content: `Session started for project: ${project}` },
      ],
      user_id: this.userId,
      metadata: {
        claude_mem_type: 'session',
        content_session_id: contentSessionId,
        project,
        session_db_id: id,
      },
    }).catch(err => logger.warn('MEMORY', `Failed to create mem0 session: ${err}`));

    return id;
  }

  updateMemorySessionId(sessionDbId: number, memorySessionId: string | null): void {
    // mem0 doesn't have a separate memory session ID concept; this is a no-op
    logger.debug('MEMORY', `mem0: updateMemorySessionId is a no-op (sessionDbId=${sessionDbId})`);
  }

  ensureMemorySessionIdRegistered(sessionDbId: number, memorySessionId: string): void {
    // mem0 doesn't require FK validation; this is a no-op
    logger.debug('MEMORY', `mem0: ensureMemorySessionIdRegistered is a no-op`);
  }

  getSessionById(sessionDbId: number): SessionBasic | null {
    logger.warn('MEMORY', 'mem0: getSessionById not supported for numeric IDs');
    return null;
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
    const timestamp = overrideTimestampEpoch ?? Date.now();
    const id = Math.abs(this.hashCode(`${memorySessionId}-${timestamp}-${Math.random()}`));

    // Build conversation-style messages for mem0
    const contentParts: string[] = [];
    if (observation.title) contentParts.push(observation.title);
    if (observation.narrative) contentParts.push(observation.narrative);
    if (observation.facts.length > 0) contentParts.push(`Facts: ${observation.facts.join('; ')}`);
    if (observation.concepts.length > 0) contentParts.push(`Concepts: ${observation.concepts.join(', ')}`);

    this.request('POST', '/v1/memories/', {
      messages: [
        { role: 'user', content: `[${observation.type}] ${observation.title || 'Observation'}` },
        { role: 'assistant', content: contentParts.join('\n') },
      ],
      user_id: this.userId,
      metadata: {
        claude_mem_type: 'observation',
        observation_type: observation.type,
        project,
        memory_session_id: memorySessionId,
        concepts: observation.concepts,
        files_read: observation.files_read,
        files_modified: observation.files_modified,
        prompt_number: promptNumber,
        discovery_tokens: discoveryTokens,
        claude_mem_id: id,
      },
    }).catch(err => logger.warn('MEMORY', `Failed to store mem0 observation: ${err}`));

    return { id, createdAtEpoch: timestamp };
  }

  getObservationById(id: number): ObservationRecord | null {
    logger.warn('MEMORY', 'mem0: getObservationById requires async retrieval - not supported in sync interface');
    return null;
  }

  getObservationsByIds(ids: number[], options?: GetObservationsByIdsOptions): ObservationRecord[] {
    logger.warn('MEMORY', 'mem0: getObservationsByIds requires async retrieval');
    return [];
  }

  getObservationsForSession(memorySessionId: string): ObservationSessionRow[] {
    logger.warn('MEMORY', 'mem0: getObservationsForSession requires async retrieval');
    return [];
  }

  getRecentObservations(project: string, limit: number = 20): RecentObservationRow[] {
    logger.warn('MEMORY', 'mem0: getRecentObservations requires async retrieval');
    return [];
  }

  getAllRecentObservations(limit: number = 100): AllRecentObservationRow[] {
    logger.warn('MEMORY', 'mem0: getAllRecentObservations requires async retrieval');
    return [];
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
    const timestamp = overrideTimestampEpoch ?? Date.now();
    const id = Math.abs(this.hashCode(`${memorySessionId}-summary-${timestamp}`));

    const contentParts: string[] = [];
    if (summary.request) contentParts.push(`Request: ${summary.request}`);
    if (summary.investigated) contentParts.push(`Investigated: ${summary.investigated}`);
    if (summary.learned) contentParts.push(`Learned: ${summary.learned}`);
    if (summary.completed) contentParts.push(`Completed: ${summary.completed}`);
    if (summary.next_steps) contentParts.push(`Next Steps: ${summary.next_steps}`);

    this.request('POST', '/v1/memories/', {
      messages: [
        { role: 'user', content: `Session summary for: ${summary.request || 'session'}` },
        { role: 'assistant', content: contentParts.join('\n') },
      ],
      user_id: this.userId,
      metadata: {
        claude_mem_type: 'session_summary',
        project,
        memory_session_id: memorySessionId,
        prompt_number: promptNumber,
        discovery_tokens: discoveryTokens,
        claude_mem_id: id,
      },
    }).catch(err => logger.warn('MEMORY', `Failed to store mem0 summary: ${err}`));

    return { id, createdAtEpoch: timestamp };
  }

  getRecentSummaries(project: string, limit: number = 10): RecentSummary[] {
    logger.warn('MEMORY', 'mem0: getRecentSummaries requires async retrieval');
    return [];
  }

  getAllRecentSummaries(limit: number = 50): FullSummary[] {
    logger.warn('MEMORY', 'mem0: getAllRecentSummaries requires async retrieval');
    return [];
  }

  // ── User Prompts ───────────────────────────────────────────────────

  getAllRecentUserPrompts(limit: number = 100): UserPromptRecord[] {
    logger.warn('MEMORY', 'mem0: getAllRecentUserPrompts requires async retrieval');
    return [];
  }

  getLatestUserPrompt(contentSessionId: string): LatestPromptResult | null {
    logger.warn('MEMORY', 'mem0: getLatestUserPrompt requires async retrieval');
    return null;
  }

  // ── Search (SearchProvider) ────────────────────────────────────────

  searchObservations(query: string | undefined, options?: SearchOptions): ObservationSearchResult[] {
    // mem0 search would use POST /v1/memories/search/
    logger.warn('MEMORY', 'mem0: searchObservations requires async retrieval - use ChromaDB or async search');
    return [];
  }

  searchSessions(query: string | undefined, options?: SearchOptions): SessionSummarySearchResult[] {
    logger.warn('MEMORY', 'mem0: searchSessions requires async retrieval');
    return [];
  }

  searchUserPrompts(query: string | undefined, options?: SearchOptions): UserPromptSearchResult[] {
    logger.warn('MEMORY', 'mem0: searchUserPrompts requires async retrieval');
    return [];
  }

  findByConcept(concept: string, options?: SearchOptions): ObservationSearchResult[] {
    logger.warn('MEMORY', 'mem0: findByConcept requires async retrieval');
    return [];
  }

  findByFile(filePath: string, options?: SearchOptions): {
    observations: ObservationSearchResult[];
    sessions: SessionSummarySearchResult[];
  } {
    logger.warn('MEMORY', 'mem0: findByFile requires async retrieval');
    return { observations: [], sessions: [] };
  }

  findByType(
    type: ObservationRow['type'] | ObservationRow['type'][],
    options?: SearchOptions
  ): ObservationSearchResult[] {
    logger.warn('MEMORY', 'mem0: findByType requires async retrieval');
    return [];
  }

  // ── Utility ────────────────────────────────────────────────────────

  /** Simple hash code for generating numeric IDs from strings */
  private hashCode(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    return hash;
  }
}
