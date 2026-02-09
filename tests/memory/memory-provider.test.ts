/**
 * Memory Provider tests
 *
 * Tests for the memory provider abstraction layer:
 * - MemoryProviderFactory: provider creation and selection
 * - SQLiteMemoryProvider: wraps existing SQLite implementation
 * - Interface conformance checks
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { createMemoryProvider } from '../../src/services/memory/MemoryProviderFactory.js';
import { SQLiteMemoryProvider } from '../../src/services/memory/SQLiteMemoryProvider.js';
import type { MemoryProvider, SearchProvider } from '../../src/services/memory/MemoryProvider.js';
import type { MemoryProviderConfig } from '../../src/services/memory/types.js';
import type { ObservationInput } from '../../src/services/sqlite/observations/types.js';
import type { SummaryInput } from '../../src/services/sqlite/summaries/types.js';
import { unlinkSync, existsSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

/** Generate a unique temp DB path for test isolation */
function tempDbPath(): string {
  return join(tmpdir(), `claude-mem-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
}

describe('MemoryProviderFactory', () => {
  it('should create SQLiteMemoryProvider for type "sqlite"', () => {
    const dbPath = tempDbPath();
    const provider = createMemoryProvider({ type: 'sqlite', dbPath });
    expect(provider).toBeInstanceOf(SQLiteMemoryProvider);
  });

  it('should default to SQLiteMemoryProvider for unknown type', () => {
    const provider = createMemoryProvider({ type: 'unknown' as any });
    expect(provider).toBeInstanceOf(SQLiteMemoryProvider);
  });

  it('should create EverMemOSProvider for type "evermemos"', () => {
    const provider = createMemoryProvider({
      type: 'evermemos',
      baseUrl: 'http://localhost:8080',
      organizationId: 'org_test',
      spaceId: 'space_test',
    });
    expect(provider).toBeDefined();
    // Verify it implements MemoryProvider interface methods
    expect(typeof provider.initialize).toBe('function');
    expect(typeof provider.storeObservation).toBe('function');
    expect(typeof provider.searchObservations).toBe('function');
  });

  it('should create Mem0Provider for type "mem0"', () => {
    const provider = createMemoryProvider({
      type: 'mem0',
      apiKey: 'test-key',
    });
    expect(provider).toBeDefined();
    expect(typeof provider.initialize).toBe('function');
    expect(typeof provider.storeObservation).toBe('function');
    expect(typeof provider.searchObservations).toBe('function');
  });

  it('should throw for EverMemOS without required config', () => {
    expect(() => createMemoryProvider({
      type: 'evermemos',
    })).toThrow('EverMemOS requires baseUrl');
  });

  it('should throw for mem0 without required config', () => {
    expect(() => createMemoryProvider({
      type: 'mem0',
    })).toThrow('mem0 requires apiKey');
  });
});

describe('SQLiteMemoryProvider', () => {
  let provider: SQLiteMemoryProvider;
  let dbPath: string;

  beforeEach(async () => {
    dbPath = tempDbPath();
    provider = new SQLiteMemoryProvider(dbPath);
    await provider.initialize();
  });

  afterEach(async () => {
    await provider.close();
    // Cleanup temp files
    for (const suffix of ['', '-wal', '-shm']) {
      const f = dbPath + suffix;
      if (existsSync(f)) try { unlinkSync(f); } catch {}
    }
  });

  // Helper to create a valid observation input
  function createObservationInput(overrides: Partial<ObservationInput> = {}): ObservationInput {
    return {
      type: 'discovery',
      title: 'Test Observation',
      subtitle: 'Test Subtitle',
      facts: ['fact1', 'fact2'],
      narrative: 'Test narrative content',
      concepts: ['concept1', 'concept2'],
      files_read: ['/path/to/file1.ts'],
      files_modified: ['/path/to/file2.ts'],
      ...overrides,
    };
  }

  // Helper to create a summary input
  function createSummaryInput(overrides: Partial<SummaryInput> = {}): SummaryInput {
    return {
      request: 'Test request',
      investigated: 'Test investigated',
      learned: 'Test learned',
      completed: 'Test completed',
      next_steps: 'Test next steps',
      notes: null,
      ...overrides,
    };
  }

  describe('Session operations', () => {
    it('should create a session and return a numeric ID', () => {
      const sessionId = provider.createSession('content-123', 'test-project', 'initial prompt');
      expect(typeof sessionId).toBe('number');
      expect(sessionId).toBeGreaterThan(0);
    });

    it('should be idempotent - same content_session_id returns same ID', () => {
      const id1 = provider.createSession('content-123', 'test-project', 'prompt1');
      const id2 = provider.createSession('content-123', 'test-project', 'prompt2');
      expect(id1).toBe(id2);
    });

    it('should update memory session ID', () => {
      const sessionId = provider.createSession('content-456', 'test-project', 'prompt');
      provider.updateMemorySessionId(sessionId, 'memory-789');
      const session = provider.getSessionById(sessionId);
      expect(session).not.toBeNull();
      expect(session!.memory_session_id).toBe('memory-789');
    });

    it('should get session by ID', () => {
      const sessionId = provider.createSession('content-abc', 'test-project', 'prompt');
      const session = provider.getSessionById(sessionId);
      expect(session).not.toBeNull();
      expect(session!.content_session_id).toBe('content-abc');
      expect(session!.project).toBe('test-project');
    });

    it('should return null for non-existent session', () => {
      const session = provider.getSessionById(99999);
      expect(session).toBeNull();
    });
  });

  describe('Observation operations', () => {
    let memorySessionId: string;

    beforeEach(() => {
      // Set up a session for FK constraints
      const sessionId = provider.createSession('content-obs-test', 'test-project', 'prompt');
      memorySessionId = 'memory-obs-test';
      provider.updateMemorySessionId(sessionId, memorySessionId);
      provider.ensureMemorySessionIdRegistered(sessionId, memorySessionId);
    });

    it('should store and retrieve an observation', () => {
      const obs = createObservationInput();
      const result = provider.storeObservation(memorySessionId, 'test-project', obs);

      expect(result.id).toBeGreaterThan(0);
      expect(result.createdAtEpoch).toBeGreaterThan(0);

      const retrieved = provider.getObservationById(result.id);
      expect(retrieved).not.toBeNull();
      expect(retrieved!.type).toBe('discovery');
    });

    it('should get observations for session', () => {
      provider.storeObservation(memorySessionId, 'test-project', createObservationInput({ title: 'Obs 1' }));
      provider.storeObservation(memorySessionId, 'test-project', createObservationInput({ title: 'Obs 2' }));

      const observations = provider.getObservationsForSession(memorySessionId);
      expect(observations.length).toBe(2);
    });

    it('should get recent observations', () => {
      provider.storeObservation(memorySessionId, 'test-project', createObservationInput());

      const recent = provider.getRecentObservations('test-project', 10);
      expect(recent.length).toBeGreaterThanOrEqual(1);
    });

    it('should get all recent observations', () => {
      provider.storeObservation(memorySessionId, 'test-project', createObservationInput());

      const all = provider.getAllRecentObservations(10);
      expect(all.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Summary operations', () => {
    let memorySessionId: string;

    beforeEach(() => {
      const sessionId = provider.createSession('content-sum-test', 'test-project', 'prompt');
      memorySessionId = 'memory-sum-test';
      provider.updateMemorySessionId(sessionId, memorySessionId);
      provider.ensureMemorySessionIdRegistered(sessionId, memorySessionId);
    });

    it('should store a summary', () => {
      const summary = createSummaryInput();
      const result = provider.storeSummary(memorySessionId, 'test-project', summary);

      expect(result.id).toBeGreaterThan(0);
      expect(result.createdAtEpoch).toBeGreaterThan(0);
    });

    it('should get recent summaries', () => {
      provider.storeSummary(memorySessionId, 'test-project', createSummaryInput());

      const recent = provider.getRecentSummaries('test-project', 10);
      expect(recent.length).toBeGreaterThanOrEqual(1);
    });

    it('should get all recent summaries', () => {
      provider.storeSummary(memorySessionId, 'test-project', createSummaryInput());

      const all = provider.getAllRecentSummaries(10);
      expect(all.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Search operations', () => {
    let memorySessionId: string;

    beforeEach(() => {
      const sessionId = provider.createSession('content-search-test', 'test-project', 'prompt');
      memorySessionId = 'memory-search-test';
      provider.updateMemorySessionId(sessionId, memorySessionId);
      provider.ensureMemorySessionIdRegistered(sessionId, memorySessionId);

      // Store test data
      provider.storeObservation(memorySessionId, 'test-project', {
        type: 'decision',
        title: 'Architecture Decision',
        subtitle: 'Chose microservices',
        facts: ['scalability is key'],
        narrative: 'Decided to use microservices architecture',
        concepts: ['architecture', 'microservices'],
        files_read: ['/src/config.ts'],
        files_modified: ['/src/services/api.ts'],
      });

      provider.storeObservation(memorySessionId, 'test-project', {
        type: 'bugfix',
        title: 'Fix Connection Pool',
        subtitle: 'Pool exhaustion',
        facts: ['pool size was 5'],
        narrative: 'Increased connection pool size to prevent exhaustion',
        concepts: ['database', 'performance'],
        files_read: ['/src/db.ts'],
        files_modified: ['/src/db.ts'],
      });
    });

    it('should search observations by project filter', () => {
      const results = provider.searchObservations(undefined, {
        project: 'test-project',
      });
      expect(results.length).toBe(2);
    });

    it('should find observations by type', () => {
      const results = provider.findByType('decision', {
        project: 'test-project',
      });
      expect(results.length).toBe(1);
      expect(results[0].type).toBe('decision');
    });

    it('should find observations by concept', () => {
      const results = provider.findByConcept('architecture', {
        project: 'test-project',
      });
      expect(results.length).toBe(1);
    });

    it('should find observations by file', () => {
      const { observations } = provider.findByFile('/src/db.ts', {
        project: 'test-project',
      });
      expect(observations.length).toBe(1);
    });
  });

  describe('Underlying access', () => {
    it('should expose SessionStore for advanced operations', () => {
      const store = provider.getSessionStore();
      expect(store).toBeDefined();
      expect(typeof store.createSDKSession).toBe('function');
    });

    it('should expose SessionSearch for advanced operations', () => {
      const search = provider.getSessionSearch();
      expect(search).toBeDefined();
      expect(typeof search.searchObservations).toBe('function');
    });

    it('should throw if accessed before initialization', async () => {
      const uninitProvider = new SQLiteMemoryProvider(tempDbPath());
      expect(() => uninitProvider.getSessionStore()).toThrow('not initialized');
    });
  });
});
