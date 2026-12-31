# Changelog

All notable changes to IdPVault are documented here. Format loosely follows
[Keep a Changelog](https://keepachangelog.com/); versions are the deployed image tags.

## [Unreleased]

## [1.5.0] - 2026-12-30

### Tenant management
- The dashboard, snapshot history, recovery dialogs and settings now support
  keyboard navigation and narrow screens. Tenant limits are checked before
  sending credentials to a provider.
- Restore previews separate eligible changes from provider-managed, skipped
  and unsupported objects. Configuration clones include all eligible changes.
- The Compose example now requires POSTGRES_PASSWORD. For an existing
  database use its current password; changing the variable does not rotate it.

### Licensing and diagnostics
- Activation and refresh validate the signed entitlement before replacing
  an installed license. Invalid responses leave the previous license intact.
- Request IDs connect HTTP responses to access and audit logs. Configure
  trusted proxies only for controlled forwarding paths. Direct connections
  use the socket peer without requiring a proxy.

### Local password compatibility
- Setup, sign-in, invitations, password changes and confirmation dialogs now
  preserve leading and trailing spaces. Existing password hashes are unchanged.
  If the old form removed spaces from a saved password, enter the password
  without those outer spaces. SSO is unaffected.
- Before rolling back to a version that trims passwords, verify access with
  an authorized administrator account that does not rely on outer spaces.
  A password created with outer spaces in this version will not match if
  the older form strips them.

### Recovery and review
- Check the selected tenant, snapshot and objects in a fresh restore preview.
  Changing the selection invalidates the earlier preview. If a user is no
  longer selectable, choose again rather than expanding the restore scope.
- Missing or unreadable collections are not evidence of deletion. An explicitly
  empty collection still counts as a successful read. Check coverage before
  interpreting a zero change count.
- The backup view restores its position after delayed charts and history load.
  Keyboard users can select snapshots and dismiss dialogs without a pointer.

### Upgrade and rollback
Record the previous image digest and back up the database, data and encryption
keys together. Check both configuration and identity schedules, including
defaults: numeric weekdays now use Sunday 0 or 7, Monday 1 through Saturday 6.
Earlier versions use Monday 0 and may reject 7. Confirm the intended local
weekday and next run before and after a version change. Use named weekdays
where supported for compatibility; review lists and ranges individually.

Keep the existing mounts and keys. Verify login, permissions, tenant inventory
and readability of a known snapshot. If these checks fail, stop writes and
return to the recorded image with compatible schedules. Reload the browser
without cache and preview any pending restore again before applying it.

## [1.4.3] - 2026-08-08

### Security
- SAML documents are now parsed with entity resolution, DTD loading, and
  network access all switched off, and any document carrying a `<!DOCTYPE>`
  is refused outright. A SAML response arrives at the assertion consumer
  endpoint before anyone has proved who they are, and its status is read
  before its signature is checked, so that parse was reachable by anybody who
  could reach the endpoint. A crafted document could have been used to read
  files off the IdPVault host or to make it fetch a URL of the sender's
  choosing. No standards-compliant identity provider sends a DOCTYPE, so this
  changes nothing about normal sign-in.
- Fetching identity provider metadata by URL is now restricted to http and
  https, follows at most three redirects, and refuses a document larger than
  2 MB. Local addresses are unaffected - metadata hosted on your own network,
  including a self-hosted authentik, works exactly as before.
- The authorization endpoint advertised in an OpenID Connect discovery
  document must now live on the same host as the issuer and cannot downgrade
  an https issuer to http. A tampered or hostile discovery document can no
  longer bounce a sign-in attempt to an unrelated site.

## [1.4.2] - 2026-08-08

### Changed
- With single sign-on configured, a user created by hand is now **external**
  automatically - the checkbox is ticked and locked, with the reason shown.
  Once SSO is on, staff accounts arrive from your identity provider at first
  sign-in or over SCIM, so anyone still being typed into the create form is by
  definition someone outside your directory: a contractor or a client contact.
  Role and password are unchanged - external users sign in with a password, so
  they still need both. Enforced server-side, not just in the form.

## [1.4.1] - 2026-08-07
### Fixed
- Browse on a backup now opens directly beneath that backup's row instead of
  at the bottom of the page. On a tenant with restore history and search
  results below the snapshot list, the panel could open entirely off-screen
  and clicking Browse looked like it had done nothing. Clicking Browse again
  on the same row closes it.
- Clicking an object in Browse, Compare or Changes now opens its JSON in a row
  directly beneath that object, and the header shows the object's **name**
  rather than only its id. Previously the JSON appeared in a panel at the foot
  of the table, so you had to scroll away from the row you clicked to read it,
  and the heading gave you a bare uuid. Clicking the same object again closes
  it.
- Compare now opens immediately below the Snapshots list rather than below
  every other panel on the page.
- The Live State view now honours the **Live view refresh interval** setting.
  It was caching the live provider config for a fixed two minutes regardless
  of what you had configured, so leaving a tenant Overview and coming back
  re-queried the provider from scratch. Set the interval to 30 minutes and the
  provider is now queried at most every 30 minutes, however many times you
  navigate away and back. **Refresh Config from provider** still fetches
  immediately.
- Opening a tenant Overview cost two full provider exports - one for the
  drift summary and another for the Live State category list. The summary's
  export is now reused, halving the provider calls on every Overview load.

## [1.4.0] - 2026-08-07
### Added
- Sign in with your identity provider. IdPVault now supports OpenID Connect
  single sign-on (authorization code with PKCE), configured in Administration >
  System settings > Single sign-on. Point it at your provider's issuer URL and
  it reads the rest from the discovery document; a Test connection button
  checks the provider before you turn anything on. Available on Business and
  MSP licenses.
- SCIM 2.0 provisioning. Your identity provider can create, update and
  deactivate IdPVault accounts automatically. Deactivating someone in your
  directory disables their IdPVault account - it is never deleted, so the
  audit trail survives.
- Push Groups. Groups your provider pushes over SCIM appear in their own
  section, and each can be mapped to a role. A person gets the highest role
  they are mapped to across their groups, re-evaluated whenever their
  membership changes. Leaving every mapped group returns them to the default
  role for SSO users.
- People can now sign in with their email address. Names (first and last) were
  added to accounts and are shown as "First Last (email)" throughout.
- SAML 2.0 single sign-on, alongside OpenID Connect. Pick the protocol in
  System settings and the fields change to match. Paste your provider's
  metadata URL and IdPVault reads the entity ID, sign-in endpoint and signing
  certificate from it; save again after a certificate rotation to pick up the
  new one. Your metadata URL is shown for import at the provider.
- SSO mode **Required** turns password sign-in off, and break-glass accounts.
  Flag an administrator as break-glass and that account keeps password
  sign-in when SSO is required - the way back in if your identity provider is
  down. Break-glass sign-ins are called out separately in the audit log.
- Client users can be flagged **external**. External people are not in your
  directory, so they keep password sign-in when SSO is required. Org-scoped
  roles are external automatically.
- System settings sections are collapsible, each with a status chip showing
  what is configured without opening it.
- App users can now be edited. Edit on any row opens first and last name,
  email, role, client org, and the external and break-glass flags. The table
  gained a Name column showing "First Last (email)" and an MFA column, and
  Reset MFA only appears on accounts that actually have it on.
- Your own row is editable - on a single-admin install that is the only way to
  flag the first break-glass account. Changing your own role or client org, or
  disabling yourself, still needs another administrator.

### Changed
- Accounts created before this release keep signing in with their username
  exactly as before. Nothing needs to be changed on an existing install.
- Your identity provider owns the names of anyone who signs in through it -
  they refresh at every sign-in.

### Security
- New accounts created by a provider are never placed inside an MSP client
  organization, and group role mapping only ever grants the global
  administrator or user roles. Client organization roles stay assigned inside
  IdPVault.
- Role mapping will not demote the last active administrator and never changes
  a break-glass account, and provisioning will not deactivate the last active
  administrator. Every skipped change is recorded in the audit log with its
  reason.
- SSO cannot be set to **Required** until at least one active administrator is
  flagged break-glass and has MFA enabled. Once required, that pairing cannot
  be taken away: disabling, deleting, demoting, clearing break-glass on, or
  resetting MFA for the last such account is refused, and your directory
  cannot deactivate it over SCIM either.
- The last active administrator can no longer be disabled, deleted or demoted
  by any route.
- Accounts created by your identity provider cannot sign in with a password at
  all, in any mode.
- Deleting a user is now two deliberate steps: disable first, then delete. The
  Delete button only appears on an account that is already disabled.
- Email addresses are unique across accounts, compared case-insensitively.
- Deleting a user now also removes their trusted-device records, which
  previously could refuse the delete outright.

## [1.3.4 - 1.3.5] - 2026-07-29

- A snapshot whose provider refused one or more resource types now says so in
  the app. The snapshot list shows an amber **partial** badge beside **ok**, and
  hovering it lists each type with the provider's own reason. The tenant
  Overview carries the same warning while the condition lasts, and finishing a
  manual backup that hit one reports it instead of a clean "complete".
- A partial backup can no longer be mistaken for a complete one.
- A resource type your identity provider will not let IdPVault read no longer
  fails the whole backup. Previously a single unreadable endpoint meant the
  backup produced nothing at all; now every other resource type is captured
  normally and the one that was refused is recorded on the snapshot with the
  reason from your provider. This affects, for example, Okta orgs without API
  Access Management, which return an error for authorization servers.
- Refused resource types are recorded on the snapshot manifest, never inside
  the snapshot itself, so they cannot appear as drift, raise an alert, or be
  treated as something to restore.
- Errors from a provider now include that provider's own error code rather
  than only an HTTP status.

## [1.3.2 - 1.3.3] - 2026-07-24
### Added
- Auth0 backups now capture Application Grants (client grants - the M2M
  application-to-API authorizations), and Terraform export emits them as
  auth0_client_grant with import blocks. Grants are backup/export only for
  now (not restored). Synced from the shared Terraform engine.
### Changed
- In Live State and snapshot Browse, the Terraform button is now disabled
  (with a hover tooltip explaining why) for objects the official provider
  cannot manage - Auth0's global client, Okta system apps, built-in groups,
  and the like - instead of showing an active button that errored on click.
  The object is still backed up; only its Terraform export is unavailable.
- Auth0 rail labels follow the Auth0 dashboard: "Applications (clients)",
  with Application grants grouped under Applications.
- Auth0's auto-created global client ("All Applications" - the tenant-wide
  classic login page config, not a real application) is skipped in Terraform
  export with an honest reason, like Okta's system apps. It is still backed
  up.

