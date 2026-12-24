# Changelog

## 0.7.1

Released 2026-12-24. Optional reply timers, natural-fire warnings, and clearer settings and notifications.

- Group Settings into General, Work, Notifications, Control, and Timers tabs with keyboard navigation and a sticky Back header.
- Add an independent, default-off fire-effect setting. Highlight new settings with unread counts on the Settings button and relevant tab; acknowledge only after the tab is viewed and the acknowledgement is saved.
- Add a standalone optional reply wait timer with custom limits of 1–1440 minutes and one remaining/overdue minute label per outer card (workspace cards summarize the longest-waiting session). Retain the visual ticket warning after a sent Claude request has produced a new response and returned to idle. Do not start from old idle sessions, permission requests, or interrupted work. Pause clocks when timers are disabled. Color the ticket, trace the card border clockwise, and show restrained natural-fire animation along the top of overdue sessions and their topics (a still flame under reduced motion); collapsed topics show larger high-contrast warning badges without clipping. Strengthen the timer border and gently nudge cards every four seconds in the last 20%, respecting reduced-motion settings. No task completion, session send, or desktop notification occurs on expiry.
- Keep Inbox in a height-limited window with two-line previews and expandable full messages. Mark the currently unread items as read in one atomic update, leaving native requests untouched.
- Allow returning directly from dated history to current Focus, including through Inbox Continue work. Preserve session drafts and targets.
- Timers and fire effects are off by default for new installs. No new plugin capabilities, OS background service, or remote telemetry.

## 0.7.0

Released 2026-12-15. Pod now brings unfinished work, direct session input, and important updates into one place.

### Focus and continuing work

- Keep Focus and Graph one click apart. New installations start in Focus; existing view and Control placement preferences are preserved.
- Show one unfinished task with its latest request, Markdown reply, and next-step suggestion. Keep idle and ended sessions open until their workspace is explicitly completed. Next task browses without completing or dismissing work.
- Write a plan, question, or instruction directly to the exact session. Keep each session's draft and attachments separate from general Control, including across view changes and incoming updates.
- Keep running agents in a compact connected branch and all sessions in an expandable list. Include other repositories and multiple sessions per workspace by default; completed work remains available in a folded archive.
- Use Organize work to prepare an editable Control prompt covering all unfinished work, including sessions without pending questions.

### Inbox and reminders

- Add an always-visible Inbox entry with an unread count in Focus and Graph. Collect finalized replies, session endings, observed PR check and merge changes, explicit workspace completion, and scheduled reminders; keep native requests easy to find.
- Group streaming reply updates, preserve read state, and start from a baseline instead of presenting old replies as new notifications. Reading an alert never completes its task.
- Schedule reminders through Control, such as “Remind me about this session in 30 minutes.” Save deadlines, support rescheduling/cancellation, and notify while the panel is closed if Orca is running and awake. Overdue reminders are handled after restart or wake; uncertain deliveries require an explicit retry.
- Add Scheduled notifications in Settings. Existing panel-only reminders remain silent until explicitly scheduled.

### A quieter interface

- Move language, theme, default view, repository/topic scope, visible statuses, grouping, and Control preferences into Settings.
- Add System, Dark, and Light appearance; use flatter surfaces, tighter corners, quieter shadows, and readable Markdown.
- Anchor the Focus input outside scrolling work. Combine conversations and briefings in one History view, keep only a compact recent response above the composer, and remove the graph's empty legend and oversized lower Control area.
- Preserve input, selection, expansion state, and reading position across updates. Keep keyboard navigation and narrow-panel controls usable.

### Reliability and compatibility

- Validate the current session address before delivery. Persist send claims, preserve uncertain drafts, and prevent the same request or attachment retry from sending twice. Native permissions and structured questions remain in their original session.
- Read and resume supported native chats through verified Orca session addresses. Add on-demand conversation search with exact workspace boundaries and explicit coverage status.
- Keep session updates within Orca's event-size limit and fetch full snapshots without losing sessions. Retain bounded, compressed worker records and read-only scope isolation.
- Require Orca **1.4.309 or later**. This release adds **desktop notification permission** (notifications:show) for scheduled reminders. It does not install an OS background service or add remote telemetry.

PR check/merge observations and agent reports do not establish deployment success. Conditional deployment monitoring and automatic follow-up execution are not included.

## 0.6.1

