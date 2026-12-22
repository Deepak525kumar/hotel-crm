import { z } from 'zod';
import type { ReplyLanguage } from '../i18n/reply-language.js';
import type { ActorContext } from './actor.js';
import { isRoomBoardEnabled } from '../../../config/feature-flags.js';

/**
 * Tool registry (ADR-053 items 2, 4, 5, 6).
 *
 * Adding a capability is authoring a registration — never editing
 * orchestration code. Each registration names the module interface it wraps,
 * the governance decision that approved it, its risk tier, and its
 * confirmation requirement.
 */

export type RiskTier = 'READ_ONLY' | 'LOW_RISK_WRITE' | 'HIGH_RISK_WRITE';

export type ScopeCheck = 'none' | 'self' | 'hotel' | 'worker';

/**
 * Argument names a tool schema may NEVER declare.
 *
 * Every one of these is an authorization input. They are re-derived
 * server-side from `req.auth` at execution time (see tools/actor.ts), so a
 * tool that accepted one as an argument would be accepting an
 * authorization decision from model output — which is the single failure
 * mode this whole design exists to prevent.
 *
 * `internalBypass` is included deliberately and is not hypothetical:
 * `assignments/service.ts` accepts `internalBypass = false` as its 6th
 * parameter and skips a worker-role authorization branch when true. Tools
 * call the 5-argument form only; the name is banned here so no future tool
 * can plumb it through.
 *
 * Enforced three ways: this type (compile time), `assertNoForbiddenArgs`
 * (registration time), and a static test over the whole registry (CI).
 */
export const FORBIDDEN_ARG_KEYS = [
  'userId',
  'user_id',
  'actorId',
  'actor_id',
  'role',
  'actorRole',
  'actor_role',
  'permissions',
  'scope',
  'actorScope',
  'actor_scope',
  'hotelId',
  'hotel_id',
  'workerId',
  'worker_id',
  'internalBypass',
  'internal_bypass',
] as const;

export type ForbiddenArgKey = (typeof FORBIDDEN_ARG_KEYS)[number];

/** A tool argument object that provably declares no authorization input. */
export type SafeArgs = Record<string, unknown> & {
  [K in ForbiddenArgKey]?: never;
};

/** What compress() is told about the turn. */
export interface CompressContext {
  lang: ReplyLanguage;
}

export interface CompactResult {
  /** Rendered deterministically by the caller — never by a model. */
  summary: string;
  data: unknown;
}

/** Roles as they appear on `req.auth.role` (lower case). */
export type ChatRole = 'worker' | 'checker' | 'manager' | 'regional_manager' | 'admin';

/** The staff roles that work shifts themselves. */
export const SHIFT_STAFF: ReadonlyArray<ChatRole> = ['worker', 'checker'];

/**
 * True when a tool has been retired by the room-board cutover (ROOM_BOARD_PLAN
 * step 6). Cutover is one switch, FEATURE_ROOM_BOARD: turning it on retires
 * the typed-room tools together with the apps' typed screens, so Orla never
 * offers two ways to do one thing; turning it off brings both back.
 */
export function isRetired(tool: { retiredByRoomBoard?: boolean; mergedInto?: string }): boolean {
  if (tool.mergedInto) return true;
  return tool.retiredByRoomBoard === true && isRoomBoardEnabled();
}

/** True when the tool is offered to this role (see `audience`), and not retired. */
export function offeredTo(
  tool: { audience?: ReadonlyArray<ChatRole>; retiredByRoomBoard?: boolean; mergedInto?: string },
  role: string
): boolean {
  if (isRetired(tool)) return false;
  return !tool.audience || tool.audience.includes(role.toLowerCase() as ChatRole);
}

export interface ToolRegistration<A extends SafeArgs = SafeArgs> {
  /** Namespaced, e.g. "assignments.list_mine". */
  name: string;
  description: string;
  tier: RiskTier;
  /** Forced true for HIGH_RISK_WRITE at registration (ADR-053 item 5). */
  confirm: boolean;

  /** ADR-053 item 2: the owning module's interface this wraps. */
  interfaceRef: string;
  /** The governance decision that approved THIS tool (ADR-053 item 4). */
  approvalRef: string;