## [1.3.0 - 1.3.1] - 2026-07-23
### Added
- Activation licensing: license keys purchased at idpvault.com are now short
  activation keys (IDPV-XXXX-XXXX-XXXX-XXXX). Pasting one exchanges it with the
  KelTech license server (license.keltech.ai) for a signed entitlement bound to
  this install, verified offline with the same embedded public key as always.
  The only data ever sent is the license key and a random install id - never
  tenants, configuration, or usage. One license runs on one install at a time
  and can be deactivated and moved freely.
- Deactivate license button: releases the activation on the license server so
  the key is immediately usable on another install.
- Daily license check-in plus a boot-time refresh: renewals and tenant add-ons
  apply automatically, no new key to install. Check-in failures never interrupt
  a valid entitlement.
- Offline license files for air-gapped installs: the customer portal issues an
  instance-bound entitlement file for your install id (now shown on the License
  page). Upload it on the License page - verified entirely offline, the app
  never contacts any server.
- Install id on the License page (random, contains no information about you or
  your tenants).
### Changed
- License page: the air-gapped note now links the offline license file
  generator (idpvault.com/offline-license) next to the upload control.
- License page: one input accepts an activation key, an offline license file,
  or a classic full key; status now shows how the install is licensed and the
  last license server check-in result.
- Docs (Licensing & tiers), README, and SECURITY.md updated for activation
  licensing and the exact data sent.
### Fixed
- Deleting a tenant failed with a 500 for any tenant that had ever run a
  backup (foreign-key violation on its snapshot history). Delete now removes
  the tenant's history rows (state, snapshots, runs, events, jobs) and its
  on-disk data in the same operation - the files would be undecryptable
  without the tenant's data key anyway.
### Security
- Entitlements are now product-stamped: one KelTech signing key serves every
  KelTech app, so each app rejects entitlements issued for a different
  product. Prevents a license for one product from unlocking another via the
  offline-file path. Legacy full keys are unaffected.
### Compatibility
- Existing full license keys keep working unchanged (verified offline, no
  network calls). The free Community tier still makes zero network connections.
- The 3-day grace window and non-destructive downgrade are unchanged.

## [1.2.21 - 1.2.23] - 2026-07-22
### Added
- Object type badges in Live State and snapshot Browse: Okta apps show
  OIDC / SAML / SWA / Bookmark, Authentik objects show their provider or
  component kind, Auth0 clients show their application type.
- Terraform export docs page (in-app and on docs.idpvault.com): import
  blocks explained, same-tenant vs different-tenant workflows, cross
  references, secrets, coverage.
- Terraform export (included with Business and MSP licenses): turn any config
  backup or the live state into HCL for the official Terraform providers
  (goauthentik/authentik, okta/okta, auth0/auth0).
  - Live State: every object row has a "Terraform" action showing that
    object's resource block plus a matching import block, with copy and
    download.
  - Backups: every snapshot row has a "Terraform..." export - pick resource
    types, download a zip with one .tf file per type, provider setup,
    variables, import blocks, and a coverage README.
  - Resources are emitted against the providers' own published schemas.
    Secret values are NEVER written into HCL; every secret becomes a
    sensitive Terraform variable.
  - Cross-references between exported objects are rewritten to Terraform
    references, so a bundle applied to a fresh tenant wires itself together
    instead of carrying source-instance ids.
  - Import blocks use each resource's real import id (slug for Authentik
    applications, flows, and sources; uuid/pk elsewhere), so
    `terraform plan` adopts the EXISTING objects instead of recreating
    them. Validated end to end against a live Authentik instance:
    a full-tenant export planned as 365 imported, 0 destroyed, 0 errors.
  - Anything the official provider cannot represent is reported in the
    coverage README, never silently dropped.
### Changed
- Terraform export polish, validated against real tenants on all three
  providers (Authentik full-tenant plan: 365 imported, 0 destroyed):
  - Display names and resource labels use the human label, never catalog
    ids (Duo Admin Panel, not duoadminpanel).
  - Okta apps: full custom SAML/OIDC fidelity (sso_url, user name
    templates, visibility and accessibility arguments, attribute
    statements and groups claim blocks), OIN apps become
    preconfigured_app with app_settings_json, and Okta system apps
    (Admin Console, Workflows, Dashboard) are skipped with an honest
    reason instead of half-exported.
  - Okta groups export their profile correctly (name, description,
    custom profile attributes); profile mappings emit source, target and
    property mappings; policies carry their included groups; network
    zone location lists map to the provider's arguments.
  - Authentik: OAuth2 provider redirect URIs and outpost provider links
    now export; Auth0: cross origin authentication maps correctly.
  - Blocks read like hand-written templates: identity fields first, then
    description, type and status. Available-but-blank fields (always
    including description) appear as aligned commented lines - delete
    the single # to use one.
  - The per-object view warns in amber when a block is bound for another
    instance: remove the import section, and ids never translate across
    tenants.
- Internal hardening: snapshot path containment guard rewritten to the
  canonical realpath + prefix-check form so static analysis recognizes it.
  No functional change; all paths were already validated and contained.
### Fixed
- Single-tenant installs: admins keep a Dashboard entry in the nav, so
  "+ Add tenant" is always reachable when adding a second tenant.

## [1.2.9 - 1.2.20] - 2026-07-21
### Added
- Full-DR restore: snapshots that carry an encrypted pg_dump now have a
  "Restore DB..." action (global admins only) that applies the dump back onto
  the tenant's configured Full-DR database - full credential recovery for
  self-hosted Authentik, including password hashes and MFA devices. Built
  guardrails-first:
  - preflight probes the target and REFUSES anything that is not an Authentik
    database or empty, so a mistyped URL cannot destroy another application's
    data; the target is always the tenant's own Full-DR URL (no free-text
    database targets at restore time)
  - a rescue dump of the current database is saved (encrypted) before
    anything is written; skippable only via an explicit acknowledgment for
    the current-database-is-broken disaster case
  - the apply requires a justification, password re-auth, and typing the
    tenant slug (displayed in the dialog)
  - the restore runs in a single transaction with stop-on-error: ANY failure
    rolls back and leaves the database exactly as it was
  - runs as a background job with real percent progress, is recorded in
    restore history with a full report (red Full-DR tag), and fires a
    Restores alert listing the post-restore manual steps (restart Authentik,
    sessions reset, re-check the IdPVault API token)
  - docs + wiki updated (Backups page, Full-DR restore section)
