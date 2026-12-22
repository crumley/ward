// The session-host seam (intent/02-subsystems/01-session-multiplexer.md;
// design/0031-detached-session-hosting/, ADR 0006): what a DETACHED host does
// for Ward, stated in host terms and never in any one tool's. A host keeps a
// run alive in a GROUP (one per floor), behind a WINDOW tagged at creation
// with the session it holds; Ward finds that window again by its tags, and
// closes it. The foreground baseline is not a host — it is the run in the
// caller's own terminal, and needs none of this.
//
// What stays OUTSIDE this interface is everything that reads a record:
// which floor a session belongs on, whether a found window
// is the record's own (src/agent/host.ts). A host is handed a floor number and
// a list of tags, and never learns why — so a second host (a terminal app
// that hosts sessions itself) is one more implementation of this interface
// beside src/host/tmux.ts, selected by `agent.host`, and the Ward side does
// not change.
//
// The seam has two tiers (design/0118-rex-host-first-slice/). Every host is a
// {@link PlacementHost}: it can say whether it is usable, place a run, find it
// again, close it, and — where it keeps one — read the run's own report of its
// state. A {@link SessionHost} is a placement host that can ALSO do everything
// tmux does for Ward: rename and order windows, give a human a view to join,
// type into a run, keep a window for a relaunch, and report what doctor needs.
// A host that lacks those is a PlacementHost only, so the type system refuses
// every call it cannot answer; the Ward side asks `fullHost` before it uses
// one, and says plainly what the host cannot do rather than calling a stub.
import type { ExitQuestion, InputLine } from '../harness/adapter.ts';
import { hostedKindSchema, type RexBinding } from '../store/types.ts';
import type { FloorColor } from '../theme/palette.ts';

/**
 * Every host Ward can place a run in, each named on the launch events of the
 * runs it holds (`HostedKind`; Rex since format level 10,
 * design/0124-rex-host-in-the-record/).
 */
export const HOST_KINDS = hostedKindSchema.options;
export type HostKind = (typeof HOST_KINDS)[number];

/**
 * The hosts that answer the full seam ({@link SessionHost}) in this build:
 * tmux alone. Rex is a placement host (design/0118-rex-host-first-slice/), so
 * the whole-workspace passes, which need the full host, name one of these.
 */
export const FULL_HOST_KINDS = ['tmux'] as const satisfies readonly HostKind[];
export type FullHostKind = (typeof FULL_HOST_KINDS)[number];

/** The stamps that identify a floor's group: whose workspace, which floor. */
export interface GroupStamp {
  /** The workspace's immutable id (design/0054-workspace-id/) — never its path or name. */
  readonly workspace: string;
  readonly floor: number;
}

/** The tags a window carries from its creation — the binding, never its name. */
export interface WindowTags {
  /** The Ward session id the window holds. */
  readonly session: string;
  /** The generation: the `at` of the launch event that created this window. */
  readonly epoch: string;
}

export interface PlaceRequest {
  readonly group: GroupStamp;
  /**
   * What the floor's group is called and titled
   * (design/0061-host-names-and-titles/) — used to name a group this
   * placement creates; never a lookup key.
   */
  readonly naming: GroupNaming;
  readonly tags: WindowTags;
  /** What the window is called — presentation only; nothing reads it back. */
  readonly label: string;
  /** Absolute directory the run stands in. */
  readonly cwd: string;
  /** Environment for THIS run only — never the group's, which later windows inherit. */
  readonly env: Readonly<Record<string, string>>;
  /** The whole command: program, then its arguments. */
  readonly command: readonly string[];
  /** The Ward version, stamped on a group this placement creates. */
  readonly version: string;
  /**
   * Stand the window FIRST in the group, before every window already there —
   * the floor's attending (design/0089-floor-attending/). Without it the window
   * goes after the group's last (design/0086-coordinator-stays-home/). Either
   * way the windows already standing keep their order.
   */
  readonly first?: boolean;
}

/**
 * What a human reads on a group: its name, and where a terminal looking at
 * it is said to stand. Presentation only — a group is found by its stamps.
 */
export interface GroupNaming {
  /** The name wanted; the host may adapt it to the characters it takes. */
  readonly name: string;
  /**
   * What a terminal's title says after the window's own name. The title
   * leads with the emoji of `identity`, when the group wears one
   * (design/0064-floor-identity-palette/).
   */
  readonly title: string;
  /**
   * What the group wears (design/0060-floor-identity/) — absent when the
   * floor's record carries no identity, and then the group is left as it looks.
   */
  readonly identity?: GroupIdentity;
}

/**
 * What a floor's group looks like (design/0060-floor-identity/): the floor's
 * recorded color and emoji, and the words that name it beside them. Stated in
 * the record's terms — a palette name, an emoji, a label — and never in any
 * one host's styling language: how a color becomes a status line is the
 * host's own business. Presentation only; nothing finds a group by it.
 */
export interface GroupIdentity {
  readonly color: FloorColor;
  readonly emoji: string;
  /** The floor in words, as a human reads it beside the emoji (`f7 ward-development`). */
  readonly label: string;
}

