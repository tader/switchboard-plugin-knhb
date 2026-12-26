# KNHB Match Center for Switchboard

A standalone, read-only Switchboard plugin for personal hockey matches, referee duties, favorite teams, schedules and results.

This version requires Switchboard 0.26.0 or later with Deno. Install the plugin and approve its specific Match Center routes and per-connection storage. For personal matches, also approve session access. Browser sign-in is a separate option. Existing connections from the earlier adapter need to be recreated. See the [connection guide](docs/connecting.md).

The plugin exposes nine API operations through Switchboard’s normal API reference and agent tools:

| Operation | Purpose |
| --- | --- |
| `getMyMatches` | Account match feed, including roles and required actions |
| `getFavorites` | Account’s favorite teams, competitions and clubs |
| `listClubs` / `getClub` | Discover clubs and their current teams |
| `getTeamPoule` | Team metadata and available competition phases/seasons |
| `getTeamMatches` | Filtered upcoming matches or past results, by opponent, date and role |
| `getMatch` | Match details, including available location/official data |
| `getDefaultFavorites` / `getDefaultMatches` | Public curated feeds, clearly distinct from personal favorites |

Ask an agent “What are our hockey matches this weekend?”, “Which matches do I referee?”, or “How did we last play against HDM?”. For family schedules, add each child’s teams to your KNHB favorites and check that the intended teams appear. KNHB controls what linked-family information your account can access. The plugin does not infer assignments from team membership. Previous results are bounded by what KNHB returns for the selected teams and competition phases.

An agent can use these details with an existing calendar connection when you ask it to update the family calendar. This plugin does not write calendar events or run automatic synchronization. See [using match data](docs/matches.md) for deduplication, cancellation and time rules.

The isolated plugin filters matches and removes logos locally. It uses no local HTTP server or external program. The managed sign-in browser can reach both public and local sites. Only enable browser access if you trust the sign-in flow. The session contains credentials and must never be pasted into a chat.

## Development

Node.js 24 or newer; no runtime dependencies or build step.

```sh
npm ci
npm run check
node scripts/check-isolation.mjs /path/to/switchboard
```

Tests cover the v8 signing algorithm, verified JWT identities, session import, refresh rotation, credential boundaries, read-only enforcement, browser extraction, pagination, filtering, daylight-saving date boundaries and the local adapter. They use mocked responses and synthetic identities. The separate isolation check uses a local core checkout with dependencies installed and a temporary database. It runs Deno with simulated upstream responses and a synthetic browser profile. Live account access requires a separate check.

Release Please maintains the version and changelog. Every branch push and pull request runs `check`. GitHub requires approval before starting workflows for PRs created using `GITHUB_TOKEN`; approve the release PR’s pending workflow from its merge box so native pull-request CI tests the current merge commit. This is workflow approval, separate from approving a code review. A separately configured GitHub App token or personal access token can avoid that workflow approval requirement. `main` requires an up-to-date passing `check`, a PR and resolved conversations, including for administrators; no approving review is required.

This is an unofficial integration using endpoints observed in KNHB’s public web client. KNHB can change its API or authentication; it is not a documented third-party API contract. This repository contains no copied hockey-timer fixtures, personal accounts or credentials.