- Dedicated "Clone & promote" documentation page (in-app Docs and wiki):
  what Clone does, cross-instance name-based matching, the safety rails,
  how to read the report (license-gated objects, cascade failures, orphaned
  bindings, name conflicts), convergence on re-runs, and clone alerts. The
  Config restore doc's clone section now points to it, and its smart-matching
  bullet explains that clones match by natural key only.
- Clones now have their own alert category with a purpose-built template.
  Previously a clone fired the generic "Restore applied" alert (twice when
  cloning config + Users & Access), and the target's next backup added a
  giant drift alert on top. The new "Clones" checkbox (per channel, email and
  webhook, in System settings > Alerts) sends ONE summary alert per clone
  part: source -> target, snapshot, applied/failed/ignored result, the
  application list by name ([+] created, [~] updated, [x] failed), compact
  per-type counts for everything else, the justification, and a link to the
  target tenant's restore history (clickable when the Public URL system
  setting is set). Same-tenant restores keep the existing "Restores" alert.
  NOTE: existing installs have explicit alert subscriptions saved, so the new
  Clones checkbox starts unchecked - tick it once per channel.
- The Clone page's completion line now reports per-part counts: "Config: N
  applied, N failed, N ignored" (and the same for Users & Access), so a partial
  clone is visible at a glance without opening the restore report.
- Real 0-100% progress for config restore and clone applies: the plan knows
  exactly how many objects will be written, so the Activity bar, restore
  dialog, and Clone page now show true percentage progress (done/total
  objects) instead of a raw API-call count. Backups keep the API-call
  counter - an export has no reliable total.
- The Clone page states plainly that secrets are never cloned: recreated
  apps/providers get NEW client secrets and signing keys, and cloned users
  arrive without passwords or MFA.
- Clone page: a dedicated sidebar page for cloning one tenant into another
  tenant of the same provider (promote staging to prod, seed a standby, or
  full disaster recovery into a fresh instance). Appears automatically once
  two tenants share a provider. Clone Config, Users & Access, or both in
  one pass - config applies first so groups and apps exist before
  Users & Access attaches to them. Each part previews read-only first; the
  apply spells out the write direction and requires a justification plus
  your password. Works for Authentik, Okta, and Auth0. The restore dialog's
  "Restore into" selector is now locked to the current tenant - cloning
  lives on its own page.
- Users & Access restores gained clone support under the hood: the restore
  plan and apply can target another same-provider tenant (server-enforced
  provider match, license and write-access checks on BOTH tenants, run
  recorded in the target's restore history).
- Find in backups: search the change history for any object by name on the
  Backups and Users & Access pages. Results show the object's change timeline
  and, for deleted objects, the last snapshot it was present in with a
  Restore shortcut. The Activity page also gained an object search box.
- Restore justifications: applying a restore (config and Users & Access) now
  opens a confirm dialog with a justification field. The justification is
  recorded in restore history, shown in the report, and included in the
  Restores alert. A new System setting can REQUIRE a justification on every
  restore apply (off by default).
- Restore applies now re-verify your password (the same protection as
  deleting backups); wrong attempts are audit-logged.
- Trend charts everywhere backups live: the tenant Overview charts now cover
  BOTH backup types on one timeline (config and Users & Access as separate
  lines in the object and size charts), the Backups page gained the
  config-only chart row, and the Users & Access page gained four of its own:
  changes per backup, directory over time (users, memberships, assignments),
  backup size, and backup duration with API call counts per run.
- Full-DR failures are never silent anymore: a failed database dump now fires
  a "Full-DR dump FAILED" alert (Config Backups group) and the snapshot's
  Full-DR column shows a red "dump failed" tag instead of a dash. The tenant
  form also validates the Full-DR URL at save time with a clear message when
  the password needs URL-encoding (a raw @ or : in the password used to
  become a silent nightly pg_dump failure).
- Unbacked Users & Access changes: tenants with Users & Access backup enabled
  get a second card on the tenant Overview counting users, memberships, and
  assignments changed since the latest Users & Access snapshot, with a
  Backup Users & Access now button when something is pending. The check runs
  on the Live State users cache cadence (default 60 minutes) to respect
  provider rate limits, and skips the provider entirely right after a
  Users & Access backup.
### Changed
- Alert subscriptions are now per channel AND grouped: for email and for the
  webhook separately, pick Config Backups (changes, failures, overdue
  watchdog), Users & Access Backups (changes, failures), Restores, and an
  optional "Successful backups too" (no-change success alerts, off by
  default, follows whichever backup types are checked). Existing installs
  keep their current behavior until the new settings are saved.
- Restore history is now per page: the Backups page shows config restores and
  previews only, and the Users & Access page has its own Restore history with
  Users & Access restores only.
- Renamed for clarity: the Overview and dashboard drift cards are now
  "Unbacked config changes", the Backups page chart is "Changes per Config
  backup", and the restore-history badge spells out
  "Users & Access restore".
- Refresh Users from provider now also refreshes the Unbacked Users & Access
  changes card, at no extra API cost.
- The dashboard Storage used stat and storage-by-tenant chart now count ALL
  backups: config snapshots, Full-DR database dumps, and Users & Access
  snapshots (previously config snapshots only). The backups-per-day chart
  now includes Users & Access runs.
- Settings redesign: Tenant Settings and System settings are reorganized into
  labeled sections (Connection, Config backup, Full-DR, Users & Access;
  Backup defaults, Live State, Security & login, Public URL & host, Email,
  Alerts) with a title and plain-language description beside each group
  instead of one wall of fields. The overdue-watchdog window setting moved
  into the Alerts panel where it belongs. No settings changed meaning.
- Users & Access backup buttons are now gold (matching the Users & Access
  series color in the charts) and labeled "Backup Users & Access now";
  config backup buttons stay blue. The two backup types are now visually
  distinct everywhere.
### Fixed
- Clones now match snapshot objects to live target objects by natural key
  (name/slug) ONLY. The restore plan's hybrid matching tried internal ids
  first - correct for same-tenant restores (a renamed object still matches
  its own id), but meaningless across two different instances: uuid pks
  simply never match, while Authentik's sequential integer provider pks
  collide, so a snapshot provider could id-match a completely unrelated
  provider that happened to sit at the same pk number in the target. When
  the types differed this surfaced as a false "already exists but is a
  different type" failure (deleting anything by that name could never fix
  it, because no object with that name existed); when the types matched it
  could silently overwrite the unrelated provider. Same-tenant restores
  keep hybrid matching unchanged. A re-run clone self-heals prior
  mismatches, since every object now pairs strictly by name.
- Authentik: cascade failures now propagate through chains. An object blocked
  by the cascade guard ("references X which failed to be created") is itself
  recorded as failed, so a binding pointing at a blocked app now reports the
  same honest cascade message instead of the misleading "binding target does
  not exist in the live tenant (already orphaned when the snapshot was
  taken)". One root failure now reads as one chain in the report.
- Deleting a FAILED backup now actually removes it. 1.2.15 made failed rows
  selectable and deleted their Snapshot DB rows, but failed runs are listed
  from the BackupRun table, so they reappeared on reload. The delete endpoint
  now removes the BackupRun rows for the requested timestamps as well.
- Failed config backups can now be deleted. Failed runs never write snapshot
  files, so the delete endpoint (which only removed timestamps found on disk)
  left their rows stuck in the Snapshots list forever, and the UI did not even
  offer a checkbox for them. Failed rows are now selectable and deletable like
  any other; Compare stays disabled when a failed row is selected (there is
  nothing to diff). Users & Access snapshots already behaved correctly.
- Authentik: backchannel_providers on applications is now remapped like every
  other reference field. Previously the source's provider pks passed through
  verbatim, so in a clone an app's backchannel provider could silently point
  at an unrelated provider in the target; the cascade guard now also covers
  it, so a reference to a provider that failed to create fails honestly.
