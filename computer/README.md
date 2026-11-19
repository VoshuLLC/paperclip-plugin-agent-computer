# The agent computer

OpenBot's agent computer (github.com/CopilotKit/openbot, `agent-computer/`, MIT), built from source
at `8e4427296b47b40face336d030d747e344e964a8` (release v1.0.3) with `human-browser.patch`, which adds the browser
chrome a person driving it needs:

- `GET /tabs`: the open tabs and which one is shown. Tab switches go through upstream's pinned tab
  (`OpenBotBrowser.activate`), so the Bot carries on in the tab the person left in front.
- `POST /human/navigate {url}`, `POST /human/history {action: back|forward|reload}`,
  `POST /human/tabs {action: select|new|close, index}`: only while a person holds the browser.
- No passkeys (WebAuthn reports unsupported in every page and popup). A passkey prompt is Chromium's
  own window, which never reaches the live screen, so "Sign in with Google" sat on "Verifying it's
  you…" with nothing to click. Sites fall back to password and codes, which happen in the page.
- Upstream proxies set at runtime per browser (`PUT /egress-policy {policy, upstream}`), winning over
  `EGRESS_PROXY_*`; `null` is direct. The plugin sends each computer's proxy with every policy push.
- Shared browsers (`src/share.ts`), for the plugin's shared links: `PUT /url-policy {allow}` limits
  the pages a browser may open (top-level navigations in every tab and popup; others get a page
  listing what is allowed), `POST /viewport {width,height}` sizes it to its viewer's window (the
  screencast follows, so clicks map 1:1), and `POST /cookies/import {from, hosts}` copies one
  site's cookies from another browser.
- Controls with no ARIA role: `/snapshot` also lists elements with a pointer cursor (icons, row menus,
  custom dropdowns) as role `clickable`, after the real controls, named from their accessible name or
  the text just before them. `POST /click {x,y}` clicks by viewport position (aimed from `/screenshot`)
  for anything a snapshot cannot name.
- `SCREENCAST_QUALITY` sets the live screen's JPEG quality (default 70; 40 suits a home upload).

The pinned commit is in `OPENBOT_REF`. CI builds the image as `ghcr.io/hmseeb/agent-computer` for amd64
and arm64 (`.github/workflows/images.yml`); `.github/workflows/test.yml` checks the patch still applies.

v1.0.3 is the newest OpenBot release with the agent computer's source: from v1.1.0 OpenBot ships the
computer only as the prebuilt `ghcr.io/copilotkit/openbot` image (no `agent-computer/` in the repo), so
this patch cannot follow it there. Since v1.0.3 upstream gives browsers a listener of their own that
asks for proxy credentials with a 407 and holds them from launch, so the per-browser filter ports this
patch used to add (the Google search stall with credentials) are gone.
