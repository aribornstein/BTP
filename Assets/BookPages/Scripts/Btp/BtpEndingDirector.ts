/**
 * BtpEndingDirector — picks and runs one of the book's endings (plain TS, not a @component).
 *
 * Owns: choosing the next ending (never the same twice in a row, with a debug override),
 * remembering the last one across sessions, building the shared rigs (bird, credits, choice,
 * breath) and the EndingContext, and ticking the active plugin. Each frame it updates
 * `ctx.breath`, `ctx.credits` and `ctx.choice` itself, so plugins must not; a choice made on
 * the choice rig ends the ending and calls onReplay / onClose.
 * Must not: draw an ending itself, or touch BtpBook/BookPagesMain.
 * Safe at module load in Node: no Lens global is touched until a method runs.
 */

import {
  ENDING_IDS,
  BtpBreathSensor,
  EndingBirdRig,
  EndingChoiceRig,
  EndingCreditsRig,
  makeNode,
  safeDestroy,
} from "./BtpEndingShared";
import { BtpEndingPipe } from "./BtpEndingPipe";
import { BtpEndingWindow } from "./BtpEndingWindow";
import { BtpEndingGolconda } from "./BtpEndingGolconda";
import { BtpEndingAssembly } from "./BtpEndingAssembly";
import { BtpEndingInversion } from "./BtpEndingInversion";
import type {
  BtpEndingPlugin,
  EndingContext,
  EndingModelMaker,
  EndingId,
  EndingInputSnapshot,
  EndingSoundCue,
} from "./BtpEndingShared";

const LOG_PREFIX = "[BtpEndingDirector] ";
const STORE_KEY = "btp.ending.lastId";

function log(msg: string): void {
  try {
    const p = (globalThis as any).print;
    if (typeof p === "function") p(LOG_PREFIX + msg);
  } catch (e) {
    // no logger
  }
}

function asEndingId(s: unknown): EndingId | null {
  return typeof s === "string" && (ENDING_IDS as readonly string[]).indexOf(s) >= 0 ? (s as EndingId) : null;
}

export interface EndingPersistence {
  getLastId(): EndingId | null;
  setLastId(id: EndingId): void;
}

/** Lens persistent storage, with an in-memory fallback when it is unavailable. */
export class LensEndingPersistence implements EndingPersistence {
  private memory: EndingId | null = null;

  private store(): any {
    try {
      return (globalThis as any).global?.persistentStorageSystem?.store || null;
    } catch (e) {
      return null;
    }
  }

  getLastId(): EndingId | null {
    const store = this.store();
    if (store && typeof store.getString === "function") {
      try {
        const id = asEndingId(store.getString(STORE_KEY));
        if (id) return id;
      } catch (e) {
        // fall back to memory
      }
    }
    return this.memory;
  }

  setLastId(id: EndingId): void {
    this.memory = id;
    const store = this.store();
    if (store && typeof store.putString === "function") {
      try {
        store.putString(STORE_KEY, id);
      } catch (e) {
        // memory copy stands
      }
    }
  }
}

export function pickNextEnding(
  ids: readonly EndingId[],
  lastId: EndingId | null,
  rng?: () => number,
  overrideId?: string | null
): EndingId {
  const forced = asEndingId(overrideId);
  if (forced && ids.indexOf(forced) >= 0) return forced;
  if (ids.length === 0) return "pipe";
  let pool = ids.slice();
  if (pool.length > 1 && lastId) {
    const filtered = pool.filter((i) => i !== lastId);
    if (filtered.length > 0) pool = filtered;
  }
  const r = (rng || Math.random)();
  const idx = Math.max(0, Math.min(pool.length - 1, Math.floor((Number.isFinite(r) ? r : 0) * pool.length)));
  return pool[idx];
}

export class BtpEndingDirector {
  private persistence: EndingPersistence;
  private rng: () => number;
  private override: EndingId | null;
  private plugins = new Map<EndingId, BtpEndingPlugin>();
  private micTrack: unknown = null;

  private active: BtpEndingPlugin | null = null;
  private ctx: EndingContext | null = null;
  private root: SceneObject | null = null;
  private pendingResult: "replay" | "close" | null = null;

  constructor(opts?: {
    persistence?: EndingPersistence;
    rng?: () => number;
    overrideId?: string | null;
    plugins?: BtpEndingPlugin[];
  }) {
    const o = opts || {};
    this.persistence = o.persistence || new LensEndingPersistence();
    this.rng = o.rng || Math.random;
    this.override = asEndingId(o.overrideId);
    if (o.plugins) for (const p of o.plugins) this.register(p);
  }

  register(plugin: BtpEndingPlugin): void {
    this.plugins.set(plugin.id, plugin);
  }

  getRegisteredIds(): EndingId[] {
    return ENDING_IDS.filter((id) => this.plugins.has(id));
  }

  setDebugOverride(id: string | null): void {
    this.override = asEndingId(id);
  }

  getDebugOverride(): EndingId | null {
    return this.override;
  }

  setMicTrack(micTrack: unknown): void {
    this.micTrack = micTrack;
    if (this.ctx) this.ctx.breath.setMicTrack(micTrack);
  }