- Authentik: name, slug, and domain can no longer be dropped by the write
  self-heal. Popping "name" on a 400 turned a clear "provider with this name
  already exists" into a baffling "name: This field is required" retry error.
  The list reference fields (providers, backchannel_providers) are protected
  the same way.
- Authentik: when the target already has an object with the snapshot's name
  but a DIFFERENT type (for example a saml provider where the snapshot has a
  proxy provider - wreckage a pre-1.2.13 clone could leave behind), the write
  now fails with a clear "already exists but is a different type - delete it
  in the target and re-run" message instead of a confusing name-validation
  error, and dependents cascade honestly.
- Authentik clone/restore no longer silently overwrites unrelated objects in
  the target. When a snapshot object had no live match, the write path probed
  the target using the SNAPSHOT's pk before creating - Authentik provider pks
  are small sequential integers, so in a clone that pk often belongs to a
  completely different provider (frequently one created seconds earlier in the
  same run), and the "update" hijacked it: renamed it, replaced its config, and
  caused cascading "Application with this provider already exists" failures on
  the apps whose providers were stolen. Unmatched objects now always POST a
  fresh create; only slug-keyed types (applications, flows) still probe the
  target, because slugs are portable natural keys. Okta and Auth0 adapters were
  audited and never had this fallback.
- Honest cascade errors: if an object's create fails (for example an
  Enterprise-gated provider), every later object that references it now fails
  with "references provider X which failed to be created earlier in this run"
  instead of writing a payload carrying a stale source pk that could collide
  with an unrelated target object.
- Brand updates in a clone now key off the live brand's uuid instead of the
  snapshot's, so they PATCH the matched brand instead of missing and falling
  into a doomed duplicate-domain create.
- Authentik backups now capture the FULL object for providers, stages,
  policies, property mappings, and sources. Authentik's polymorphic "/all/"
  list endpoints only return base fields (no scope_name on scope mappings,
  no client settings on OAuth2 providers, no creation mode on user-write
  stages), so snapshots were missing subtype detail - restores and clones
  could not recreate those objects and field-level drift in those fields
  was invisible. Every object is now re-fetched from its typed endpoint at
  backup time. Expect one larger-than-usual changes wave on the first
  backup after upgrading (the newly captured fields), then normal.
- Authentik sources (OAuth, LDAP, SAML, ...) are now backed up and
  restorable as their own resource type, and stage references to sources
  (e.g. the identification stage) remap correctly across restores and
  clones.
- Authentik restore write paths were wrong for several object types:
  stages named with underscores (user_write, user_login, user_logout,
  user_delete), prompt and invitation stages (nested endpoints), policies
  like event_matcher, providers like google_workspace, and SCIM /
  Google Workspace / Microsoft Entra property mappings - updates and
  creates of those objects failed with 404/405. All paths verified against
  a live authentik 2026.5 API, including idempotent write round-trips.
- Applying a config restore or clone now runs as a background job. Large
  applies (a full clone can be hundreds of API writes) used to run inside
  the HTTP request and die at the reverse-proxy timeout with a 504 while
  the server kept working blind. The apply now survives any timeout, shows
  live progress in the dialog and the Activity area, and the report loads
  from restore history when it completes.
- Deleting or pruning config snapshots removed the files but left their
  database rows, inflating the dashboard storage stat; pruned Users & Access
  snapshots likewise stayed listed even though they were no longer
  restorable. Delete and retention pruning now clean up the rows, and a boot
  reconcile removes rows orphaned by earlier versions.
- The overdue-backup watchdog alert had no Settings checkbox, so saving alert
  settings silently unsubscribed it. It is now part of the Config Backups
  group and re-enables on the next settings save.
- API calls were only counted for Okta (its adaptive rate limiter did the
  counting), so Authentik and Auth0 backups always showed "-" for API calls
  and never produced a duration estimate. All three providers now count
  every API request; counts appear from the next backup onward.

## [1.2.4 - 1.2.8] - 2026-07-20
### Added
- Restore history on the Backups page: every restore preview and apply
  (config and Users & Access) has been recorded since v1.1 - now there is a
  viewer. Each row shows when, who, type, source snapshot, and a summary;
  View reopens the full per-object report exactly as it looked at run time.
  Org-scoped users only see runs for tenants in their org.
- Users & Access restore reports now record WHO was touched: the names of
  created and reverted users and of added memberships/assignments appear in
  the report and in restore history (runs from before this release show
  counts only - the names were not captured then).
- Users & Access drift detection: every Users & Access backup is compared to
  the previous snapshot, and user, membership, and assignment changes become
  events in the same per-tenant Activity feed as config changes (renames are
  detected by immutable server id and shown as changes, not remove+add).
- Users & Access compare: the changes summary on each Users & Access snapshot
  is now clickable and opens a full compare vs the previous snapshot - users
  added, removed, and changed with per-field values, plus membership and
  assignment changes with readable names.
- Users & Access alerts: two new alert subscriptions in Settings, "Users &
  Access changes detected" (on by default, change list included in the
  message, same format as config backup alerts) and "Users & Access backup
  succeeded" (off by default). Both go to the webhook and admin email like
  every other alert.
- Users & Access restore can now revert profile changes on existing users. The
  dry-run preview lists users whose profile fields differ from the snapshot
  (with the changed fields), each individually selectable and UNCHECKED by
  default - reverting a live user is always an explicit opt-in. Reverts never
  touch credentials, MFA, or lifecycle status, and Auth0 email addresses are
  deliberately excluded (email changes trigger verification side effects).
  Restore reports show a "reverted" count.
- Renamed users are recognized by their immutable server id (Authentik pk,
  Okta id, Auth0 user_id): a username change appears as a revertable change
  instead of a recreate, and apply never creates a duplicate of a renamed
  user.
- Background job queue: manual backups, Users & Access backups, and Users &
  Access restores now run as background jobs instead of holding the request
  open. Long operations survive closed browser tabs, and the response is
  immediate.
- Activity area in the sidebar: shows every queued and running backup or
  restore (including scheduled nightly backups) with live progress, and
  briefly shows completions and failures. Org-scoped users only see jobs for
  tenants in their org.
- Live progress on the Users & Access page and restore dialog (percent when a
  prior run gives an expected total, live API-call count otherwise).
- Jobs interrupted by an app restart are marked failed on boot instead of
  appearing to run forever.
- Database schema management now uses Alembic migrations. Upgrades are applied
  automatically at boot; existing installs are adopted in place on first boot
  after updating, and fresh installs are unaffected. No operator action needed.
### Changed
- Config restore reports in restore history show only what was actually
  touched; identical and skipped objects are summarized in a footer instead
  of listed row by row.
- Restore history lists actual restores by default; dry-run previews are
  still recorded and can be shown with "include previews".
- "Backup now" buttons that trigger a config backup are now labeled "Backup
  config now" so they are not mistaken for a Users & Access backup.
- License page: the hard-refresh note now only suggests a refresh if paid
  features do not appear after installing a key (the app already refreshes
  itself in most cases).

## [1.2.1 - 1.2.3] - 2026-07-19
### Added
- Brand icons: the Simple Icons set (pinned, bundled into the image at build
  time, so the app still makes zero external calls) shows product logos with
  brand colors in Live State application rows and global search results, with
  a colored initials fallback; the authentik/okta/auth0 tags carry their
  logos.
- Instant tooltips: informational tooltips appear immediately instead of
  after the browser's long hover delay.
- Unbacked changes updates the moment a backup completes (drift is zero by
  definition right after a backup) instead of waiting for the next live-state
  poll; Backup now also refreshes the Overview in place.
### Fixed
- CRITICAL (Authentik): the applications list API filters results through the
  access-policy engine, so applications protected by a policy binding were
  silently MISSING from backups and the Live State view. All application
  fetches now request the full superuser list. The API token's user must be a
  superuser for complete backups - the docs now say so. If your backups
  looked smaller than your tenant, run a fresh backup after upgrading.
- Restore report honesty: a 400 naming a reference field (target, policy,
  group, ...) is no longer retried with that field dropped, which was turning
  real errors into "field is required" noise. Bindings whose target no longer
  exists anywhere are excluded from the plan as calm skips with a clear
  explanation instead of being attempted and failed.
