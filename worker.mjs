/**
 * Custom Cloudflare Worker entry for the OpenNext app.
 *
 * OpenNext writes its fetch handler to `.open-next/worker.js` during the
 * build. This entry keeps that fetch handler and adds a `scheduled`
 * handler so Cloudflare Cron Triggers can run the protected cron jobs
 * automatically (see `triggers.crons` in wrangler.jsonc).
 */
import openNextWorker from './.open-next/worker.js';
import { runScheduledCron } from './src/lib/slack/cron-schedule.ts';

export {
  DOQueueHandler,
  DOShardedTagCache,
  BucketCachePurge,
} from './.open-next/worker.js';

const worker = {
  fetch: openNextWorker.fetch,
  async scheduled(controller, env) {
    await runScheduledCron(controller.cron, env);
  },
};

export default worker;