export interface Placement {
  /** The group the window was placed in, by the name a human attaches to. */
  readonly group: string;
  /** The window's host-assigned id. */
  readonly window: string;
  /** True when this placement created the group. */
  readonly createdGroup: boolean;
  /**
   * What the record must keep to find the run again, from a host whose
   * windows carry no tags (Rex, design/0124-rex-host-in-the-record/). The
   * launch event is completed with it in the same store write. Absent from a
   * host that tags its own windows.
   */
  readonly binding?: RexBinding;
}

/**
 * What the record says of a session's hosted launches, handed to a host whose
 * windows carry no tags of their own (design/0124-rex-host-in-the-record/): the
 * record is the tag. Each launch that names a binding, with its epoch, and the
 * group the record places the session on — this workspace and its placement
 * floor — which such a host reports as the group's stamp, since the record it
 * came from is this workspace's. A host that tags its windows ignores it.
 */
export interface RecordedRuns {
  readonly group: GroupStamp;
  /**
   * Every launch that kept a binding, oldest first. `adopted` marks a run the
   * host brought back after its own restart and Ward adopted
   * (design/0131-rex-host-restore-and-reboot/): it stands as a job of the
   * shell the host put in the block, not as the block's first process. When
   * several launches bind one block (an adoption binds the block its launch
   * did), the latest is the one that speaks for it.
   */
  readonly runs: readonly {
    readonly epoch: string;
    readonly binding: RexBinding;
    readonly adopted?: boolean;
  }[];
  /**
   * The harness's own id for the session's conversation (the record's handle
   * without its harness prefix), when the record has one: what a run the host
   * brought back after its own restart is recognized by, on its command line
   * (design/0125-rex-host-real-workspace/).
   */
  readonly conversation?: string;
}

/**
 * What a bound window holds after the host restarted under it
 * (design/0121-rex-host-replanned/, _Adoption_; read since
 * design/0125-rex-host-real-workspace/): `run`, the recorded conversation the
 * host started again by itself, which a verb acting on the session adopts;
 * `shell`, a login shell the host put where the run was, idle at its prompt,
 * which a verb acting on the session may close; `foreign`, anything else — a
 * shell someone is using, or another program — reported and never ended by
 * Ward (design/0131-rex-host-restore-and-reboot/).
 */
export type Restored = 'run' | 'shell' | 'foreign';

/**
 * What a host answers when asked to adopt the run it brought back
 * (design/0131-rex-host-restore-and-reboot/): the binding the record keeps
 * from now on — the same block, under the server's present life — or why the
 * block does not hold the session's conversation.
 */
export type AdoptResult =
  | { readonly outcome: 'adopt'; readonly binding: RexBinding }
  | { readonly outcome: 'refused'; readonly reason: string }
  | { readonly outcome: 'unknown'; readonly reason: string };

/** One window found carrying a session tag. */
export interface FoundWindow {
  readonly window: string;
  /**
   * Every group the window appears in — several only when something linked it
   * (an older Ward's floating coordinator, design/0086-coordinator-stays-home/).
   */
  readonly groups: readonly FoundGroup[];
  readonly tags: WindowTags;
  /**
   * Whether the session's own run has ended with its window kept to show how:
   * a host keeps the window of a run that FAILED — a non-zero exit, or a
   * signal — and closes the window of one that exited cleanly
   * (design/0070-clean-exit-closes-window/), so a clean exit is not found at
   * all.
   */
  readonly dead: boolean;
  readonly exitStatus?: number;
  readonly exitSignal?: string;
  /**
   * Present when the host restarted since the run was placed, saying what the
   * window holds now ({@link Restored}) — only from a host whose windows
   * outlive their programs across its own restart (Rex).
   */
  readonly restored?: Restored;
}

export interface FoundGroup {
  readonly name: string;
  /** The stamps the group carries — absent where it carries none (not Ward's). */
  readonly stamp?: GroupStamp;
  /**
   * Where the window stands in this group, left to right — its own per group,
   * since a linked window stands somewhere in each host that shows it. Absent
   * when the host did not say.
   */
  readonly index?: number;
}

/**
 * The answer to "where is this session's window": a list (possibly empty),
 * or that the host could not say. Could-not-determine is its own answer and
 * never reads as absence (design/0031-detached-session-hosting/, liveness).
 */
export type FindResult =
  | { readonly outcome: 'answered'; readonly windows: readonly FoundWindow[] }
  | { readonly outcome: 'unknown'; readonly reason: string };

export type CloseResult =
  | { readonly outcome: 'closed' }
  /** Already gone — idempotent, never an error. */
  | { readonly outcome: 'absent' }
  /** The window no longer carries the expected tag: left standing. */
  | { readonly outcome: 'refused'; readonly reason: string }
  | { readonly outcome: 'unknown'; readonly reason: string };

export type HostCheck =
  | {
      readonly usable: true;
      readonly version: string;
      /** Which program answered, where the host looks in more than one place. */
      readonly program?: string;
    }
  | {
      readonly usable: false;
      readonly reason: string;
      /**
       * The host could not be asked at all (its program was not found, or did
       * not answer), so whether a run of it still stands is unknown — unlike a
       * host with no server, which holds nothing.
       */
      readonly runsUnknown?: true;
    };

/**
 * How a human joins a session through a view: `attach` takes part (input
 * goes to the run), `observe` watches (the host refuses its input, and its
 * terminal never resizes the run's window).
 */
export type ViewMode = 'attach' | 'observe';