### Security
- Snapshot read, delete, and cache-file paths are now built and containment-checked
  inline at every filesystem access (normalized path + prefix check on the data
  directory), verified locally with CodeQL to produce zero path-injection findings.
  Replaces the 1.2.2 helper approach. No behavior change.
- Hardened snapshot file access: manifest and changes-cache reads/writes now go
  through a containment-checked path helper, resolving CodeQL path-injection
  findings. No behavior change.

## [1.1.4 - 1.2.0] - 2026-07-18
### Added
- Tenant Overview redesigned as a Live State workspace: full-width
  master-detail layout with a category rail (Directory / Applications /
  Security & access / System) showing live object counts and drift chips vs
  the latest backup, an object table with a backup-status pill per object,
  and a side-by-side detail view with changed fields called out. Per-object
  Restore from both the rows and the detail view.
- Live users (Business/MSP): the Directory rail includes the live user
  directory compared against the latest Users & Access snapshot. Loaded on
  demand and cached (new "Live State users cache" setting, default 60
  minutes) so user APIs are never hammered; Restore on a deleted user opens
  the Users & Access restore with that user preselected. New "Refresh Config
  from provider" and "Refresh Users from provider" buttons, both debounced.
- Global Live State search: one box searches every category at once by name
  or id (users included once the directory is loaded), with grouped results
  that click through to object detail.
- Changes page: compare any backup against any other backup or the current
  live configuration - totals, per-category filter chips, changed-field
  lists, before/after JSON, and Restore from the From backup. The Unbacked
  changes stat on the Overview clicks through to it.
- Tenant trend charts (changes per backup, objects over time, backup size)
  with a Show/Hide Trends toggle.
- Backups page: Type (manual/auto) and Status columns; failed backup
  attempts now appear in the list with their error instead of disappearing.
- Users & Access page: changes-vs-previous summary per snapshot.
- Server-side paging on Live State object and user lists with a 50/100/250
  page-size picker; lists are name-sorted and counts always reflect the full
  set.
- Snapshot Explorer (tenant sidebar): open any snapshot and browse it by
  category, with a status badge on every object vs the latest backup
  (unchanged / modified / deleted in latest / new in latest), side-by-side
  object detail with the changed fields called out, and a one-click object
  Restore that opens the dry-run preview with just that object selected.
- Backups page: the snapshot table now shows objects captured, snapshot size,
  Full-DR dump size, and a changes-vs-previous summary per snapshot (computed
  once and cached). Both backup tables support multi-select with select-all.
- Backup deletion: admins can bulk-delete config and Users & Access snapshots.
  Deletion asks for your password (re-auth), and both deletions and denied
  attempts are recorded in the audit log.
- Full-DR: an "event and session data" option per tenant. Excluded skips the
  rows of ephemeral and history tables (login sessions, background task logs,
  event history) from the database dump - typically a 90%+ size reduction on
  long-running instances. Tables stay in the dump, so restores boot clean.
  Default is Included (existing behavior).
- Authentik Users & Access snapshots now capture and count policy bindings
  that reference a group or user. The snapshot table shows "Policy bindings"
  for Authentik tenants instead of a structurally-zero "Assignments" column
  (Authentik grants app access via bindings, not direct assignments).
- Installing a license now applies its features immediately - the app
  re-reads the session and updates the nav without a sign-out. A note under
  the license key field recommends a hard refresh after install.
### Changed
- Full-width app shell (the centered content cap is gone) plus a typography
  pass: larger section titles and stat values.
- The Overview's status cards and out-of-sync banner merged into a single
  status strip (health, schedule, last backup, unbacked changes, Backup now).
- The Explorer page merged into the Overview's Live State panel; snapshot
  browsing lives on the Backups page. Old Explorer links land on Overview.
- Policy and flow-stage bindings show readable labels (what they bind)
  instead of raw UUIDs in Compare and Changes.
- Restore buttons are always visible on object rows, and every informational
  tooltip carries the visible info icon.
- "Diff selected" is now "Compare", and results render as a readable table
  (change, category, object, changed fields) with per-object JSON on demand
  instead of a raw JSON dump.
- Builds stamp asset URLs with the commit id, so browsers and CDNs can never
  serve a stale script or stylesheet after an upgrade.
- Leftover Close buttons removed from the Backups and Users & Access pages;
  Delete buttons sit to the right of Compare / Back up now.
- Tooltips are now carried by a visible (i) icon next to the label or control
  instead of invisible hover-on-text, everywhere in the app.
- The Full-DR field explains dump size behavior; docs updated to match.
- New tenant-scoped navigation (v1.2 shell, phase 1). The tenant becomes the
  workspace: picking a tenant (dropdown, top of the sidebar) opens its own
  pages - Overview, Backups, Users & Access, Activity, and Settings. With a
  single tenant the app enters that workspace directly and shows no dropdown.
  With two or more, the all-tenants dashboard is the landing page, reachable
  any time via "All tenants".
- Admin pages (Orgs, App users, Audit, License, System settings) moved into a
  collapsible Administration group. License and System settings are now
  separate pages. The app-users page is titled "App users" to distinguish it
  from IdP users. Items an installed license does not include are hidden
  rather than shown locked.
- The global Events page is replaced by a per-tenant Activity page.
- Pages are deep-linkable: tenant pages at #/t/<id>/<page>, global pages at
  #/<page>. Old links redirect.
- Timestamps in the UI are shown in the browser's local time and honor the
  profile time format; the "(UTC)" table columns are gone. Snapshot names and
  storage remain UTC on the backend.
- Backup schedules display as friendly labels ("Daily - 12:00 AM") instead of
  raw cron; custom cron schedules still display as entered.
- The frontend is split into static css/js modules (no build step, same
  image). Assets carry versioned URLs so browsers pick up new code on update.
### Fixed
- Failed backup attempts are no longer invisible on the Backups page.
### Security
- The snapshot browse and object detail endpoints now enforce tenant scoping
  like every other tenant route. Before this fix, any authenticated user could
  read any tenant's snapshot contents by id; on MSP installs that let
  org-scoped users read other client organizations' backed-up configuration.
  Single-organization installs are unaffected in practice (non-admin roles are
  read-all by design there). A regression test now guards the scoping check.

## [1.1.3] - 2026-07-17
### Added
- `PUID` / `PGID` environment variables: run the app under your own user/group
  ids (defaults stay 10001/10001). Removes bind-mount ownership friction on
  NAS setups and matches the common self-hosted convention.
### Changed
- Alert titles, API error messages, and email text use "-" instead of an
  em-dash, matching the project style rule for user-facing text.
### Fixed
- Master key read no longer strips an exact 32-byte key. Key material is
  random bytes, so about 1 in 22 fresh installs generated a key starting or
  ending with a whitespace byte that the reader then stripped, and the app
  rejected its own key ("must be exactly 32 bytes") on every encrypt. Keys in
  files longer than 32 bytes (hand-made, trailing newline) are still trimmed.
  Existing working installs are unaffected: a key that read correctly before
  reads identically now.
- First-boot umask leak: generating the master key set a restrictive umask that
  leaked into the app process, so every directory the app created before the
  first container restart was unwritable by its own owner (0500) and first
  backups failed with a permission error. The umask is now scoped to the key
  write only, and the entrypoint self-heals any dirs or files left
  owner-unwritable by earlier versions - updating the image fixes affected
  installs automatically.
- Community tier: the tenant form no longer offers Users & Access backup when
  the installed license lacks it. The control is disabled with a short note
  instead of failing at save time with an error. (Applies on every path into
  the form, including the first "+ Add tenant" open.)
- The UI shell (HTML) is served with Cache-Control: no-cache, so browsers pick
  up a new version immediately after an image update instead of running stale
  JS against a newer API.

## [0.8.14 - 1.1.2] - 2026-07-13

- Config backup, drift detection, and restore (with dry-run) for Authentik,
  Okta, and Auth0.
- Users & Access backup and restore (users, group memberships, app
  assignments) for all three providers.
- Client orgs and org-scoped roles for MSPs (v0.9.0), validated live:
  org-scoped users see only their own org's tenants, org admins can back up
  and restore them, org viewers are read-only.
- Envelope encryption at rest, offline Ed25519 license verification, no
  telemetry, no phone-home.
- Zero-config deployment: `docker compose up` with no required configuration,
  self-seeding master key with a never-regenerate guard.
