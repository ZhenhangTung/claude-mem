/**
 * EverMemOSProvider
 *
 * Memory provider adapter for EverMemOS (https://github.com/EverMind-AI/EverMemOS).
 * EverMemOS is an enterprise-grade intelligent memory platform for AI agents,
 * providing long-term, structured, and context-sensitive memory via HTTP APIs.
 *
 * API Reference:
 * - V1 Memory Controller: POST/GET/DELETE /api/v1/memories
 * - V3 Agentic API: POST /api/v3/agentic/memorize, /retrieve_lightweight, /retrieve_agentic
 *
 * This adapter maps claude-mem's MemoryProvider interface to EverMemOS REST endpoints.
 * Note: This is a reference implementation. Users must run their own EverMemOS instance
 * and configure the baseUrl, organizationId, and spaceId.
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
 * EverMemOS memory provider.
 *
 * Maps claude-mem operations to EverMemOS V1/V3 API endpoints.
 * Requires a running EverMemOS instance.
 */
export class EverMemOSProvider implements MemoryProvider, SearchProvider {
  private baseUrl: string;
  private organizationId: string;
  private spaceId: string;
  private apiKey?: string;

  constructor(config: MemoryProviderConfig) {
    if (!config.baseUrl) throw new Error('EverMemOS requires baseUrl');
    if (!config.organizationId) throw new Error('EverMemOS requires organizationId');
    if (!config.spaceId) throw new Error('EverMemOS requires spaceId');

    this.baseUrl = config.baseUrl.replace(/\/$/, '');
    this.organizationId = config.organizationId;
    this.spaceId = config.spaceId;
    this.apiKey = config.apiKey;
  }