export interface ViewRequest {
  /** The group the window stands in — what an attach view is grouped with. */
  readonly group: string;
  readonly window: string;
  readonly mode: ViewMode;
  /** The workspace id the view is stamped with, so doctor can attribute a leftover one. */
  readonly workspace: string;
  /** What a terminal looking through the view is titled with, after the window's name. */
  readonly title: string;
  /** The identity of the floor the view looks at, which the view wears too. */
  readonly identity?: GroupIdentity;
}

/**
 * Names to bring up to date on what the host already holds
 * (design/0061-host-names-and-titles/): each group by the name it wears now,
 * each window by its host-assigned id. Nothing is created, moved, or ended.
 * A window whose run is still going is also brought to the host's current
 * rule for what its window does when the run ends
 * (design/0070-clean-exit-closes-window/).
 */
export interface RenameRequest {
  readonly groups: readonly {
    readonly name: string;
    readonly naming: GroupNaming;
    /**
     * The views standing over this group (design/0063-views-follow-their-host/),
     * each by the name it wears now: renamed after the group, titled as it is,
     * and dressed as it is — with whoever is looking through one left looking.
     */
    readonly views?: readonly StandingView[];
  }[];
  readonly windows: readonly {
    readonly window: string;
    readonly label: string;
    /**
     * Whether the window's run is still going. Only a running window's exit
     * rule is brought up to date: an ended one was kept by the rule it ended
     * under, and is left exactly as it stands.
     */
    readonly running: boolean;
  }[];
}

/** A view that already stands: the name it wears, and how its client joined. */
export interface StandingView {
  readonly name: string;
  readonly mode: ViewMode;
}

export interface Renamed {
  /** The groups whose name changed: what each was called, and is called now. */
  readonly groups: readonly { readonly from: string; readonly to: string }[];
  /** The views whose name changed, the same way. */
  readonly views: readonly { readonly from: string; readonly to: string }[];
  /** What could not be renamed, and why — reported, never a reason to stop. */
  readonly failed: readonly string[];
  /**
   * The groups dressed in their identity (design/0060-floor-identity/): each by
   * the name it wears now, with the views of it that were dressed beside it.
   */
  readonly themed: readonly { readonly group: string; readonly views: readonly string[] }[];
}

/**
 * What giving a group another floor number came to
 * (design/0081-floor-renumber/): the stamp now says the floor's new number, or
 * why it does not.
 */
export type RestampResult =
  | { readonly outcome: 'restamped' }
  | { readonly outcome: 'failed'; readonly reason: string };

/** A per-client view: a host-side object that exists while one client looks through it. */
export interface View {
  readonly name: string;
  readonly mode: ViewMode;
}

/** One group, as an inventory sees it. */
export interface InventoryGroup {
  readonly name: string;
  /** The floor stamps — absent on a group that is not a floor host (a view, a human's own). */
  readonly stamp?: GroupStamp;
  /** The workspace a VIEW was made for — present exactly on views. */
  readonly viewOf?: string;
  /**
   * The group an ATTACH view looks at, by the name it wears now — what the
   * host itself says the view shares windows with, never read from a name.
   * Absent on an observe view, which holds one window and shares no group.
   */
  readonly viewHost?: string;
  /** How many clients are looking at it right now. */
  readonly clients: number;
  /** How many windows it shows, Ward's or not (a human's own shell counts). */
  readonly windows: number;
  /**
   * The window standing first in it, Ward's or not — what a human reads as
   * window 1 whatever the host numbers it (design/0089-floor-attending/).
   * Absent when the host did not say.
   */
  readonly first?: string;
  readonly created: number;
  /** The Ward version that created a floor host. */
  readonly version?: string;
}

/** One tagged window, as an inventory sees it: every group it appears in. */
export interface InventoryWindow {
  readonly window: string;
  readonly tags: WindowTags;
  /** The names of every group showing the window, views included. */
  readonly groups: readonly string[];
  readonly dead: boolean;
  readonly exitStatus?: number;
  readonly exitSignal?: string;
}

/**
 * Everything the host holds that hygiene needs to read, in one answer — or
 * that it could not say. Could-not-determine is never an empty inventory.
 */
export type Inventory =
  | {
      readonly outcome: 'answered';
      readonly groups: readonly InventoryGroup[];
      readonly windows: readonly InventoryWindow[];
    }
  | { readonly outcome: 'unknown'; readonly reason: string };

/** The variable names every new window inherits from the host itself. */
export type InheritedEnv =
  | { readonly outcome: 'answered'; readonly names: readonly string[] }
  | { readonly outcome: 'unknown'; readonly reason: string };

/**
 * One line to type into a session's run and submit
 * (design/0067-floor-dispatch/).
 */
export interface TypeRequest {
  readonly window: string;
  /** The session the window must still be tagged with, as `close` requires. */
  readonly session: string;
  /** One line of printable ASCII — a host refuses anything else. */
  readonly text: string;
  /**
   * Reads the run's screen: what its input line holds and the rows that
   * reading rests on, or null when the screen shows none. Handed in by the
   * Ward side, which knows which harness the run is; the host knows only that
   * it must see the line it typed, alone, before it submits it — and that
   * those rows must still read the same as the submitting key goes.
   */
  readonly inputLine: (screen: string) => InputLine | null;
  /**
   * What the record binds, for a host whose windows carry no tags (Rex,
   * design/0128-rex-host-restart/): the line goes only into a block the record
   * binds to `session`, under the server instance that placed it. A host that
   * tags its windows ignores it.
   */
  readonly recorded?: RecordedRuns;
  /**
   * Whether the run is ready to be typed to at all, judged on the first
   * screen read (design/0091-session-restart/): false withholds the line,
   * untyped, as `busy`. Absent means any screen showing an input line will do.
   */
  readonly ready?: (screen: string) => boolean;
}

