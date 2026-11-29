import { http, passthrough } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll } from 'vitest';

// Tests may reach only servers they start on this machine. A request a test forgot to
// stub fails here instead of reaching the real game server.
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

const server = setupServer(
  http.all(
    ({ request }) => loopbackHosts.has(new URL(request.url).hostname),
    () => passthrough(),
  ),
);

// The 'error' string lets requests that look like static assets (such as paths ending in
// .json) through, so a function stops every unhandled request instead. For HTTP, MSW
// answers the thrown error with a 500 response rather than a network error.
server.listen({
  onUnhandledFrame({ defaults }) {
    defaults.error();
    throw new Error('Tests must not reach servers outside this machine.');
  },
});
afterAll(() => server.close());
