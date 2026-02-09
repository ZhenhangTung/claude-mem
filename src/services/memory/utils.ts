/**
 * Shared utility functions for memory providers
 */

/**
 * Simple hash code for generating numeric IDs from strings.
 * Used by HTTP-based providers that need numeric IDs for interface compatibility.
 */
export function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return Math.abs(hash);
}
