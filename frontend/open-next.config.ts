import { defineCloudflareConfig } from '@opennextjs/cloudflare'
import r2IncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache'
import { MemoryQueue } from '@opennextjs/cloudflare/overrides/queue/memory-queue'

// ISR/SSG pages (revalidate) are cached in R2 (NEXT_INC_CACHE_R2_BUCKET). This
// site has many on-demand-ISR pages (deputati/[id], voturi/[id], legi/[id]),
// so R2's write volume headroom beats KV's daily write cap.
//
// queue: without one OpenNext uses its "dummy" queue and a stale page is never
// regenerated in the background, so `revalidate = 600` did nothing and pages
// stayed as rendered until the next deploy (homepage frozen 22 Nov → 3 Dec).
// The memory queue re-requests the path through WORKER_SELF_REFERENCE; 30 s
// because the big lists (/deputati) render slower than the 10 s default.
export default defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
  queue: new MemoryQueue({ revalidationTimeoutMs: 30_000 }),
})