  start(params: {
    parent: SceneObject;
    glowBase: Material | null;
    font: Font | null;
    input: EndingInputSnapshot;
    playSound: (cue: EndingSoundCue) => void;
    say: (line: string, hold?: boolean) => void;
    onReplay: () => void;
    onClose: () => void;
    /** Play this ending (e.g. the one a reframe interrupted) instead of picking the next. */
    forceId?: EndingId | null;
    /** The real keepsake models (optional; endings fall back to glow shapes without it). */
    model?: EndingModelMaker | null;
  }): EndingId | null {
    this.cancel();
    const ids = this.getRegisteredIds();
    if (ids.length === 0) {
      log("no endings registered");
      return null;
    }
    let last: EndingId | null = null;
    try {
      last = this.persistence.getLastId();
    } catch (e) {
      last = null;
    }
    const id = pickNextEnding(ids, last, this.rng, params.forceId || this.override);
    const plugin = this.plugins.get(id);
    if (!plugin) return null;

    this.root = makeNode(params.parent, "BtpEnding");
    const root = this.root as SceneObject;
    const finish = (which: "replay" | "close") => {
      if (!this.active) return;
      this.cancel();
      try {
        (which === "replay" ? params.onReplay : params.onClose)();
      } catch (e) {
        log(which + " handler failed: " + e);
      }
    };
    const ctx: EndingContext = {
      root: root,
      glowBase: params.glowBase,
      font: params.font,
      elapsed: 0,
      input: params.input,
      model: params.model || null,
      bird: new EndingBirdRig(root, params.glowBase, params.model || null),
      credits: new EndingCreditsRig(root, params.glowBase, params.font),
      choice: new EndingChoiceRig(root, params.glowBase, params.font),
      breath: new BtpBreathSensor(),
      playSound: params.playSound,
      say: params.say,
      onReplay: () => finish("replay"),
      onClose: () => finish("close"),
    };
    ctx.breath.setMicTrack(this.micTrack);
    // The mic stays closed until a plugin asks for a blow (Pipe, in its blow phase).
    ctx.breath.setListening(false);
    // The bird rig is built hidden; every ending opens on its flight, so show it here. Plugins
    // that hide it for a beat (Golconda) do so themselves.
    ctx.bird.show(true);
    this.ctx = ctx;
    this.active = plugin;
    this.pendingResult = null;
    try {
      this.persistence.setLastId(id);
    } catch (e) {
      // not fatal
    }
    try {
      plugin.start(ctx);
    } catch (e) {
      log("start failed for " + id + ": " + e);
      this.cancel();
      return null;
    }
    return id;
  }

  update(dt: number, input: EndingInputSnapshot): void {
    const ctx = this.ctx;
    const plugin = this.active;
    if (!ctx || !plugin) return;
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    ctx.elapsed += step;
    ctx.input = input;
    try {
      ctx.breath.update(step, input);
      plugin.update(step, ctx);
      if (this.active !== plugin) return; // the plugin ended the ending
      ctx.credits.update(step, input);
      const choice = ctx.choice.update(step, input);
      if (choice === "replay") ctx.onReplay();
      else if (choice === "close") ctx.onClose();
    } catch (e) {
      log("update failed: " + e);
    }
  }

  cancel(): void {
    const plugin = this.active;
    const ctx = this.ctx;
    this.active = null;
    this.ctx = null;
    if (plugin) {
      try {
        plugin.dispose();
      } catch (e) {
        log("dispose failed: " + e);
      }
    }
    if (ctx) {
      // Each rig on its own: one failing must not leak the others (or leave the mic open).
      try {
        ctx.breath.dispose();
      } catch (e) {
        // already stopped
      }
      try {
        ctx.bird.dispose();
      } catch (e) {
        // already gone
      }
      try {
        ctx.credits.dispose();
      } catch (e) {
        // already gone
      }
      try {
        ctx.choice.dispose();
      } catch (e) {
        // already gone
      }
    }
    safeDestroy(this.root);
    this.root = null;
  }

  isActive(): boolean {
    return this.active !== null;
  }

  /** Tests / debug: the running ending's context (bird, credits, choice, breath), else null. */
  getContext(): EndingContext | null {
    return this.ctx;
  }

  getCurrentId(): EndingId | null {
    return this.active ? this.active.id : null;
  }

  getCurrentPhase(): string {
    if (!this.active) return "";
    try {
      return this.active.getPhase();
    } catch (e) {
      return "";
    }
  }

  triggerCurrentAction(): void {
    const p = this.active;
    if (!p || typeof p.triggerAction !== "function") return;
    try {
      p.triggerAction();
    } catch (e) {
      log("triggerAction failed: " + e);
    }
  }
}

/** The director with every shipped ending registered (Wave 2 adds the other four here). */
export function createDefaultEndingDirector(opts?: {
  persistence?: EndingPersistence;
  rng?: () => number;
  overrideId?: string | null;
}): BtpEndingDirector {
  const d = new BtpEndingDirector(opts);
  d.register(new BtpEndingPipe());
  d.register(new BtpEndingWindow());
  d.register(new BtpEndingGolconda());
  d.register(new BtpEndingAssembly());
  d.register(new BtpEndingInversion());
  return d;
}
