# API findings — 2026-10-27

Primary evidence: KNHB’s [Match Center](https://www.knhb.nl/match-center#/), its public [Match Center module](https://mc.static-hw.nl/v2/match-center.js), imported `useApi-CkWXYYfe.js`, `ProgramView-DAWCE3g9.js`, `TeamView-C1v3BJyv.js`, `ClubView-BfKyvc8Y.js`, `MatchDetailView-CrFuAYjr.js` and `ClubsPanel-0UrgOKwy.js`, and [OIDC discovery](https://login.hockeyweerelt.nl/.well-known/openid-configuration).

The current web client uses `https://app.hockeyweerelt.nl`, signed HAPI version **8** requests, and `POST /device/register` with a random UUID and `os: Web`. The signature is SHA-1 of timestamp + sanitized path + concatenated sanitized query pairs in original order + reversed UUID. Query separators are not included in the hash. Request methods and bodies are not signed by this upstream protocol; the plugin therefore enforces read-only proxy access.

For account requests it additionally sends the OIDC **ID token**, not the OAuth access token, in `Authorization: Bearer`. The KNHB website’s public config supplies the website client ID. The Match Center retrieves the signed-in record from `sessionStorage` keys beginning `oidc.user:https://`. This plugin restricts that extraction to KNHB’s exact issuer and website origin and accepts only KNHB’s three published website client audiences. It does not register the website client with an arbitrary Switchboard callback URL.

Observed current routes are `/clubs`, `/clubs/{federation_reference_id}`, `/poules/{pouleId}/teams/{teamId}`, `/matches/{matchId}`, `/my-matches`, `/favorites`, `/favorites/defaults` and `/favorites/defaults/matches`. Team routes use current numeric IDs and poule IDs. The old hockey-timer integration’s `/mc/clubs` and `/mc/teams/N1502/matches/official` both returned 404, so this plugin does not advertise those legacy endpoints.

The plugin retrieves a team’s poule and filters it locally for the chosen team. The metadata operation omits full match arrays and standings. Follow neighboring poule IDs for other seasons. Date and role filters and pagination also apply locally to personal and public match feeds.

Refresh uses the website client ID and the issuer’s token endpoint. If the provider omits a usable replacement ID token, reconnect. The plugin does not offer a generic bearer-token method because the API also needs per-request device signatures.