- VChart dashboard, light/dark themes, timezone-aware scheduling, serial
  backup queue, alerts (email/webhook), audit log, TOTP MFA.
No functional changes from 0.9.0; this release marks the version milestone.
### Added
- Org bulk CSV tools on the Orgs page (MSP): Export CSV (all orgs, all
  fields), Template (correct columns plus an example row), and Import CSV.
  Import validates each row like the form, skips rows whose org name
  already exists (never overwrites), and reports imported / skipped /
  error counts with row numbers.
- Multi-architecture image: builds now publish linux/amd64 and linux/arm64
  under the same tag. Apple Silicon Macs, Raspberry Pi, and other ARM hosts
  pull a native image instead of running under emulation. The compose stack
  is unchanged and works on Linux, macOS, and Windows (Docker Desktop/WSL2).
- README: platform support section covering Linux/NAS, macOS, Windows, and
  ARM boards, with named-volume and reverse-proxy guidance.
- MSP tier (requires a license with the `msp` feature):
  - Client orgs: group tenants per client, with contact info, notes, billing
    memo, billing cadence, and next renewal date. New Orgs page (admin only).
  - Org-scoped roles: `org_admin` (backup, browse, restore within their org's
    tenants) and `org_viewer` (read-only within their org). One org per
    scoped user.
  - Server-side scoping on every endpoint: tenants, snapshots, diffs, backups,
    restores, Users & Access, dashboard summary/trends, events, and recent
    runs are all filtered by the user's org. Tenants outside the org return
    404 so other clients are never enumerable.
  - Dashboard renewals card: orgs with a renewal date in the next 60 days
    (or overdue) surface for admins.
  - New doc page "MSP & client orgs", shown only when an MSP license is
    installed.
- `/auth/me` now returns the license feature list so the UI can gate
  features for non-admin users without exposing license details.
### Changed
- Dates are US-format (MM/DD/YYYY) everywhere users see them: org renewal
  dates in the Orgs table and dashboard renewals card, the CSV template
  example, and CSV export. The org CSV import accepts MM/DD/YYYY (and the
  previous YYYY-MM-DD for compatibility); storage stays ISO internally.
- Deleting an org keeps its tenants and users (they are unassigned, not
  removed). Roles admin/user continue to behave exactly as before; existing
  installs are unaffected until an MSP license is installed.
### Security
- Org CSV import: row-level error messages for malformed input no longer
  include raw exception text (which could expose internal details). Our own
  validation messages (bad cadence, bad date, missing name) are unchanged.
  Resolves the CodeQL "information exposure through an exception" finding.
- Follow-up to 0.8.14: snapshot paths now also pass a realpath containment
  check (resolved path must stay inside the data directory), and the webhook
  test response is built exclusively from untainted values. Defense in depth,
  and shaped so static analysis can verify it.
- Path-safety: tenant slugs and snapshot timestamps are strictly validated at
  the storage boundary (and slug format at tenant creation), making path
  traversal structurally impossible even for authenticated admins.
- Exception details no longer flow into HTTP responses (webhook/email test
  errors, pg_dump failure text) - full detail goes to server logs instead.
- CI workflow GITHUB_TOKEN now defaults to read-only permissions; jobs that
  need more declare it explicitly.

## [0.7.11 - 0.8.13] - 2026-07-12
### Added
- **Dashboard charts** (VisActor VChart, vendored - no CDN): changes over the
  last 14 days (stacked add/update/delete), backup runs by outcome, and storage
  by tenant (donut). Theme-aware - charts re-render when you flip light/dark.
  New `/dashboard/trends` endpoint feeds them.
- **Design pass**: Inter typeface (vendored, self-hosted), tabular numerals in
  tables and stat cards, brand palette pulled from the logo (accent is now the
  logo blue; gold appears as the active-nav indicator and paid-tier name),
  refined radii (larger on cards/modals), button transitions, visible focus
  rings for keyboard navigation.
