---
covers-app: app/+native-intent.tsx, app/+not-found.tsx, src/utils/deepLinks.ts, app.json
covers-site: public/.well-known/**, src/app/(site)/chautari/**
---

# Links

### Links (App Links, Universal Links, notification taps)

- **Incoming links** from the OS (shared `https://icn.news/...` links, `icn://`) go through `app/+native-intent.tsx` → `systemLinkTarget` in `src/utils/deepLinks.ts`: web paths are rewritten to app routes (`/{section}/{story}` → `/article/{story}`; `/chautari/{slug}` and `/recording/{token}` stay), a path it can't read is returned unchanged and lands on `+not-found` (never hand an icn.news link back to the OS, which could loop, and don't open anything from the hook: on a cold start it runs before there's a screen), anything else passes through. It must never throw. There is no `Linking` listener in `_layout.tsx`: that used to open screens twice.
- **Notification taps** are not OS links: `navigateToUrl` in `_layout.tsx` calls the same `resolveDeepLink`. A tap whose target is the screen already in front opens nothing (a Chautari room's own alert tapped from inside the room once pushed a second copy, which stayed behind "Connecting" after leaving). Specific prefixes (`chautari`, `recording`, `recordings`, `search`, the reserved words) must stay ahead of the generic `/{section}/{story}` rule: the recording expiry push carries `/recordings/<id>`, which once read as a story.
- **Which links open the app** is decided by the phone at install time:
  - Android: `android.intentFilters` in `app.json` (`autoVerify`, one `pathPrefix` per claimed path) plus the site's `public/.well-known/assetlinks.json` (package + SHA-256 of the app signing key, the previous key and the upload key; never the public debug key).
  - iOS: `ios.associatedDomains` (`applinks:icn.news`) plus the site's `public/.well-known/apple-app-site-association` (Team ID `R3647928BF`).
- Claimed paths (`/chautari/`, `/recording/` and the 8 section slugs) live in three places that must agree: `app.json`, the Apple file, and the resolver. A new website section opens the website until an app release claims it.
- Publish the `.well-known` files only after the app version that handles them is live in both stores. Changing `intentFilters` needs a new native build.
- Without the app, room links land on the site's `/chautari/[slug]` page (store badges, `noindex`).
