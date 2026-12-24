# Pod

**Pick up the next piece of work. Keep every agent in view.**

Version **0.7.1** · [Release notes](CHANGELOG.md#071)

![Pod graph with fictional example workspaces](images/graph.jpg)

Pod brings unfinished work, its next step, and the session input together. Continue planning or development in the current session, check new results in Inbox, or use Control to reorganize work. The graph, board, and dashboard remain available for the wider view.

## What you can do

- **Reply wait timer:** Configure an optional timer in Settings > Timers, with a custom limit of 1–1440 minutes. A new Claude reply returning to idle starts the clock. Each session shows minutes remaining or overdue; the workspace summarizes its longest-waiting session. A border sweep, warning badges, and a gentle near-expiry nudge help identify waiting replies. Optionally enable a low natural flame along the top edge of overdue sessions and their topics; the fire effect is off by default. New settings are highlighted with an unread count until viewed. Reduced motion is supported. The timer never completes tasks or sends notifications. Work Run has been removed.

- **Keep the surface quiet.** Open Settings from the gear for General, Work, Notifications, Control, and Games tabs. Use the sticky Back button to return. The main view keeps the current work and prompt; settings changes preserve your draft.
- **Continue unfinished work.** Focus presents a session with its latest request, readable reply, and a suggested next step. Saved next steps and explicit next actions in replies appear first; otherwise the card explains what to review or continue. Write a plan, question, or instruction directly to that exact session. Work remains open until its workspace is explicitly completed, even when the agent has stopped, a PR has merged, or there is no unanswered question. **Next task** changes the card without completing or dismissing it.
- **Keep updates in Inbox.** A bell and count stay in the top bar in both Focus and Graph. Inbox separates native requests from new final replies, ended sessions, observed PR check/merge changes, explicit workspace completion, and scheduled reminders. Read/unread affects only the notification; **Continue work** opens the exact session. Agent reports remain reports, and PR checks or merges are not labeled deployment completion. Existing snapshot updates feed Inbox without a new periodic model call.
- **Get reminded at the time you choose.** Ask Control “Remind me about this session in 30 minutes” or “Remind me tomorrow at 9 AM.” Pod saves the exact time and sends a desktop notification with the panel closed, while Orca is running and awake. After a restart or wake, overdue notifications are sent once; uncertain delivery requires an explicit retry. Settings → Scheduled notifications pauses alerts without deleting schedules. Hiding Work reminders only hides the panel section. Seen/cancel stops a scheduled alert; Show now brings it into the panel without sending. Existing panel-only reminders stay silent until explicitly rescheduled. Focus also shows saved next steps and recent reply excerpts; these are context, not proof of unfinished work or automatic notification requests.
- **Switch directly between Focus and Graph.** Both stay in the top bar. Focus keeps the current task prominent, running agents in a compact connected branch, and all sessions under All work. Select a session to read its context and keep its own prompt draft; arrow keys navigate expanded lists and Escape returns to the input. Completed workspaces remain available in a folded archive. Secondary views remain in Settings.
- **Reorganize work through Control.** Use **Control menu → Organize work**, or switch the composer from **This session** to **Control**. The shortcut prepares an editable prompt that includes unfinished sessions without questions. Submit it to review work together with embedded Claude or Codex. General Control and each exact session keep separate drafts. Preparing the prompt does not send instructions or start monitoring.
- **Keep Control compact.** The composer stays close to the work. A recent direct reply appears as one line above it; open it to read the Markdown answer. History opens one chronological list of conversations and briefings, with unchanged duplicate briefings consolidated. Old responses and tool logs no longer occupy the graph's lower half. Original records remain stored.
- **Recover earlier decisions by prompt.** Ask Control to find an earlier discussion or the reason for a decision. It searches conversation text in Orca's existing index, respects selected workspaces, and returns bounded excerpts with titles and dates. Search is on demand, never part of automatic briefings; a disabled or incomplete index is reported explicitly.
- **Read actual terminal conversations.** When Orca provides a session ID, Control reads the transcript instead of a terminal screen. It can read a known completed session without waking it, and never guesses an address from a provider ID.
- **Continue native chats.** Embedded Control can relay an explicitly requested message to a supported native chat with a verified Orca session address, as well as agent terminals. Busy chats queue the input. Delivery acceptance, an uncertain outcome, and a subsequently observed reply are separate from task completion.

- **See work in Dashboard.** Open Overview, Development, Work flow, Agent, Computer, or Activity. Select a current work item to prepare its existing Control target; selecting it does not call a model or send an instruction.
- **Review a month of activity.** Choose a month, repository or topic, PR author, and record kind. Inspect merged PRs, observed checks, decisions, and their sources. Totals cover the complete retrieved month; lists are paginated. Merges are read through your installed, authenticated GitHub CLI. Source errors and partial results remain visible.
- **Inspect the Pod host.** The Computer tab reads CPU, total/free memory, filesystem space, related processes, and supported battery data. It samples while visible and stops requesting on other views. These are host observations; they do not identify a particular agent as the cause of a slowdown.

- **Prioritize current work.** Use P0/P1/P2 badges on the map, board, and in Control. Click a badge to set a priority or return to Automatic, and filter by priority beside the scope bar. P0 is user-designated. Automatic P1 reflects explicit questions, blocked sessions, or failed PR checks without an active session; ordinary waiting stays P2. Control shows the reason. Overrides survive reopening and are bound to the workspace branch.
- **Look back by date.** Open Today’s history or choose a date above the map. Start with grouped workspaces, select one for its records and evidence, and choose Continue in current work to return to its latest available context. Historical browsing is read-only for work actions and preserves your current drafts. History starts with collection, retains gaps and historical names, and is independent of the provider conversation.
- **Find your next stop on the map.** Use Needs you to cycle through P0 and P1 work, with user-designated P0 first. Their groups open and the map moves to the selected card.
- **Select work, continue in Control.** Click a card or session to set Control's context. Keep drafts separately for each target, ask questions, or explicitly relay instructions. Open source conversations when you need them.
- **Prepare a briefing.** With Claude or Codex Control, choose Prepare briefing to read available session records without allowing session-send tools. The last completed briefing is saved separately from provider conversation history; changes since that briefing are marked. Chat-session tools expose recent excerpts, not complete history.
- **Let Control speak first.** Enable periodic briefings and/or important-change notices in Settings → Control → Automatic briefings. Choose an interval from 1–240 minutes and monitor all projects or the current view. Brief me now in Control's menu gives an on-demand overview without writing a question. Automatic checks run while the panel is visible, defer while you compose or Control is busy, and skip unchanged input. Ordinary waiting is not treated as a question. Recent briefings are stored in Pod independently of provider history.
- **Browse by repo or topic.** Choose Topic under Settings → Work scope to find work across repositories, then choose a topic and subtopic. Matching uses the complete topic path, so equally named subtopics under different parents stay separate. Graph, Board, and Agent use the selected scope. Focus defaults to all known sessions, including completed workspaces; choose “Use the scope and statuses below” in Settings to narrow it. Narrowed Focus shows the displayed and total session counts. Your repository choice and per-session drafts remain intact.
- **Organize topics with Control.** Open Manage topics in Settings → Work scope, then choose Suggest classification. The selected embedded Claude or Codex proposes topics, subtopics, and workspace assignments for the named repository. Review the tree, moves, and reasons before applying. Completed work keeps its classification, and a stale proposal requires a new analysis. Edit topics is available in the same menu.
- **Explore the graph.** Group workspaces by topic or status, collapse groups, and zoom. Automatic placement keeps topics, subtopics, and their work in separate tree branches. Drag cards and group labels into free space to keep your own arrangement, or drop a card onto a group label to move it between groups. Positions are remembered for each repository view and grouping mode; the always-visible Auto arrange button resets the current view's positions.
- **Find sessions that need you.** The board and agent views surface approval requests, unanswered questions, and active sessions. Read pending questions and choices in session windows and hover cards, then open the session in Orca to answer.
- **Work inside the map.** Open a session window, read Claude conversations, and view terminal output. Control stays available while you read.
- **Read in narrow panels.** Automatic map views keep cards at their normal text size and center on the selected card or the next item needing attention. Pan to explore, choose the fit icon for an overview, or use Read cards to return. Minimize Context to a title strip and expand it without losing your reading position.
- **Coordinate with Control.** Ask for a status update or relay a message to a selected session. Use the target button on a session row to add a compact target chip.
- **Keep things organized.** Create topics and subtopics, start sessions, edit workspace notes, and close leftover terminal tabs.

## A closer look

### Session window

Read a conversation without navigating away from the graph. Use Control to coordinate supported sessions, or open the session in Orca for direct interaction.

![Session window with a short fictional conversation](images/session.jpg)

### Control

Use the bottom bar to check progress and coordinate sessions. Expand it to read the conversation. Press **Enter** to send and **Shift+Enter** for a new line.

Choose **Bottom**, **Right**, **Left**, or **Auto** in **Settings → Control → Control position**. Bottom is the default. A fixed position stays in place across resizing, folding, view changes, and reopening; Auto uses the responsive layout. Expand in Control's menu temporarily opens the full reading view and returns to the selected position.

Start a new conversation from **Control menu (…) → New conversation**. It resets the provider conversation while retaining Pod's stored work memory and briefings. This action is unavailable while Control is replying.

![Control showing a generic example exchange](images/control.jpg)

### Board

See sessions that need attention first, followed by workspaces grouped by topic or status.

![Board with generic workspace names and agent states](images/board.jpg)

**Screenshot privacy:** screenshots show the earlier layout with fictional demo data; 0.5.0 added priority and dated-history controls; 0.6.0 adds Dashboard and 0.7.0 adds Focus. Names and conversations are generic examples. Real workspace names, branches, pull request details, file paths, commands, and internal discussions are not included.

## Requirements

- Orca **1.4.309 or later** on macOS.
- The `orca` command available in your terminal.
- The GitHub CLI (`gh`), authenticated for the selected repositories, for merged-PR history.
- An installed and signed-in agent CLI for Control. Embedded Claude Control requires Claude Code **2.1.325 or later**, including its restricted mode. Topic organization also supports embedded Codex Control. Pod does not install or update agent CLIs.

## Install

Find Pod in Orca's plugin list, or load a local clone:

```sh
git clone https://github.com/Erlhon9/orca-pod
orca plugin dev load ./orca-pod
```

Review the permissions shown by Orca before approving the plugin. Keep a development folder in place while it is registered; removing it also removes the local plugin.

## Get started

1. Open **Pod** in the Orca sidebar and choose **Focus**. The current task and next-step suggestion appear even if no agent is asking a question; existing installations retain their last view.
2. Read the current card, then write freely in **This session** to continue its planning or development. Selection alone sends nothing. Use **Next task** to browse without closing work, or open the source for its full context and native approvals.
3. Check **Inbox** for new results and scheduled reminders. Switch the input to **Control** or choose **Control menu → Organize work** to review priorities across sessions. Existing work notes remain available from the workspace menu.
4. Click a priority badge to set P0/P1/P2 or return to **Automatic**. Use the date controls for grouped work history and **Continue in current work** to return from an old record.
5. Use **Control menu → Brief me now** for an overview, or configure optional briefings in **Settings → Control → Automatic briefings**. Direct session messages validate the live address before delivery; ambiguous receipts keep the draft and do not automatically resend.

Manual notes, generated briefings, and observed history are stored separately in Pod. Recent replies are excerpts and agent claims remain distinguishable from observed results or user confirmations. A provider conversation reset does not erase Pod's records. History is not a complete decision log or exact replay; automatic semantic extraction and structured promises remain future work.

**Reviewed up to here** records the workspace information you inspected. Reviewing does not approve a request, answer a question, or mark work complete.

| Shortcut | Action |
| --- | --- |
| `/` | Search |
| `i` | Focus the Control input |
| `[` / `]` | Switch repositories or top-level topics in the active scope mode |
| Enter | Send a Control message |
| Shift+Enter | Add a new line |

## Sessions and delivery

Claude terminal sessions can appear as conversations using their local transcripts. Codex sessions and other terminals use the terminal view when a conversation view is unavailable. Session windows in Pod are read-only. Open a session in Orca when you need its full native interface.

Embedded Claude and Codex Control can relay instructions to supported agent terminal sessions. Chat sessions expose their latest request and reply for reading; open the chat in Orca to send a message. A message being accepted or queued does not mean the receiving agent has finished the task.

Shell terminals are not message targets for Control.

## Control agents and language

- **Choose a Control agent.** Use Settings → Control to select from the Orca agent catalog, with detected agents listed first. Claude and Codex have embedded adapters; other agents run in an Orca terminal using their existing installation, login, and permissions. Recent conversation context follows you when you switch.
- **Choose a session agent.** Use Choose another agent in an Add session menu, or the explicit workspace Context action. Detection does not establish sign-in or available usage.
- **English-first UI.** English is the default for new users. Settings → Language also offers Korean and an automatic option. A language change applies when the panel is reloaded, preserving the current draft until then. Existing choices are preserved.

Terminal-based Control shows the agent’s terminal output in the panel and provides an Open in Orca button for login and approvals. These agents use their normal permissions; Pod's embedded tool restrictions do not apply to them. An agent being detected does not prove it is logged in or has available usage. Switching agents carries recent visible conversation context without requiring a reply from the previous provider, so you can switch when its usage is exhausted.

## Permissions and data

Pod requests access to workspaces, agents, terminals, and its own storage so it can display session state and perform the actions you select. Sending an instruction can cause the receiving agent to act with that session's permissions.

AI features use your installed agent CLI and its account. Context passed to those features is processed by the selected provider. Topic proposals include workspace metadata and bounded session excerpts; Control uses session information to resolve the targets you request.

Pod runs as an Orca trusted worker with your operating-system access. Embedded Claude and Codex expose only Pod's decision-queue and exact-session tools. Review the [security model and data flows](SECURITY.md) before enabling AI coordination.

## Development

```sh
npm ci --ignore-scripts
npm run types
npm run typecheck
npm run test:security
npm run test:ui
npm run build:check
orca plugin test . --json
orca plugin validate . --json
```

Type generation requires Orca. Full plugin tests use the Orca CLI test runner. CI runs the worker security tests, fictional DOM flow tests, and browser/worker builds without an Orca installation. DOM flow tests execute the bundled panel in a Node DOM model; they do not open a browser, capture a screen, or establish visual layout quality. Test transports never send to a live agent.

Public screenshots are generated with `tools/public-screenshots.sh` in the development repository. The capture uses fictional fixtures and does not query live workspaces. Review the images before publishing; the publisher checks their recorded hashes.
