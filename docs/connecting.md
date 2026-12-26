---
title: Connecting KNHB Match Center
services: [knhb]
---

# Connecting KNHB Match Center

This version runs in Switchboard’s isolated plugin runtime. Create a new connection if you used the previous adapter. The old connection cannot supply credentials to the isolated plugin.

## Public access

Choose **Local connection** and leave the personal feature off. You can discover clubs, teams, schedules, results and default favorites. Switchboard registers a device on your first public request. No personal session or browser is needed.

## Personal matches

An administrator must approve session access. This allows the plugin to read your ID and refresh tokens. Choose one of the following methods and enable **Enable personal matches and favorites using the KNHB session**.

### Browser sign-in

This also requires separate approval for browser access. Choose **Sign in with KNHB** and accept the browser network warning. Browser redirects and page resources can contact local and internet destinations. A separate browser profile opens on the computer running Switchboard. Click **Inloggen**, sign in and return to Match Center. Leave the page open until Switchboard finishes. If you have no desktop access on that machine, use session import.

### Session import

1. In your own browser, open <https://www.knhb.nl/match-center#/> and sign in with **Inloggen**.
2. After returning to Match Center, open the browser’s developer tools. On the **Console** tab, run this expression yourself. Inspect it first: it copies only the KNHB sign-in record to your clipboard. Browser self-paste protections may apply; do not disable protections for scripts you do not understand.

```javascript
copy(JSON.stringify((() => {
  if (location.origin !== 'https://www.knhb.nl') throw Error('Open KNHB Match Center first');
  for (const key of Object.keys(sessionStorage)) {
    if (!key.startsWith('oidc.user:https://login.hockeyweerelt.nl:')) continue;
    const value = JSON.parse(sessionStorage.getItem(key));
    if (value.id_token) return {
      idToken: value.id_token,
      refreshToken: value.refresh_token,
      clientId: key.slice(key.lastIndexOf(':') + 1)
    };
  }
  throw Error('Sign in to KNHB and return to Match Center first');
})()));
console.info('KNHB session copied to the clipboard. Paste it only into Switchboard, then clear the clipboard.');
```

3. In Switchboard choose **Local connection**, enable personal access, paste into **Share session with this plugin**, and connect. Clear the clipboard afterwards. Do not send the value to an agent or another person.

## Session lifetime and limits

Switchboard saves the original session with the connection. The plugin checks the token signature, issuer, website client, expiration and personal feed on the first personal request. Renewed credentials are encrypted using the original session and stored in private per-connection storage, outside managed backups. After restoring a backup or if access expires, sign in again or import a fresh session.

Responses larger than 256 KiB and slow requests can fail. Try a more specific operation. Filters apply after retrieval, so a large upstream feed may still exceed the limit. If KNHB rate limits requests, wait before retrying.
