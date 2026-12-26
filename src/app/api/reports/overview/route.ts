import { GET as getReportsOverview } from '../route';

export const dynamic = 'force-dynamic';

/**
 * GET /api/reports/overview
 *
 * Route wrapper for the aggregate reports dashboard payload. The handler
 * lives in ../route.ts; this route exposes it at the URL the reports page
 * fetches.
 */
export async function GET(request: Request) {
  return getReportsOverview(request);
}