  /**
   * Strict — no passthrough, so unexpected keys are rejected, not ignored.
   * Input is `unknown` (the third type parameter) because what arrives is
   * raw, untrusted model output; `A` is the parsed output the tool receives,
   * which differs whenever a field uses `.default()`.
   */
  args: z.ZodType<A, z.ZodTypeDef, unknown>;
  /**
   * Permission token(s) re-checked in-process before execution.
   *
   * `null` means the wrapped interface itself requires no permission token —
   * authentication plus the owning service's own role-scoping IS the control
   * (e.g. `GET /assignments` is `authMiddleware`-only, and the service
   * narrows `where.worker_id` for self-scoped roles). Modelling that as
   * `null` rather than inventing a token is deliberate: a token the route
   * does not actually check would either be a lie about the real gate, or —
   * worse — a token the intended caller does not hold, silently denying
   * every legitimate user. `assertValidRegistration` constrains `null` hard
   * (see below), so it cannot become a loophole.
   */
  /**
   * `'tok'`         — require it.
   * `['a','b']`     — require BOTH (an AND, matching requirePermission's array form).
   * `{ anyOf: [] }` — require AT LEAST ONE.
   * `null`          — the wrapped interface enforces no token at all.
   *
   * `anyOf` exists for routes whose gate is ROLE-CONDITIONAL, of which this
   * platform has several: `requireContractReadAccess()` demands
   * `hr:contract:read-own` of a worker or checker and `hr:read` of everyone
   * else. Neither the string nor the array form can express that -- the array
   * is an AND, so naming both tokens denies everyone, since no role holds
   * both. Before `anyOf`, such tools were modelled as `null` with a written
   * rationale, which under-declared them.
   *
   * NOTE THE ONE DIFFERENCE from a true role-conditional gate: `anyOf` admits
   * anyone holding EITHER token, where the route would demand the specific
   * one for their role. The sets coincide today (no worker holds `hr:read`),
   * and the executor is a precondition rather than the authorization -- the
   * owning service re-checks -- but a future role holding both tokens would
   * be admitted here and could still be refused downstream. That is the
   * correct direction to be wrong in, and it is written down rather than
   * discovered.
   */
  permission: string | string[] | { anyOf: string[] } | null;
  /** Why `permission` is null. Required when it is; ignored otherwise. */
  permissionRationale?: string;
  scopeCheck: ScopeCheck;

  /**
   * The roles this tool is OFFERED to, when narrower than its permission.
   * Visibility only: it removes the tool from the model's list and from
   * GET /chatbot/tools, and never grants anything -- permission is still the
   * gate, and the executor still checks it.
   *
   * Added 2026-12-09. Managers, regional managers and admins hold the tokens
   * behind a housekeeper's own-shift tools (`rooms:write`,
   * `assignments:status-write`, ...) because the app shares routes, so the
   * model saw "log a cleaned room" and "complete my shift" while helping an
   * admin plan a hotel -- and picked them. Omitted means every role that
   * holds the permission.
   */
  audience?: ReadonlyArray<ChatRole>;

  /**
   * Retired while FEATURE_ROOM_BOARD is on (step 6 cutover): hidden from every
   * manifest and refused by the executor, so an older app's chip cannot reach
   * it either. Only for the typed-room tools the board replaces.
   */
  retiredByRoomBoard?: true;

  /**
   * Merged into another tool (owner rule, 2026-12-14: one tool per action, so
   * the model never chooses between two that do the same thing). Hidden from
   * every manifest and refused by the executor, exactly like a retired tool;
   * the code stays registered so the change reverts by deleting this line.
   */
  mergedInto?: string;

  /**
   * Actor is injected by the executor from req.auth. Note there is no
   * `internalBypass` seam in this signature and no way to add one without
   * changing this type.
   */
  invoke: (args: A, actor: ActorContext) => Promise<unknown>;

  /**
   * Optional, and READ-ONLY by contract: may the call do anything at all?
   *
   * Runs after the arguments parse and their names resolve, and BEFORE a
   * confirmation is issued. Returns a refusal (built with `refuse()`) when the
   * call could only fail, or null to proceed to the confirmation.
   *
   * WHY IT EXISTS. `reference-precheck.ts` proves the people and hotels a call
   * names exist. It cannot prove the THING it acts on exists: "cancel Parveen's
   * shift on the 16th" names a real worker and a real day, and there may still
   * be no shift. Without this the manager is asked to confirm, presses
   * Confirm, sees "✓ Confirmed", and is then told there was nothing to cancel
   * -- the 2026-09-15 report's worst moment, which was exactly that shape.
   *
   * It is not the authorization and not the last word: `invoke` repeats the
   * same checks at execution, against state that may have changed while the
   * confirmation sat on screen.
   */
  precheck?: (args: A, actor: ActorContext) => Promise<unknown>;