/**
 * Why a line was withheld, where the caller acts on the reason: the screen
 * shows no input line (`no-prompt`), the `ready` check said the run is busy
 * (`busy`), or the line already held someone's words and was put back
 * (`draft`). Absent for every other reason — a line typed and taken back
 * because it did not read back as one to submit says so in its reason.
 */
export type WithheldWhy = 'no-prompt' | 'busy' | 'draft';

export type TypeResult =
  /** Typed, seen alone on the input line, and submitted. */
  | { readonly outcome: 'typed' }
  /**
   * Not typed, or typed and taken back — erased, and the line seen as it was
   * (design/0102-restart-at-real-prompts/): the run is as it was.
   */
  | { readonly outcome: 'withheld'; readonly reason: string; readonly why?: WithheldWhy }
  /** No such window, or no server: nothing to type into. */
  | { readonly outcome: 'absent' }
  /**
   * The host could not say what happened, or typed and could not take it back;
   * `reason` says what may be left behind.
   */
  | { readonly outcome: 'unknown'; readonly reason: string };

/**
 * A question on a session's run screen to dismiss with one key
 * (design/0102-restart-at-real-prompts/): the key goes only while the rows the
 * question stands on read as they did when it was recognized.
 */
export interface DismissRequest {
  readonly window: string;
  /** The session the window must still be tagged with. */
  readonly session: string;
  /** The key that dismisses the question — the harness's cancel key, never Enter. */
  readonly key: 'Escape';
  /** Recognizes the question on a screenful: the rows it stands on, or null. */
  readonly question: (screen: string) => ExitQuestion | null;
  /** What the record binds, as {@link TypeRequest.recorded}. */
  readonly recorded?: RecordedRuns;
}

export type DismissResult =
  /** The key went while the question stood, and the question is gone. */
  | { readonly outcome: 'dismissed' }
  /** No such question on the screen: no key was sent. */
  | { readonly outcome: 'none' }
  /** The window or its run is gone. */
  | { readonly outcome: 'absent' }
  /** The key was held back, or went and the question stayed: `reason` says which. */
  | { readonly outcome: 'unknown'; readonly reason: string };

/** One read of a session's run screen: what it shows, or why there is none. */
export type ScreenResult =
  | { readonly outcome: 'read'; readonly screen: string }
  /** No such window, no server, or the window is no longer this session's live run. */
  | { readonly outcome: 'absent'; readonly reason: string }
  | { readonly outcome: 'unknown'; readonly reason: string };

/**
 * What a run says of itself through the host, where the host keeps a run's
 * own report (design/0091-session-restart/: the Program Status Protocol,
 * OSC 7501, as a host exposes it): `unreported` when the host keeps none or
 * the run sent none. Rex keeps it (design/0118-rex-host-first-slice/); tmux
 * does not.
 */
export type ProgramState =
  | {
      readonly outcome: 'reported';
      readonly state: 'idle' | 'working' | 'done' | 'blocked' | 'error';
      /** What a `blocked` run waits for, as it said: permission, question, auth. */
      readonly blockedOn?: string;
      /** When the host received the report. */
      readonly at?: string;
    }
  /**
   * No report to believe: the host keeps none, the run sent none, or the one
   * kept belongs to a process that is no longer the run (`reason` says which).
   */
  | { readonly outcome: 'unreported'; readonly reason?: string };

/** A new run to start in a window whose last run has ended and was kept (see `hold`). */
export interface RelaunchRequest {
  /** The window, by its host-assigned id. */
  readonly window: string;
  /** The session the window must still be tagged with. */
  readonly session: string;
  /** The new tags: the session, and the epoch of the launch about to run. */
  readonly tags: WindowTags;
  readonly label: string;
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly command: readonly string[];
  /** What the record binds, as {@link TypeRequest.recorded}. */
  readonly recorded?: RecordedRuns;
}

/**
 * What a relaunch hands back from a host whose windows carry no tags
 * (design/0128-rex-host-restart/): the new run stands in a new block of the
 * same window, and the record must keep its binding to find it again. A host
 * that starts the run in the same pane hands back nothing.
 */
export interface Relaunched {
  /** The new run's id in the host — the block, on Rex. */
  readonly window: string;
  readonly binding: RexBinding;
}

export type LeadResult =
  | { readonly outcome: 'moved' }
  /** No such window or group: nothing to move. */
  | { readonly outcome: 'absent' }
  | { readonly outcome: 'unknown'; readonly reason: string };

/**
 * What every detached host does for Ward: be checked and made ready, place a
 * run in its floor's group, find that run again by the session's tags, and
 * close it. The read of a run's own report is here too, optional, because it
 * is the reason a second host exists (design/0117-hosts-beside-tmux/).
 */
