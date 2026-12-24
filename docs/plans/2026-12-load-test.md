# Plan: the load test on the real server

<!-- plan
index: The load test on the real server
status: Todo
next: Run `scripts/load-test.mjs` once against the Lightsail server, before the site opens in July; nothing to build
mockups: no
build: none
gemini: none
-->

Status: **Todo** (Dec 24, 2026). What is left of the [caching plan](../history/2026-12-caching.md), whose three pull requests
are built. Its numbers come from the owner's PC and a cloud container, held to one core, never from the $12 server.

- **When:** once the [server is up](2026-12-aws-deployment.md) and before anyone uses it. Never against a site people are using.
- **How:** start the app there with `PUBLIC_REQUESTS_PER_MINUTE=1000000` and `LOG_LEVEL=warn` for the test only, or its rate limit
  answers 429. From another machine run `node scripts/load-test.mjs --url <address> --warm-up 45 --seconds 30`, then with
  `--near 1`. Put both settings back afterwards.
- **Compare with** one core of the owner's PC: 182 requests a second with half of the searches near a random place, 154 with all
  of them near one. The $12 server may use about 40% of a core all day, so also watch how long it keeps its speed.
- **Expect** at least twice what the same server would do without the cache (`SEARCH_CACHE_MB=0` turns off its searches part). If
  it is less, find out why before the launch.
- **Write the numbers** in the [caching record](../history/2026-12-caching.md), section 6, tick the line in
  "Before the site opens" in [the plan list](README.md#before-the-site-opens-july), and delete this plan.