  /**
   * Optional: decide, BEFORE the confirmation, what the server must decide and
   * the model must not.
   *
   * Added 2026-12-11 for "3 cleaners at East on Wednesday" with no names: the
   * owner wanted the assistant to pick free staff itself. Picking at EXECUTION
   * would confirm a request and then place people nobody was shown; picking in
   * the model would let it invent who is free. So the tool picks here, in code,
   * and returns the arguments the confirmation then shows -- the names on the
   * screen are the names that get placed, because the confirmed call is read
   * back from session_state, never re-derived.
   *
   * Returns `{ args }` (re-parsed against the tool's own schema before use) or
   * a `refuse()` result, whose `options` become buttons. Read-only by
   * contract, like `precheck`; `invoke` repeats every real check.
   */
  prepare?: (args: A, actor: ActorContext) => Promise<{ args: A } | { refused: unknown; options?: string[] }>;

  /**
   * Optional: what to say after a TYPED "no" to this tool's confirmation,
   * after "Cancelled. Nothing has been changed." The Cancel BUTTON is handled
   * on the client and never reaches the server, so anything that must be read
   * after a cancel belongs in the confirmation text itself; this is for the
   * typed path only.
   *
   * A function when it is one of Orla's translated sentences (D24): called at
   * reply time, inside the turn's language, e.g. `() => t('x.afterDecline')`.
   */
  afterDecline?: string | (() => string);

  /**
   * Optional: the last line of this tool's confirmation, in place of the
   * generic "Confirm to go ahead, or cancel." For a choice the person makes by
   * declining -- "or tap No and tell me the names" -- since a Cancel tap is
   * handled on the client and nothing the server says afterwards is seen.
   * A function for a translated sentence (D24), as afterDecline.
   */
  confirmFooter?: string | (() => string);

  /**
   * Optional: what the person could do INSTEAD of this confirmation, as
   * buttons beside Yes/No -- built here, from the confirmed arguments, never
   * by the model (see `TurnResult.pendingConfirmation.alternatives`).
   */
  confirmAlternatives?: (args: A) => string[];

  /**
   * Optional: this READ's summary is the reply, exactly as written.
   *
   * By default a read's result goes back to the model so it can look further
   * before answering -- and the model then phrases the answer itself. That is
   * wrong for a result whose exact text matters: the live run of 2026-09-15
   * lost a pre-filled form link and restated exact counts in the model's own
   * words. Set this when the person must see the tool's own sentence. (Writes
   * that execute here always answer with their own summary; this flag is
   * for reads.)
   */
  finalAnswer?: boolean;

  /**
   * Mandatory: bounds tokens and strips fields the model has no need for.
   * `ctx.lang` is the language Orla is answering in (D24, 2026-12-20): build
   * every sentence with reply() from i18n/replies.ts, never an English literal.
   */
  compress: (raw: unknown, ctx?: CompressContext) => CompactResult;
  maxResultTokens: number;
}

/**
 * Registration-time invariants. Runs at module load, so a violation is a
 * boot failure rather than a runtime surprise on the first tool call.
 */
export function assertValidRegistration(reg: ToolRegistration<any>): void {
  if (reg.tier === 'HIGH_RISK_WRITE' && !reg.confirm) {
    throw new Error(
      `Tool "${reg.name}" is HIGH_RISK_WRITE and must require confirmation (ADR-053 item 5)`
    );
  }

  if (reg.permission && typeof reg.permission === 'object' && 'anyOf' in reg.permission) {
    if (reg.permission.anyOf.length === 0) {
      // Would deny everyone, silently, and read as "no permission needed".
      throw new Error(`Tool "${reg.name}" declares an empty anyOf, which denies every role`);
    }
  }

  // A token-less tool is only permissible in the narrowest possible shape:
  // read-only, self-scoped, and with the reason written down. Anything wider
  // must name the token its wrapped route actually enforces.
  if (reg.permission === null) {
    if (reg.tier !== 'READ_ONLY') {
      throw new Error(`Tool "${reg.name}" has no permission token, so it must be READ_ONLY`);
    }
    if (reg.scopeCheck !== 'self') {
      throw new Error(`Tool "${reg.name}" has no permission token, so it must be self-scoped`);
    }
    if (!reg.permissionRationale?.trim()) {
      throw new Error(
        `Tool "${reg.name}" has no permission token and must state permissionRationale`
      );
    }
  }

  assertNoForbiddenArgs(reg);
}

/**
 * Runtime counterpart to the `SafeArgs` type constraint. The type alone is
 * not sufficient: a registration could widen its generic to `any`, or build
 * its schema dynamically, and lose the compile-time guarantee silently.
 */