export interface PlacementHost {
  readonly kind: HostKind;
  /** Whether this host can be used here at all, and its version. */
  check(): HostCheck;
  /**
   * Make the host ready to place into — run BEFORE the store lock is taken, so
   * the critical section spends only the placement itself.
   */
  prepare(): void;
  /**
   * Find or create the floor's group, then create the tagged window in it.
   * Throws on failure.
   */
  place(request: PlaceRequest): Placement;
  /**
   * Every window carrying this session's tag, in any group — or, on a host
   * whose windows carry none, every window `recorded` binds.
   */
  find(session: string, recorded?: RecordedRuns): FindResult;
  /**
   * End one window — only if it still carries `session`'s tag (or `recorded`
   * still binds it to the run Ward placed). Never ends a group: a group lives
   * exactly as long as the host's own rule keeps it.
   */
  close(window: string, session: string, recorded?: RecordedRuns): CloseResult;
  /**
   * What the run reports of itself, where the host keeps such a report
   * (design/0091-session-restart/). Optional: a host that keeps none leaves
   * it out, and Ward reads the screen instead.
   */
  programState?(window: string, session: string, recorded?: RecordedRuns): ProgramState;
  /**
   * The command a human runs to join a group, as one shell-ready line —
   * absent on a host a terminal cannot join (design/0118-rex-host-first-slice/).
   */
  joinCommand?(group: string): string;
  /**
   * Where a human finds a group when there is no command to join it: one
   * sentence (design/0118-rex-host-first-slice/). Absent where `joinCommand` says it.
   */
  whereToWatch?(group: string): string;
  /**
   * Read the visible screen of a session's run, as {@link SessionHost.screen}
   * does; on a host whose windows carry no tags, only a window `recorded`
   * binds (design/0125-rex-host-real-workspace/).
   */
  screen?(window: string, session: string, recorded?: RecordedRuns): ScreenResult;
  /**
   * What a host whose windows carry no tags holds in this workspace's groups,
   * for doctor (design/0125-rex-host-real-workspace/): every window of every
   * group it knows to be the workspace's, each with the blocks it holds and
   * the command that would end it. The record's bindings say which are runs;
   * a host that tags its windows answers `inventory` instead.
   */
  survey?(request: SurveyRequest): Survey;
  /**
   * Bring the names of what a host whose windows carry no tags holds for this
   * workspace up to what the records say now (design/0137-rex-floor-identity/),
   * in place: each floor's group by the floor it holds, each window by the
   * run `request` binds in it, and a group still kept under a floor number
   * since retired moved to the number its floor holds now. Nothing is created,
   * moved or ended, and a window no record binds keeps the name it has. A
   * host that tags its windows answers `rename` instead.
   */
  relabel?(request: RelabelRequest): Relabelled;
  /**
   * The run a host whose windows outlive its own restart brought back in a
   * block `recorded` binds, read again now and confirmed as the session's
   * conversation, with the binding that adopts it
   * (design/0131-rex-host-restore-and-reboot/). Absent on a host that never
   * brings a run back.
   */
  adopt?(window: string, session: string, recorded: RecordedRuns): AdoptResult;
  /**
   * Close a block `recorded` binds only while it holds the host's own idle
   * placeholder — a shell the host put where the run was, with no job of its
   * own — read again now (design/0131-rex-host-restore-and-reboot/). Anything
   * else in it is refused, never ended. A verb about to place the session
   * again calls it; hygiene never does.
   */
  clearRestored?(window: string, session: string, recorded: RecordedRuns): CloseResult;
  /**
   * Where a run stands, for a human who joins it only through a client
   * elsewhere (design/0132-rex-host-attach-and-observe/): the server, the
   * group and the tab, read now, for a block `recorded` binds. Absent on a
   * host a terminal joins, whose join command says it.
   */
  whereIs?(window: string, session: string, recorded: RecordedRuns): WhereResult;
  /**
   * Bring a run's tab to the front where a human is looking: make it the
   * group's current tab, then ask the one connected client that can show it
   * to show it (design/0132-rex-host-attach-and-observe/). Never pretends: a
   * client that was not asked, or refused, is said so with why, and where
   * the run is. Absent on a host a terminal joins.
   */
  show?(request: ShowRequest): ShowResult;
}

/**
 * Where a run stands on a host joined only through a client elsewhere
 * (design/0132-rex-host-attach-and-observe/), in the words a human finds it
 * by and the ids a command takes.
 */
export interface Whereabouts {
  /** The server's address, when Ward was pointed at one; absent for the host's default server. */
  readonly server?: string;
  /** The group (a floor's host), by its label, and by id. */
  readonly group: string;
  readonly groupId: string;
  /** The tab holding the run, by its label, and by id. */
  readonly tab: string;
  readonly tabId: string;
  /** The run's own id in the host — the block the record binds. */
  readonly window: string;
}

export type WhereResult =
  | { readonly outcome: 'read'; readonly where: Whereabouts }
  | { readonly outcome: 'absent'; readonly reason: string }
  | { readonly outcome: 'unknown'; readonly reason: string };

/** What {@link PlacementHost.show} is asked. */
export interface ShowRequest {
  readonly window: string;
  readonly session: string;
  readonly recorded: RecordedRuns;
  /**
   * The caller's own terminal in the host, when it runs in one: the client
   * showing that terminal is the one asked first, so a human moves from where
   * they are to the run they asked for.
   */
  readonly from?: string;
}

/**
 * Why a host showed nothing: no client is connected to it, several are and
 * none is the caller's, or the one asked refused (its own words in `reason`).
 */
export type NotShown = 'no-app' | 'several-apps' | 'refused';