- **Auth0 Users & Access backup + restore** - the last provider gap. Backup
  captures users (paged, with a loud failure instead of a silently partial
  export past Auth0's 1,000-record pagination cap), role assignments, and
  organization memberships (roles and orgs ride the group bucket with a `kind`
  tag; Auth0 has no user-to-app assignment concept). Restore is create-only and
  additive like the other providers: missing users are recreated blocked with a
  random password (send a reset, then unblock), matched by email; role/org
  edges re-added by natural key. Social/enterprise users are reported, not
  recreated (their identity lives at the external IdP). Organizations are
  skipped gracefully on plans without the feature.
- Tenant form now offers Users & Access for Auth0; provider-specific manual
  steps shown in restore previews. 3 new mapping tests (25 total).
- Light/dark theme toggle (sun/moon button in the sidebar user area). Preference
  is saved per user in their profile, with a local fallback so the login screen
  remembers it. Logos swap automatically per theme; the entire palette is
  CSS-variable driven, dark remains the default.
- Zero-config deployment: `docker compose up -d` is the entire install. A new
  entrypoint generates the master encryption key on a truly fresh first boot,
  fixes volume ownership, then drops root -> uid 10001. Compose example (and
  README) rewritten around named volumes with zero prerequisites; bind-mount
  swap documented.
- Never-regenerate protection, two layers: the container refuses to start if
  the key file is missing while data exists, and the app refuses to boot if
  the mounted key cannot decrypt the existing database. No path silently
  regenerates a key over encrypted data.
- Setup wizard and deployment doc now tell you to back the key up immediately,
  with the exact `docker cp` command.
- Friendly scheduling: Daily/Weekly/Monthly + time dropdowns (with a custom-cron
  escape hatch) replace raw cron fields in the tenant form and Settings; new
  org-wide default Users & Access schedule; new tenants prefill from org defaults.
- Org timezone (Settings): all schedules are evaluated in it, DST-aware; jobs
  re-register automatically when it changes. Snapshot names/storage stay UTC.
- Per-user time format (Profile): automatic / 12-hour / 24-hour; Events and
  Audit timestamps render in the viewer's local time.
- Serial backup queue: backups run one at a time by default (safe for modest
  hosts), each starting the moment the previous finishes; opt into parallelism
  with IDPVAULT_BACKUP_WORKERS. A 1-hour misfire grace runs delayed jobs late
  instead of skipping them.
- Licensing doc: three-plan comparison (Community / Business / MSP) with the
  idpvault.com purchase link; "Get a license" link in Settings -> License.
- Docs topics support license-feature gating (groundwork for MSP-only pages).
- Clickable "Unbacked changes" dashboard card: opens a per-tenant breakdown
  (count, provider, last backup incl. failed status) with a Backup now button
  per row.
- Provider capability flag (`supports_identity`): the Identity button is
  disabled with an explanatory tooltip for providers without identity backup
  (currently Auth0), and the API rejects unsupported identity backups cleanly
  instead of recording a failed run.
- "Set password now" option when creating users: the admin sets an initial
  password and the account is active immediately - no SMTP required. The invite
  link flow remains the default.
- Smoke-test suite (22 tests: crypto envelope + tamper rejection, license
  verification/forgery/grace/gating, restore plan matching incl. rename vs
  recreate and binding remapping, password hashing, alert formatting) and CI
  now **runs the tests before building** - a failing test blocks the image
  from ever reaching the registry.
- **In-app Docs.** New "Docs" item in the sidebar (visible to all users) with
  nine guides: getting started, backups & snapshots, drift & events, config
  restore (per-provider coverage), identity backup & restore, alerts, users &
  security, licensing & tiers, and deployment & proxy.
- **User seats are license-gated.** The free Community tier includes exactly one
  account - the admin created at first run. Adding users requires a paid license
  (which is unlimited-seats unless the key carries a `max_users` cap; mint tool
  gains `--max-users`). Enforced server-side (402) and in the UI (Add user
  grayed with an explanatory tooltip); the License panel shows the seat count.
- **Open-core licensing.** IdPVault runs free in the Community tier (1 tenant,
  full config backup & restore) and unlocks more tenants plus identity backup &
  restore with a paid license key. Keys are Ed25519-signed tokens verified
  entirely OFFLINE against a public key embedded in the app - no phone-home,
  no telemetry, nothing leaves your network.
- Settings → License: install/remove a key, see tier, customer, expiry date with
  countdown, entitlements, and grace-window warnings. Renewal keys can be
  installed early - their term extends from the previous expiry.
- Server-side enforcement at every paid door (not just hidden buttons): tenant
  creation beyond the licensed limit, backup/restore for over-limit tenants, and
  all identity backup/restore paths return 402 with a clear message; scheduled
  jobs for unentitled tenants skip with a log line. UI grays the affected
  buttons with explanatory tooltips.
- **Non-destructive downgrade.** If a license expires (after a 3-day grace
  window) or is removed, nothing is deleted: the oldest tenant stays fully
  live, other tenants keep their data and snapshots but pause backup/restore,
  and identity features pause - everything resumes the moment a valid key is
  installed.
- `tools/mint_license.py` - KelTech-internal key minting (Ed25519, annual/multi-
  year, `--extend-from` for renewals).
- Repository licensed under the **Business Source License 1.1** (production use
  permitted except offering IdPVault as a hosted service; converts to Apache
  2.0 on 2030-07-12).
- **Okta app restore-apply.** Deleted apps are recreated from the snapshot
  (label, sign-on mode, settings, visibility, profile; original active/inactive
  state honored) and changed apps are updated in place. Because IdPs redact
  secret material from every export, a recreated app comes back with
  **regenerated credentials** (new OIDC client secret / SAML cert) - the restore
  report marks these `created_new_credentials` so you know to re-point the
  integration. Okta's own internal apps are skipped. Group↔app assignments are
  re-linked via identity restore (natural-key remapping).
- Config restore-apply for **Okta** (`push_object`): create-or-update of groups,
  network zones, all four policy types, identity providers, and event/inline hooks
  via the Okta API (PUT full-replace to update, POST to create), through the
  adaptive rate limiter, with dry-run preview, per-object reporting, and the
  existing confirm gate. System objects (system policies/zones, BUILT_IN and
  app-sourced groups) are skipped; apps, authorization servers, schemas, and
  profile mappings are deliberately excluded from auto-restore (backed up and
  browsable, restore is roadmap).
### Changed
- Tenant form placeholders are now provider-aware neutral examples (Acme Okta /
  acme-okta / https://acme.okta.com etc.) instead of KelTech-specific text.
- Logos are sized by width in both themes, so the dark-theme logo now renders
  at the same visual size as the light-theme one (sidebar and login card).
- Theme toggle moved to its own icon button beside the username (right of
  "user · role" in the sidebar), leaving Profile and Log out as a clean pair.
- README refreshed: copy-pasteable compose stack, updated status/layout, serial
  queue + org-timezone noted in features.
- The identity feature is now presented as "Users & Access" across the UI and
  docs ("identity" is overloaded in IAM). The license feature key stays
  `identity`, so existing keys are unaffected.
- Authentik identity-restore manual steps are now full-DR-aware: with a
  Postgres URL configured they point to the pg_dump for credential recovery;
  without one they explain credentials won't come back via API restore and how
  to enable full-DR.
- Alert subscription renamed: "Configuration drift detected" is now "Changes
  detected during backup" (the change list is included in the backup message).
- Identity restore UI rebuilt to match the config restore experience: same
  modal, dry-run preview into a plan table (action / object / status) with
  per-user checkboxes, Select all / Unselect all, and an apply button showing
  the selection count. Post-apply report uses the same table with per-category
  ok/failed statuses. Docs updated (users & security).
- Docs and UI copy style pass: em-dashes removed from all user-facing text
  (9 in-app doc pages, headings, tooltips, placeholders, toasts, empty-cell
  markers); licensing table "not included" cell now says so explicitly.
- Events table column header now reads "Snapshot (UTC)".
- Bindings in alerts and events are labeled by what they connect
  ("binding: app-it-tools-user") instead of "?".
- Alert change lines use `[+] [-] [~]` prefixes - leading `+`/`-` characters are
  markdown bullets in Slack/Mattermost and were being swallowed by the renderer.
- **One email per backup run.** Drift is only ever detected during a backup, so
  the change details now ride inside the backup email ("Backup complete - changes
  detected", listing what was added/removed/changed per object) instead of a
  second back-to-back drift email. Subscription categories unchanged: with
  changes it sends under "drift detected" (falling back to "backup succeeded" if
  that's what's subscribed); without changes, the plain backup email.
- Okta's server-derived per-app objects (app user schemas, profile mappings) no
  longer appear in restore plans at all - Okta regenerates them automatically
  when an app is recreated, so they were noise/scary-red rows with no action.
  They remain backed up and browsable in snapshots.
- Object names in plans/events prefer the friendly `label` over the internal
  `name` (Okta apps now show "GoDaddy", not `godaddy`).
- Shortened the not-auto-restorable note so it isn't truncated in the report.
- Restore dialog: removed the redundant "Everything in this snapshot" radio;
  per-item checkboxes with explicit **Select all / Unselect all** buttons are the
  selection mechanism.
- Non-auto-restorable resource types (e.g. Okta apps) are now **visible** in the
  restore preview whenever they differ from live - a deleted app shows as
  `create … unsupported` with an explanatory note - instead of being silently
  omitted from the plan. Unchanged unsupported objects stay hidden to avoid noise.
- Okta server-managed fields (`created`, `lastUpdated`, `lastMembershipUpdated`,
  `_links`, `_embedded`) no longer count as config in drift/restore comparison -
  plans and events show only real changes.
### Fixed
- Users & Access restore preview no longer prints a user's email twice when
  the display name is the email.
- Links now use the accent color (were browser-default blue, unreadable on the
  dark background).
- Tenant form: "Users & Access backup" label no longer wraps to two lines and
  misaligns the grid (detail moved to a hover tooltip).
- Authentik scalar list fields (e.g. an outpost's `providers`, `property_mappings`)
  are compared as SETS - Authentik returns them in arbitrary order, which made the
  Embedded Outpost show a permanent phantom "update" (same 15 providers, shuffled).
- Restore comparison is now **remap-aware**: snapshot objects have their internal
  cross-references translated to current live ids before diffing (Authentik), so a
  binding referencing a recreated app compares as identical instead of showing a
  perpetual phantom "update" on every restore run. Restores now fully converge.
- Authentik policy/flow-stage **bindings no longer duplicate on re-restore**:
  bindings have no name, so they now match by a composite of what they connect
  (policy/group/user + target + order, with id remapping applied) instead of
  their server-assigned pk - a binding recreated in a previous run is recognized
  as the same binding. Note: restore is additive; a duplicate created before this
  fix must be removed manually in Authentik.
- Authentik `pk` no longer counts as config in comparisons - a recreated object
  whose only difference is its new internal id shows `identical` instead of a
  phantom update.
- Authentik updates for applications and flows now use the correct SLUG detail
  routes (their APIs aren't keyed by pk) - fixes an update wrongly falling back
  to create and failing on slug uniqueness.
- **Duplicate-create trap on re-restore**: plan matching is now hybrid - internal
  id first (renamed objects still match themselves), then natural key
  (slug/name/label). Previously an object that had already been recreated (new
  internal id) showed as "create" again on the next preview of an older snapshot,
  and applying could create a duplicate (Okta allows duplicate app instances).
  Per-provider natural keys added for Authentik (slug/name/domain) and Okta
  (app label, group name, policy/zone/idp/hook name).
- **Authentik reference remapping**: objects that reference other objects by
  internal id (policy bindings → application, app → provider, flow references)
  now resolve deleted-and-recreated targets by natural key (slug/name) - old
  snapshot ids are remapped to the current live ids, including recreations from
  a previous restore run. Fixes `POST policies/bindings -> 400 {"target": …}`
  after restoring a deleted application.
- **Authentik application restore was broken** ("no write path known for None"):
  objects from non-polymorphic endpoints (applications, policy bindings, groups,
  flows, brands, certificates, outposts) carry no `meta_model_name`, so write-path
  resolution failed. A resource-type fallback map now routes them correctly -
  deleting an Authentik app and restoring it works.
- Authentik updates switched from PUT to **PATCH** with self-heal (drop the exact
  fields a 400 error names, retry): a full-replace PUT re-validated untouched
  fields (e.g. a proxy provider's `external_host`) and failed updates that never
  meant to change them.
- Phantom provider updates eliminated: Authentik's denormalized read-only
  back-references (`assigned_application_name/slug`, backchannel variants) no
  longer count as config in drift/restore comparison - deleting an app no longer
  flags its provider as "changed".
- Restore summary key typo (`statuss` → `statuses`) - the Applied line in the UI
  and restore alerts now show the per-status counts (skipped/updated/failed/…).
- Header version badge was hardcoded (stuck at v0.7.2); it now reads the running
  version from `/healthz`.

## [0.3.0 - 0.7.10] - 2026-07-11
### Added
- Per-item selection in the restore preview: actionable rows (create/update) get
  checkboxes and a select-all, and Apply restores only the checked objects - the
  config-restore analog of the identity tool's per-user selection.
- Config restore-apply for **Auth0** (`push_object`): create-or-update of clients,
  connections, resource servers, roles, and rules via the Management API (PATCH to
  update, POST to create), with dry-run preview, per-object reporting, and the
  existing confirm gate. Auth0 system objects and singletons (tenant settings,
  branding, custom domains, actions) are excluded from restore.
- Provider-driven Add-Tenant form: Provider is chosen first and the required fields
  adapt to it - Auth0 shows Client ID + Client Secret; the Full-DR Postgres URL and
  identity-backup fields appear only for providers that support them.
- Deployment / reverse-proxy hardening: canonical **Public URL** setting used for
  email links, HTTPS/secure-cookie detection (honours `X-Forwarded-Proto`), and an
  optional strict **Host enforcement** toggle (default off; health/metrics exempt).
- uvicorn started with `--proxy-headers` for correct scheme/host behind a proxy.
- Login brute-force protection: configurable failed-attempt lockout (default 5
  attempts, 15-minute lockout), tracked per account; audit-logged on lockout.
- Security response headers (X-Content-Type-Options, X-Frame-Options: DENY,
  Referrer-Policy, Content-Security-Policy).
- Session/trust cookies set `Secure` automatically when served over HTTPS.
- Self-health alerting: a daily check alerts (new "Backup overdue / stale"
  category) if a scheduled tenant has no recent successful backup.
- Settings for login policy (max attempts, lockout minutes) and stale-backup
  threshold (hours).
- Design pass 2: loading skeletons (shimmer rows) replace "Loading…" text.
- Empty states with icon + message + call-to-action across all tables.
- Rich alert formatting: Slack/Mattermost/Discord attachments with a colored
  severity bar, title, body, and structured fields.
- Alert event catalog with per-event subscriptions: configuration drift,
  backup failed, backup succeeded (off by default), restore applied.
- backup-success and restore-applied alerts wired into the pipeline.
- Webhook format selector (auto / Slack / ntfy), "Send test alert" button, and
  in-app explanation of what alerts fire and when.
- Admin "Reset MFA" for a user (e.g. lost authenticator).
- Configurable MFA trusted-device lifetime - skip the code within a set window;
  default 0 (always prompt).
- Design pass 1: left sidebar navigation, refined design-token system, inline
  SVG icons, sticky topbar with page title.
- Hash routing - refresh, back/forward, and bookmarks preserve the current page.
- Admin-triggered password reset; self-service profile email; "Forgot password"
  on the login screen (emailed reset link).
- Zero-config first-run setup wizard (create admin in-browser; no admin creds in
  the stack YAML required - env-var bootstrap still supported for headless).
- Self-service profile: change password, enable/disable TOTP MFA (stdlib TOTP +
  QR enrollment; secrets encrypted at rest); MFA enforced at sign-in.
- Identity backup (opt-in per tenant): users, group memberships, and
  provenance-aware app assignments (group-inherited vs direct), separate
  schedule/storage/retention.
- Header-driven adaptive Okta rate limiting with configurable reserve headroom;
  measured backup-duration estimate and cadence recommendation.
- Identity restore: dry-run preview, then create-only additive apply with
  natural-key ID remapping (login / group name / app label) so recreated-object
  id changes don't break edges. Selectable per-user restore.
- Okta config coverage completed: profile mappings, user types, per-app schemas.
- Drift + backup-failure alerts (webhook + email).
- Audit log viewer, snapshot object browser, Prometheus metrics endpoint.
- Tenant clone/promote (restore a snapshot into another same-provider tenant).
- Authentik full-DR mode (encrypted pg_dump alongside config snapshots).
- Restore engine: dry-run preview + dependency-ordered apply for Authentik with
  per-object restore reports.
- Events feed from backup diffs; dashboard cards (coverage, unbacked changes,
  storage); backup-run tracking including failures.
### Changed
- Restore ordering and never-restore sets moved onto each provider adapter
  (`restore_order` / `never_restore`) instead of being hardcoded to Authentik, so
  each IdP restores in its own dependency order. Authentik behavior unchanged.
- Object identity now recognizes Auth0 `client_id` (restore + diff matching) so
  clients no longer collide on an empty id.
- Auth0 adapter now authenticates via OAuth2 **client-credentials**: the stored
  credential is the M2M app's `client_id:client_secret`, and the adapter mints a
  fresh Management API token per run (cached until near expiry). Fixes scheduled
  Auth0 backups silently failing once a pasted Management token expired (~24h).
- Spacing under the Public URL help text in Settings.
- Tighter in-table action-button density.
- Emails are now branded HTML (inline logo via CID, rounded card, structured
  fields) with a plain-text fallback. Applies to all types: alerts, invites,
  password resets, test email.
- Settings reorganized: core security/operations settings on top, optional SMTP
  and Alerts below.
- Tenant/user Delete moved to a red button; row actions consolidated.
- Volatile fields (usage counters, denormalized expansions) normalized out of
  drift detection and restore planning.
### Fixed
- Drift detection silently broken for any tenant with identity backup enabled: the
  `identities/` sub-directory was being listed as a config snapshot and, sorting
  after the timestamped snapshots, made every backup diff the just-written snapshot
  against itself - so drift was never detected and the Events feed stayed empty.
  `list_snapshots` now only returns real config snapshots (dirs containing
  `objects.json.enc`), which also corrects retention pruning.
- Auth0 restore self-heal now also handles **nested** read-only fields: Auth0 reports
  some rejected fields as "Additional properties not allowed: X on property Y" (e.g.
  `jwt_configuration.secret_encoded`); the write descends into the named sub-object,
  strips the field, and retries - not just top-level fields.
- Auth0 config restore writes now self-heal against Auth0's strict schema: when a
  PATCH/POST is rejected with "Additional properties not allowed: <field>" (a
  read-only/computed export field), that field is dropped and the write retried,
  looping until Auth0 accepts the body. Only fields Auth0 explicitly rejects are
  dropped, so real config is never lost. `callback_url_template` is pre-stripped.
- Restore/drift comparison no longer treats server-assigned identity and timestamp
  fields (`id`, `client_id`, `created_at`, `updated_at`) as configuration, so an
  object that differs only by its internal id (e.g. an Auth0 role deleted and
  recreated with a new id) correctly shows as identical instead of a phantom update.
- Config restore now matches snapshot objects to live objects by **natural key**
  (name / identifier / client_id) instead of the server-assigned id, so an object
  that was deleted and recreated (with a new id) is recognized as existing - no more
  duplicate-create 409s - and updates PATCH the correct live object.
- **Auth0 rate limiting**: Management API calls (export and restore) retry on HTTP
  429 with backoff honouring `Retry-After`, so restores no longer fail when the
  tenant's global Management API limit is hit.
- Auth0 backup aborting on a single endpoint: single-fetch endpoints (tenant
  settings, custom domains, branding) are no longer sent pagination params
  (Auth0 returned 400 for `/custom-domains`), and feature-gated/deprecated
  endpoints (custom domains = paid, rules = deprecated) that return 4xx on a
  tenant are skipped rather than failing the whole export. Core endpoints stay
  strict.
- Webhook payload format for Mattermost and generic incoming webhooks (now sent
  Slack-compatible instead of ntfy-style).
- Tenant and user action buttons kept on a single row.
- Additive column-migration guard for post-table schema additions.

## [0.1.0 - 0.2.0] - 2026-07-10
### Added
- Multi-user: session login, admin/user roles (server-enforced), email invites,
  SMTP + settings, tenant editing with token rotation.
- Initial release: encrypted config snapshots (envelope AES-256-GCM), provider
  adapters (Authentik / Okta / Auth0), cron scheduler, retention, diff engine,
  minimal web UI. Deployed as a single self-contained image + Postgres.