- Recover work-history collection when the plugin reaches Orca's storage-key limit. Consolidate existing pages without dropping recorded evidence, and retain readable history if consolidation is interrupted.
- Losslessly compress large worker-owned history, Control conversations, and briefing records to avoid per-value storage limits. Continue reading existing JSON records and preserve panel preferences and user-written notes.
- Apply automatic-briefing retry backoff before provider preparation and request persistence, including when storage itself fails. Show specific storage-limit errors instead of a generic send failure.
- Preserve inherited host APIs when wrapping storage. Add regression coverage for full storage, interrupted consolidation, oversized records, corrupt compressed data, and automatic versus manual retry behavior.

## 0.6.0

- Add Dashboard alongside Graph, Board, and Agent without changing the existing startup view. Keep Control placement, exact targets, source navigation, and drafts across view changes.
- Add Overview, Development, Work flow, Agent, Computer, and Activity tabs. Surface work needing attention, recent recorded changes, merged changes, and review work with links to their evidence.
- Add monthly activity details with month navigation, repository/topic/search scope, PR-author and record-kind filters, full-month totals, paginated records, and selected-record evidence. Historical browsing locks instructions; returning to current work resolves the exact live target again.
- Read merged PR history through the installed GitHub CLI, including work whose workspace is no longer open. Use merge timestamps in the selected timezone, deduplicate PRs, split large searches, cache read results, and show incomplete or failed sources explicitly.
- Collect current CPU, total/free memory, filesystem capacity, related process CPU/RSS, and battery when supported. Label the Pod host, retain only bounded in-memory CPU samples, and query while the Computer tab is visible. CPU samples, processes, and merges do not establish performance causes, productivity, or deployment success.
- Preserve the latest successful Git result on a failed refresh. Keep complete-month totals and merged-change previews independent of the first 100 displayed records.
- Keep monthly filters, records, and selected evidence mounted across metadata polling. Use a compact historical Control summary and JSON-safe legacy record responses.
- Add dashboard widget preferences, English/Korean labels, source timestamps, and coverage warnings. No new plugin capabilities, process-control actions, or background service are added.

Current boundaries: GitHub CLI authentication and a supported GitHub origin are required for merged-PR history. Topic-scoped PRs require a known workspace/topic link. Pod activity begins with collection; gaps remain visible. Computer metrics describe the Pod execution host; remote attribution, memory pressure, temperature, and deployment tracking are not inferred.

## 0.5.0

Control is now the main place to understand, prioritize, and continue work across sessions. The map stays available for navigation, with dated work history stored independently of provider conversations.

### Control and continuity

- Select a workspace or session to prepare its context in Control. Preserve target-specific text and attachment drafts, request labels, and source navigation across selection changes.
- Add on-demand overviews, configurable periodic briefings, and important-change notices for embedded Claude and Codex. Choose all projects or the current scope. Skip unchanged input, defer while composing or busy, and back off failed requests.
- Store completed overviews and per-target briefings separately from provider history. Failed or interrupted requests retain the last good result; resetting or switching providers preserves Pod's records.
- Choose a fixed Bottom, Right, or Left Control position, or opt into Auto. Preserve placement through resizing, folding, and view changes; provide full reading and restore controls.
- Simplify header actions, move New conversation into the Control menu, and remove the how-to screen and instructional empty states.

### Priorities and work history

- Add P0/P1/P2 badges to workspace cards, board rows, and Control, with a shared priority filter and a visible reason.
- Persist user overrides and support returning to automatic classification. P0 is user-designated; automatic P1 reflects real questions, blocked sessions, or failed PR checks without an active session. Ordinary waiting is P2.
- Record observed replies, questions, notes, workspace states, and PR changes in dated history. Group the day by workspace, inspect evidence, classify records, and explicitly return to the current workspace to continue.
- Preserve historical names, topics, and session references. Mark pre-collection dates and collection gaps; disable current-work actions while browsing history.
- Store immutable history pages and publish their references with a committed collection cursor. Preserve the last good record state on failure and retain history independently of recent briefing/request limits.
- Give Control bounded, target-scoped recent history as source data. Keep agent claims, observed check results, user confirmations, and withdrawals distinct.

### Navigation and layout