export type ShowResult =
  | { readonly outcome: 'shown'; readonly where: Whereabouts; readonly client: string }
  | {
      readonly outcome: 'not-shown';
      readonly where: Whereabouts;
      readonly why: NotShown;
      readonly reason: string;
    }
  | { readonly outcome: 'absent'; readonly reason: string }
  | { readonly outcome: 'unknown'; readonly reason: string };

/** What a survey is asked about: one workspace, and the blocks its records bind. */
export interface SurveyRequest {
  readonly workspace: string;
  /**
   * The blocks the open sessions' latest launches bind: the group holding each
   * is surveyed, wherever it stands.
   */
  readonly blocks: readonly RexBinding[];
  /**
   * The names the workspace gives its floors' groups: a group wearing one is
   * surveyed too, so one this machine's state has forgotten is still seen —
   * worn plain, as an older Ward named it, or after an emoji
   * (design/0137-rex-floor-identity/).
   */
  readonly names: readonly string[];
}

/**
 * What a relabel is asked to bring up to date (design/0137-rex-floor-identity/):
 * one workspace's floors and the runs its open records bind on this host.
 */
export interface RelabelRequest {
  readonly workspace: string;
  /** What each floor's group is called now, for every floor the record names. */
  readonly groups: readonly { readonly floor: number; readonly naming: GroupNaming }[];
  /** Each retired floor number, to the number its floor holds now (design/0081-floor-renumber/). */
  readonly retired: ReadonlyMap<number, number>;
  /**
   * The run each open hosted session's latest launch binds: its binding, the
   * floor whose group it was placed in, and what its window is called now.
   */
  readonly windows: readonly {
    readonly binding: RexBinding;
    readonly floor: number;
    readonly label: string;
  }[];
}

/** What a relabel changed, in words, what it could not, and the groups it holds. */
export interface Relabelled {
  /** "main-f7-ward-development is now 🏥 main-f7-ward-development" — each group renamed. */
  readonly renamed: readonly string[];
  readonly failed: readonly string[];
  /** "🏥 main-f7-alpha restamped floor 7 → 22" — each group moved to its floor's new number. */
  readonly restamped: readonly string[];
  /** Every group of the workspace the host holds, by floor, by the name it wears now. */
  readonly groups: readonly { readonly floor: number; readonly name: string }[];
}

/** One window of a workspace's group, as a survey sees it. */
export interface SurveyedWindow {
  /** The group it stands in, by the name a human finds it under. */
  readonly group: string;
  /** The host's own id for the window. */
  readonly window: string;
  /** What the window is labelled — presentation only. */
  readonly label: string;
  /** The blocks (terminals) it holds: what a record's binding names. */
  readonly blocks: readonly string[];
  /** The command a human runs to end the window — for a finding's remedy. */
  readonly closeCommand: string;
}

export type Survey =
  | {
      readonly outcome: 'answered';
      /** The groups surveyed, by name. */
      readonly groups: readonly string[];
      readonly windows: readonly SurveyedWindow[];
    }
  | { readonly outcome: 'unknown'; readonly reason: string };

/**
 * A host that can do what Ward asks of a full host: the placement core, and
 * every capability below. Grouped by what asks for them, so a later host can
 * take them on a group at a time (design/0118-rex-host-first-slice/):
 *
 * - joining — `view`, `enter` ({@link Joining}, optional), `joinCommand` (attach, observe);
 * - arranging — `rename`, `restamp`, `lead` (names, renumber, attending order);
 * - typing — `typeLine`, `dismiss`, `screen` (hand-off lines, restart);
 * - relaunching — `hold`, `release`, `relaunch` ({@link Relaunching}, optional),
 *   `runDetached`, `callerWindow` (restart);
 * - hygiene — `inventory`, `inheritedEnv`, `closeCommand`, `moveCommand`, and the
 *   optional remedy commands `endGroupCommand`, `unlinkCommand`, `forgetEnvCommand` (doctor).
 *
 * The optional members are the tmux-shaped ones another host may never honour
 * (design/0122-rex-host-seam-narrowed/): a run kept in its window to be started
 * again, a per-client view joined from a terminal, a group ended whole, a window
 * linked into a second group, a host-wide environment. A host that cannot do one
 * leaves it out — no stub — and the caller that needs it asks
 * {@link relaunching}, {@link joining} or {@link remedy} and says, by name, what
 * the host cannot do.
 */