  /** Build common headers for EverMemOS API requests */
  private getHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Organization-Id': this.organizationId,
      'X-Space-Id': this.spaceId,
    };
    if (this.apiKey) {
      headers['X-API-Key'] = this.apiKey;
    }
    return headers;
  }

  /** Make an HTTP request to the EverMemOS API */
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
      throw new Error(`EverMemOS API error ${response.status}: ${text}`);
    }
    return response.json();
  }

  // ── Lifecycle ──────────────────────────────────────────────────────

  async initialize(): Promise<void> {
    // Verify connectivity by checking the API
    try {
      await this.request('GET', '/api/v1/memories?limit=1');
      logger.info('MEMORY', 'EverMemOSProvider connected successfully');
    } catch (error) {
      logger.warn('MEMORY', `EverMemOSProvider connection check failed: ${error}`);
      throw new Error(`Failed to connect to EverMemOS at ${this.baseUrl}: ${error}`);
    }
  }

  async close(): Promise<void> {
    // HTTP-based provider, no persistent connections to close
    logger.info('MEMORY', 'EverMemOSProvider closed');
  }

  // ── Sessions ───────────────────────────────────────────────────────
  // EverMemOS uses conversation_meta for session management

  createSession(contentSessionId: string, project: string, userPrompt: string): number {
    // EverMemOS manages sessions via conversation metadata
    // Store synchronously via a blocking pattern for interface compatibility
    const timestamp = Date.now();
    // Use a hash of contentSessionId as numeric ID for interface compatibility
    const id = Math.abs(this.hashCode(contentSessionId));

    // Fire-and-forget: store conversation metadata asynchronously
    this.request('POST', '/api/v1/memories/conversation-meta', {
      group_id: project,
      message_id: contentSessionId,
      create_time: new Date(timestamp).toISOString(),
      sender: 'system',
      sender_name: 'claude-mem',
      content: userPrompt,
    }).catch(err => logger.warn('MEMORY', `Failed to create EverMemOS session: ${err}`));

    return id;
  }

  updateMemorySessionId(sessionDbId: number, memorySessionId: string | null): void {
    // EverMemOS uses its own session tracking; this is a no-op
    logger.debug('MEMORY', `EverMemOS: updateMemorySessionId is a no-op (sessionDbId=${sessionDbId})`);
  }

  ensureMemorySessionIdRegistered(sessionDbId: number, memorySessionId: string): void {
    // EverMemOS uses its own session tracking; this is a no-op
    logger.debug('MEMORY', `EverMemOS: ensureMemorySessionIdRegistered is a no-op`);
  }

  getSessionById(sessionDbId: number): SessionBasic | null {
    // EverMemOS doesn't support synchronous session lookup by numeric ID
    logger.warn('MEMORY', 'EverMemOS: getSessionById not supported for numeric IDs');
    return null;
  }

  // ── Observations ───────────────────────────────────────────────────
  // Map observations to EverMemOS memory messages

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

    // Build content from observation fields
    const contentParts: string[] = [];
    if (observation.title) contentParts.push(observation.title);
    if (observation.narrative) contentParts.push(observation.narrative);
    if (observation.facts.length > 0) contentParts.push(`Facts: ${observation.facts.join('; ')}`);

    // Fire-and-forget: store via EverMemOS V1 API
    this.request('POST', '/api/v1/memories', {
      group_id: project,
      message_id: `obs-${id}`,
      create_time: new Date(timestamp).toISOString(),
      sender: memorySessionId,
      sender_name: 'claude-mem',
      content: contentParts.join('\n'),
      metadata: {
        type: observation.type,
        concepts: observation.concepts,
        files_read: observation.files_read,
        files_modified: observation.files_modified,
        prompt_number: promptNumber,
        discovery_tokens: discoveryTokens,
      },
    }).catch(err => logger.warn('MEMORY', `Failed to store EverMemOS observation: ${err}`));

    return { id, createdAtEpoch: timestamp };
  }

  getObservationById(id: number): ObservationRecord | null {
    logger.warn('MEMORY', 'EverMemOS: getObservationById requires async retrieval - not supported in sync interface');
    return null;
  }

  getObservationsByIds(ids: number[], options?: GetObservationsByIdsOptions): ObservationRecord[] {
    logger.warn('MEMORY', 'EverMemOS: getObservationsByIds requires async retrieval - not supported in sync interface');
    return [];
  }

  getObservationsForSession(memorySessionId: string): ObservationSessionRow[] {
    logger.warn('MEMORY', 'EverMemOS: getObservationsForSession requires async retrieval');
    return [];
  }

  getRecentObservations(project: string, limit: number = 20): RecentObservationRow[] {
    logger.warn('MEMORY', 'EverMemOS: getRecentObservations requires async retrieval');
    return [];
  }

  getAllRecentObservations(limit: number = 100): AllRecentObservationRow[] {
    logger.warn('MEMORY', 'EverMemOS: getAllRecentObservations requires async retrieval');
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

    this.request('POST', '/api/v1/memories', {
      group_id: project,
      message_id: `summary-${id}`,
      create_time: new Date(timestamp).toISOString(),
      sender: memorySessionId,
      sender_name: 'claude-mem',
      content: contentParts.join('\n'),
      metadata: {
        type: 'session_summary',
        prompt_number: promptNumber,
        discovery_tokens: discoveryTokens,
      },
    }).catch(err => logger.warn('MEMORY', `Failed to store EverMemOS summary: ${err}`));

    return { id, createdAtEpoch: timestamp };
  }

  getRecentSummaries(project: string, limit: number = 10): RecentSummary[] {
    logger.warn('MEMORY', 'EverMemOS: getRecentSummaries requires async retrieval');
    return [];
  }

  getAllRecentSummaries(limit: number = 50): FullSummary[] {
    logger.warn('MEMORY', 'EverMemOS: getAllRecentSummaries requires async retrieval');
    return [];
  }

  // ── User Prompts ───────────────────────────────────────────────────

  getAllRecentUserPrompts(limit: number = 100): UserPromptRecord[] {
    logger.warn('MEMORY', 'EverMemOS: getAllRecentUserPrompts requires async retrieval');
    return [];
  }

  getLatestUserPrompt(contentSessionId: string): LatestPromptResult | null {
    logger.warn('MEMORY', 'EverMemOS: getLatestUserPrompt requires async retrieval');
    return null;
  }

  // ── Search (SearchProvider) ────────────────────────────────────────

  searchObservations(query: string | undefined, options?: SearchOptions): ObservationSearchResult[] {
    // EverMemOS search would use V3 agentic retrieval API
    logger.warn('MEMORY', 'EverMemOS: searchObservations requires async retrieval - use ChromaDB or async search');
    return [];
  }

  searchSessions(query: string | undefined, options?: SearchOptions): SessionSummarySearchResult[] {
    logger.warn('MEMORY', 'EverMemOS: searchSessions requires async retrieval');
    return [];
  }

  searchUserPrompts(query: string | undefined, options?: SearchOptions): UserPromptSearchResult[] {
    logger.warn('MEMORY', 'EverMemOS: searchUserPrompts requires async retrieval');
    return [];
  }

  findByConcept(concept: string, options?: SearchOptions): ObservationSearchResult[] {
    logger.warn('MEMORY', 'EverMemOS: findByConcept requires async retrieval');
    return [];
  }

  findByFile(filePath: string, options?: SearchOptions): {
    observations: ObservationSearchResult[];
    sessions: SessionSummarySearchResult[];
  } {
    logger.warn('MEMORY', 'EverMemOS: findByFile requires async retrieval');
    return { observations: [], sessions: [] };
  }

  findByType(
    type: ObservationRow['type'] | ObservationRow['type'][],
    options?: SearchOptions
  ): ObservationSearchResult[] {
    logger.warn('MEMORY', 'EverMemOS: findByType requires async retrieval');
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
