// Prometheus metrics for api. Exposed by a separate /metrics server on an internal
// port (internal-app only, not published externally).
import { Registry, collectDefaultMetrics, Counter, Histogram } from 'prom-client';

export const registry = new Registry();
collectDefaultMetrics({ register: registry });

export const httpRequests = new Counter({
  name: 'api_http_requests_total',
  help: 'api HTTP requests by route and status',
  labelNames: ['method', 'route', 'status'],
  registers: [registry],
});

export const signerDuration = new Histogram({
  name: 'api_signer_request_duration_seconds',
  help: 'Duration of api → signer requests',
  labelNames: ['op', 'result'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
  registers: [registry],
});

export const broadcasterDuration = new Histogram({
  name: 'api_broadcaster_request_duration_seconds',
  help: 'Duration of api → broadcaster requests',
  labelNames: ['result'],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10],
  registers: [registry],
});