export interface SessionHost extends PlacementHost, Partial<Relaunching>, Partial<Joining> {
  readonly kind: FullHostKind;
  /**
   * As {@link PlacementHost.place}, under the exit rule a full host keeps
   * (design/0070-clean-exit-closes-window/): the window closes by itself when
   * its run exits cleanly, and is kept — ended, with how — when the run fails
   * or is killed.
   */
  place(request: PlaceRequest): Placement;
  /**
   * Type one line into a session's run and submit it — only into a window
   * still tagged with `session`, whose run is alive, that nobody is scrolling,
   * and whose screen shows an input line. The line is typed, READ BACK, and
   * submitted only when the input line holds exactly it: a line that already
   * held someone's words is put back as it was, and a screen that stopped
   * showing an input line is never sent the submitting key. Never throws.
   */
  typeLine(request: TypeRequest): TypeResult;
  /**
   * Dismiss the question a session's run shows with its cancel key
   * (design/0102-restart-at-real-prompts/) — only in a window still tagged with
   * `session`, whose run is alive, and only while the question's rows still
   * read as recognized; then see the question gone. Never sends Enter. Never
   * throws.
   */
  dismiss(request: DismissRequest): DismissResult;
  /**
   * Bring names and titles up to date in place: rename each group to the name
   * wanted (left as it is when another group already wears that name), title
   * it, dress it in the identity given, bring each view named with it after
   * it — renamed, titled, dressed — relabel each window, and bring each
   * running window to the current exit rule. Touches those groups, views, and
   * windows only, never the host's own defaults, and moves no client. Never
   * throws: what it could not do is in the answer.
   */
  rename(request: RenameRequest): Renamed;
  /**
   * Stamp a standing group with another floor number, in place — its windows,
   * clients and name stay (the next `rename` names it for its floor). For a
   * floor that was renumbered (design/0081-floor-renumber/): a group is found
   * by its stamp, so one still stamped with the old number would be found by
   * nothing. Never throws.
   */
  restamp(group: string, floor: number): RestampResult;
  /**
   * Move one window to the front of one group it stands in, by its id, the
   * other windows left in their order (design/0089-floor-attending/). The
   * window is moved, never re-created: its run goes on, and whoever is looking
   * at it keeps looking. Asked only of a window that is not already first.
   * Never throws.
   */
  lead(window: string, group: string): LeadResult;
  /**
   * Read the visible screen of a session's run — only of a window still
   * tagged with `session` whose run is alive. Never throws.
   */
  screen(window: string, session: string): ScreenResult;
  /**
   * Run one command in the background, owned by the host rather than by the
   * caller, so it outlives the caller and the window the caller stands in.
   * The command is run silently: its output goes nowhere. Throws when the
   * host would not take it.
   */
  runDetached(command: readonly string[], cwd: string, env: Readonly<Record<string, string>>): void;
  /**
   * The window the CALLING process stands in, when it stands in a window of
   * this host at all — read from the caller's environment, by the variables
   * {@link callerVariables} names — else undefined. Never throws.
   */
  callerWindow(caller: Readonly<Record<string, string | undefined>>): string | undefined;
  /**
   * The variables by which this host says where a caller stands
   * ({@link callerWindow}). A process the host runs on Ward's behalf
   * (`runDetached`) is handed none of them, so it never reads as standing in
   * the window of whoever asked for it.
   */
  readonly callerVariables: readonly string[];
  /** Every group and every tagged window, for hygiene's whole-record join. */
  inventory(): Inventory;
  /** What every new window inherits from the host — read, never changed. */
  inheritedEnv(): InheritedEnv;
  /** The command a human runs to join a group, as one shell-ready line. */
  joinCommand(group: string): string;
  /** The command that ends one window, for a finding's remedy. */
  closeCommand(window: string): string;
  /**
   * The command that ends one group (only unlinking what other groups also
   * show). Absent on a host with no such command.
   */
  endGroupCommand?(group: string): string;
  /**
   * The command that takes one window out of one group it is linked into,
   * leaving it standing in the others — for a finding's remedy. Absent on a
   * host whose windows stand in one group only.
   */
  unlinkCommand?(window: string, group: string): string;
  /**
   * The command that moves one window, by its id, out of the group it stands
   * in and to the end of another, its run going on — for a finding's remedy
   * (design/0090-floor-sessions-stay-home/).
   */
  moveCommand(window: string, from: string, to: string): string;
  /**
   * The command that stops new windows inheriting one variable from the
   * host. Absent on a host whose inherited environment cannot be changed.
   */
  forgetEnvCommand?(name: string): string;
}

/**
 * Keeping a window for a new run in it (design/0091-session-restart/): what
 * restart asks to start a run again in place. Optional on a {@link SessionHost}
 * (ask {@link relaunching}).
 */
export interface Relaunching {
  /**
   * Keep the window and its ended pane whatever way the coming exit goes —
   * a clean exit included — so a new run can be started in it (`relaunch`).
   * Undone by `release`. True when the host took it. Never throws.
   */
  hold(window: string): boolean;
  /** Put a window back to the host's exit rule (design/0070-clean-exit-closes-window/). */
  release(window: string): boolean;
  /**
   * Start a new run in a held window whose last run has ended: same window,
   * same pane, same place in its group, new tags, and the exit rule back.
   * Throws on failure.
   */
  relaunch(request: RelaunchRequest): void;
}

/**
 * Joining a caller's terminal to a run through a per-client view
 * (design/0031-detached-session-hosting/, attach and observe). Optional on a
 * {@link SessionHost} (ask {@link joining}).
 */
export interface Joining {
  /**
   * Make a view for one client: for `attach`, a view of the whole group with
   * `window` current in it, so attaching never moves another client's current
   * window; for `observe`, a view holding that one window alone. The view
   * ends by itself when its client leaves. When what a view shows goes
   * instead, a participant is moved to a group still standing, and an
   * observer's terminal is handed back (`enter` returns). Throws on failure.
   */
  view(request: ViewRequest): View;
  /**
   * Join the caller's terminal to a view, and return when the client leaves
   * (or at once, when the caller is already a client of this host and is
   * switched to the view). The exit code of the client.
   */
  enter(view: View): Promise<number>;
}

/**
 * The members every {@link SessionHost} has — what {@link fullHost} asks for.
 * The optional ones are asked for by their own accessors.
 */