export function assertNoForbiddenArgs(reg: ToolRegistration<any>): void {
  const keys = describeSchemaKeys(reg.args);
  const offending = keys.filter((k) => (FORBIDDEN_ARG_KEYS as readonly string[]).includes(k));
  if (offending.length > 0) {
    throw new Error(
      `Tool "${reg.name}" declares forbidden authorization argument(s): ${offending.join(', ')}. ` +
        'Identity, role, scope and permissions are derived from req.auth at execution time ' +
        'and must never be supplied by model output.'
    );
  }
}

/** Best-effort key extraction from a Zod object schema, for the checks above. */
export function describeSchemaKeys(schema: z.ZodTypeAny): string[] {
  const def = (schema as { _def?: { typeName?: string; schema?: z.ZodTypeAny; innerType?: z.ZodTypeAny } })._def;
  if (!def) return [];

  if (def.typeName === 'ZodObject') {
    return Object.keys((schema as unknown as z.AnyZodObject).shape ?? {});
  }
  // Unwrap effects/optional/default wrappers so `.strict().refine(...)` still resolves.
  if (def.schema) return describeSchemaKeys(def.schema);
  if (def.innerType) return describeSchemaKeys(def.innerType);
  return [];
}

const registry = new Map<string, ToolRegistration<any>>();

export function registerTool<A extends SafeArgs>(reg: ToolRegistration<A>): ToolRegistration<A> {
  assertValidRegistration(reg);
  if (registry.has(reg.name)) {
    throw new Error(`Tool "${reg.name}" is already registered`);
  }
  registry.set(reg.name, reg);
  return reg;
}

/**
 * Allow-list lookup. A name the model invents resolves to undefined and is
 * hard-denied by the executor. A Map (not an object literal) so inherited
 * members like "constructor" or "__proto__" cannot resolve.
 */
/**
 * Every token a permission declaration mentions, in any of its forms.
 *
 * For inspection only -- it flattens `anyOf` to a flat list and therefore
 * LOSES the OR/AND distinction. Never use it to decide access; that is
 * `actorHasPermission`'s job, and three copies of that logic have already
 * had to be collapsed back into one.
 */
export function permissionTokens(permission: ToolRegistration<any>['permission']): string[] {
  if (permission === null) return [];
  if (typeof permission === 'string') return [permission];
  if (Array.isArray(permission)) return permission;
  return permission.anyOf;
}

/**
 * Refuses to run with an UNAPPROVED tool registered.
 *
 * `ADR-053` item 4 requires every tool its own explicit approval, and until
 * now that requirement was honoured by convention alone: `approvalRef` had to
 * be non-empty, and the string `'PENDING -- ...'` satisfied that perfectly.
 * The platform would have started, served, and executed a tool nobody had
 * approved, with nothing anywhere saying so.
 *
 * Called at boot ONLY when `FEATURE_CHATBOT` is on, so development keeps
 * working normally with tools mid-review -- the flag is what turns the
 * requirement on, which matches how the approval gate is written.
 *
 * Deliberately fatal rather than a warning, and deliberately listing every
 * offender rather than the first: this is the last mechanical check standing
 * between an unreviewed capability and production, and a warning in a boot
 * log is not a gate.
 */
export function assertAllToolsApproved(): void {
  const all = listTools();

  // An EMPTY registry is the failure mode this check is most likely to have,
  // not a clean bill of health: tools register as an import side effect, so
  // calling this before the definitions are loaded would pass vacuously
  // while looking like it worked. That already happened once during
  // development, with the call placed before createApp().
  if (all.length === 0) {
    throw new Error(
      'FEATURE_CHATBOT is enabled but no tools are registered. This is almost ' +
        'certainly an ordering bug -- tool definitions register when the chatbot ' +
        'service module is imported, so this check must run after that import, ' +
        'not before it.'
    );
  }

  const pending = all
    .filter((tool) => /\bPENDING\b/i.test(tool.approvalRef))
    .map((tool) => tool.name);

  if (pending.length > 0) {
    throw new Error(
      `FEATURE_CHATBOT is enabled but ${pending.length} tool(s) are not approved: ` +
        `${pending.join(', ')}. ADR-053 item 4 requires each tool its own explicit ` +
        'approval from the commissioning human. Either obtain it and update ' +
        "`approvalRef`, or unregister the tool -- do not enable the flag around it."
    );
  }
}

export function resolveTool(name: string): ToolRegistration<any> | undefined {
  if (typeof name !== 'string') return undefined;
  return registry.get(name);
}

export function listTools(): ToolRegistration<any>[] {
  return Array.from(registry.values());
}

/** Test-only: the registry is module-level state shared across suites. */
export function __clearRegistryForTests(): void {
  registry.clear();
}
