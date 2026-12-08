export const BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

/**
 * Resolves the backend API URL for both HTTP (local/LAN) and HTTPS (production).
 * - Uses NEXT_PUBLIC_API_URL when explicitly set (recommended for HTTPS domains).
 * - Falls back to matching the current browser protocol & hostname on port 8001.
 */