const SESSION_HOST_MEMBERS = [
  'typeLine',
  'dismiss',
  'rename',
  'restamp',
  'lead',
  'screen',
  'runDetached',
  'callerWindow',
  'inventory',
  'inheritedEnv',
  'joinCommand',
  'closeCommand',
  'moveCommand',
] as const satisfies readonly (keyof SessionHost)[];

/**
 * The full host behind a placement host, or undefined when the host offers
 * only placement — what a caller that needs more than placement asks first,
 * so it can say what the host cannot do instead of calling something absent.
 */
export function fullHost(host: PlacementHost): SessionHost | undefined {
  const members = host as Partial<Record<(typeof SESSION_HOST_MEMBERS)[number], unknown>>;
  return SESSION_HOST_MEMBERS.every((name) => typeof members[name] === 'function')
    ? (host as SessionHost)
    : undefined;
}

/** The host with its relaunching capability, or undefined when it has none. */
export function relaunching(host: PlacementHost): (SessionHost & Relaunching) | undefined {
  const full = fullHost(host);
  return full !== undefined &&
    typeof full.hold === 'function' &&
    typeof full.release === 'function' &&
    typeof full.relaunch === 'function'
    ? (full as SessionHost & Relaunching)
    : undefined;
}

/**
 * What `ward session restart` asks of a host (design/0091-session-restart/,
 * widened beyond the full host by design/0128-rex-host-restart/): read the
 * run's screen, type its exit line and read it back, dismiss the question an
 * exit raises, keep its window through the exit, start the run again there,
 * and say whether the caller stands in it. tmux answers it as a full host
 * with {@link Relaunching}; Rex answers it as a placement host, relaunching
 * in a new block of the same window and handing back that block's binding.
 * Starting a helper the host owns (`runDetached`, for a restart from inside)
 * is asked for apart: a host without it refuses that case by name.
 */
export interface Restarting {
  screen(window: string, session: string, recorded?: RecordedRuns): ScreenResult;
  typeLine(request: TypeRequest): TypeResult;
  dismiss(request: DismissRequest): DismissResult;
  hold(window: string): boolean;
  release(window: string): boolean;
  /**
   * As {@link Relaunching.relaunch}; a host whose windows carry no tags hands
   * back where the new run stands, for the record.
   */
  // biome-ignore lint/suspicious/noConfusingVoidType: tmux's relaunch returns nothing, Rex's a binding.
  relaunch(request: RelaunchRequest): Relaunched | void;
  callerWindow(caller: Readonly<Record<string, string | undefined>>): string | undefined;
  /** A helper the host owns, for a restart from inside — absent where the host has none. */
  runDetached?(
    command: readonly string[],
    cwd: string,
    env: Readonly<Record<string, string>>,
  ): void;
  readonly callerVariables?: readonly string[];
}

const RESTARTING_MEMBERS = [
  'screen',
  'typeLine',
  'dismiss',
  'hold',
  'release',
  'relaunch',
  'callerWindow',
] as const satisfies readonly (keyof Restarting)[];

/**
 * The host with what a restart needs, or undefined when it lacks any of it —
 * asked of the host the record names, full or placement alike.
 */
export function restarting(host: PlacementHost): (PlacementHost & Restarting) | undefined {
  const members = host as Partial<Record<(typeof RESTARTING_MEMBERS)[number], unknown>>;
  return RESTARTING_MEMBERS.every((name) => typeof members[name] === 'function')
    ? (host as PlacementHost & Restarting)
    : undefined;
}

/** The host with its joining capability, or undefined when it has none. */
export function joining(host: PlacementHost): (SessionHost & Joining) | undefined {
  const full = fullHost(host);
  return full !== undefined && typeof full.view === 'function' && typeof full.enter === 'function'
    ? (full as SessionHost & Joining)
    : undefined;
}

/** The optional remedy commands a finding may quote. */
export type RemedyCommand = 'endGroupCommand' | 'unlinkCommand' | 'forgetEnvCommand';

/**
 * A host with every capability, optional ones included — what tmux is, and
 * what its own suites and the tests' stand-in for it are typed as.
 */
export type CompleteHost = SessionHost &
  Relaunching &
  Joining &
  Required<Pick<SessionHost, RemedyCommand>>;

/**
 * A remedy command for a finding, or — on a host that has no such command —
 * a clause saying so by name, so the finding is still reported and never
 * quotes a command the host does not have.
 */
export function remedy(host: SessionHost, command: RemedyCommand, ...args: string[]): string {
  const make = host[command] as ((...words: string[]) => string) | undefined;
  return make === undefined
    ? `(${host.kind} has no ${REMEDY_WORDS[command]} command: do it in ${host.kind} itself)`
    : make.apply(host, args);
}

const REMEDY_WORDS: Record<RemedyCommand, string> = {
  endGroupCommand: 'end-group',
  unlinkCommand: 'unlink',
  forgetEnvCommand: 'forget-variable',
};

/**
 * Why a host cannot do what a verb asks, in one clause naming the host and
 * the capability (`rex cannot hold and relaunch a window`) — for a refusal.
 */
export function lacks(host: PlacementHost, capability: 'relaunching' | 'joining'): string {
  const what = {
    relaunching: 'hold and relaunch a window',
    joining: 'join a terminal to a window',
  }[capability];
  return `${host.kind} cannot ${what}`;
}