- Browse by repository or complete topic path across repositories, and narrow by subtopic consistently in Graph, Board, and Agent views.
- Let the selected embedded Control agent propose a repository's topics and assignments. Review before applying; reject stale proposals and preserve completed work classifications.
- Keep Auto arrange visible and usable in current and historical views. Arrange history independently without overwriting current manual positions; separate topic branches using their actual bounds and preserve stable placement across metadata updates.
- Place date navigation above the map, separate from the docked Control panel.
- Keep cards readable in narrow panels with explicit overview and reading modes. Reveal collapsed groups when navigating to work needing attention.
- Use subtle topic zones and standard provider icons. Keep Context, source windows, zoom controls, and scrolling usable in constrained layouts.

### Reliability and compatibility

- Preserve explicit review checkpoints without treating timestamp-only updates as new work. Reviewing, approval, instruction delivery, and completion remain distinct.
- Track request identity and outcomes across providers; retain target references and drafts through asynchronous updates, failures, and cancellation.
- Preserve existing work notes, preferences, layouts, and provider selection. Older development history containing XP fields remains readable; experience counters, levels, and pixel session characters are not part of this release.
- Extend unit, worker, security, and fictional DOM flow coverage. No new plugin capabilities or background service are introduced.

### Current boundaries

Automatic briefings require activation and a visible Pod panel. History records observations since collection starts and uses bounded excerpts, not complete transcripts or exact historical replay. Structured promise tracking, complete automatic decision extraction, and bot integration remain future work. Native approvals and messages to read-only chat sessions continue in Orca.

## 0.4.9

- Add a persistent Add session button below session conversations and terminal views. Choose Claude, Codex, or a terminal without scrolling back to the tab bar.
- Label the tab-bar action Add session, and prevent duplicate session launches while creation is in progress.

## 0.4.8

- Follow confirmed `/clear` operations in local native Claude chats. Remove previous messages and tool groups from Pod, and show only the new provider conversation when it becomes available.
- Preserve the current view during temporary read failures without restoring pre-clear prompts or cached transcript files.

## 0.4.7

- Drag topic and status group labels to your preferred positions. Remember them across updates, collapsing and reopening groups, and reopening the panel, alongside manually placed workspace cards.
- Keep normal clicks for collapse/expand, suppress hover previews while dragging, and reset saved group positions with Auto layout. Manually placed cards retain their own positions when a group label moves.

## 0.4.6

- Hide hover previews when a graph-card drag starts and prevent pending timers or background updates from reopening them. Resume previews after the pointer moves and enters a card again, including after cancelled drags.

## 0.4.5

- Keep workspace cards where you drop them in the graph, including after background updates and reopening the panel. Remember positions separately for each repository view and topic/status grouping.
- Add Auto layout to restore automatic placement. Moving a card to another group now requires dropping directly on its label; dropping into free space only changes its position.

## 0.4.4

- Add an Answer in Orca button to pending questions in session details and hover previews, including unstructured prompts. Route approval prompts to Orca for review. Terminal sessions open their exact terminal; native chat sessions open their workspace with the currently available public API.

## 0.4.3

- Limit session hover previews to 560 pixels or the visible panel height, whichever is smaller. Scroll long questions inside the preview while keeping the session heading and actions visible.
- Recalculate hover bounds against the visible viewport when an embedded panel resizes.

## 0.4.2

- Show pending questions, choices, descriptions, and multiple-selection guidance directly in session details and hover cards. Preserve structured question inputs from Claude transcripts and clear the pending state when their tool result arrives.
- Show ordinary session hover previews without raw terminal screens. For waiting or approval prompts without structured data, keep the current terminal output as a bounded, wrapped fallback.
- Keep hover cards inside the viewport when asynchronous content changes their height.

## 0.4.1

- Keep an open session conversation mounted when background metadata changes, preserving scroll position, text selection, and expanded tool groups.
- Load conversations immediately after mounting and retain the last successful content during temporary empty reads.
- Update changed chat reply text without resetting the session view, including changes with unchanged timestamps.

## 0.4.0

- Restrict embedded Claude Control to the same three worker-validated session tools as Codex. Remove permission bypass, shell hooks, file tools, and direct Claude chat messaging.
- **Changed:** embedded Control can send to supported agent terminals; chat sessions are read-only. Open a chat in Orca to continue. Claude Code 2.1.325 or later is required.
- Authenticate the local Claude MCP connection, validate exact current targets and tool inputs, reuse duplicate request results, and invalidate pending work when Control stops or changes provider.
- Remove unused plugin permissions and obsolete direct session-input APIs.
- Document permissions, provider data flows, native agent access, and screenshot privacy in English. Public screenshots continue to use fictional data.
- Add reproducible development dependencies, clean type checks, security tests, and CI bundle checks.
