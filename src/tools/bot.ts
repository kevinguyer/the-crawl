import { itemDef } from '../content/items';
import type { Game } from '../core/game';
import { Tile, WALKABLE } from '../core/tiles';
import { ATTR_IDS, leaderOf, safeRoomAt, type Actor, type AttrId, type GameState, type ItemInstance, type Vec2 } from '../core/types';
import { abilityView } from '../sim/abilities';
import { chebyshev } from '../sim/actors';
import { attackOption, moveBudget, reach } from '../sim/combat';
import { slotFor } from '../sim/gear';
import { hasLineOfSight } from '../sim/los';
import { findPath, travelPath } from '../sim/path';
import { rebrandPending } from '../sim/rebrand';
import { currentShop, itemValue } from '../sim/services';

/**
 * A player made of rules (docs/PRD.md section 11). It plays through the same
 * commands the keyboard sends and only looks at what a player could see, so a
 * few hundred seeded runs say something about crashes, soft-locks and how hard
 * the game is. It is not clever: read its win rate as a floor, not a forecast.
 */
export interface BotProfile {
  name: string;
  /** Share of hit points below which it drinks something. */
  healAt: number;
  /** Share of hit points below which it uses a safe room's bed. */
  restAt: number;
  /** Buys healing, identifies and reads tomes. */
  shops: boolean;
  /** Jumps things that have not noticed it, for the free opening round. */
  ambushes: boolean;
  /** Steps out of announced area attacks. */
  dodgesSlams: boolean;
  /** Share of hit points below which it leaves a fight by the stairs, if it is standing on them. */
  escapeAt: number;
  usesAbilities: boolean;
  /** Goes looking for the optional district boss. */
  huntsBosses: boolean;
  /** Share of hit points it wants before picking a fight. */
  huntAt: number;
  /** Share of the floor clock left at which it stops exploring and heads down. */
  leaveAt: number;
  /** Game time it stands about between one errand and the next, like somebody reading the screen. */
  thinkMs: number;
  /** Where its attribute points go, in turn. */
  attrs: AttrId[];
  /** How often it throws the rest of a turn away, the way somebody still learning the action points does. */
  blunder: number;
}

export const SKILLED: BotProfile = {
  name: 'skilled',
  healAt: 0.45,
  restAt: 0.7,
  shops: true,
  ambushes: true,
  dodgesSlams: true,
  escapeAt: 0.3,
  usesAbilities: true,
  huntsBosses: true,
  huntAt: 0.55,
  leaveAt: 0.3,
  thinkMs: 600,
  attrs: ['might', 'grit', 'might', 'finesse'],
  blunder: 0,
};

export const NOVICE: BotProfile = {
  name: 'novice',
  healAt: 0.22,
  restAt: 0.4,
  shops: false,
  ambushes: false,
  dodgesSlams: false,
  escapeAt: 0,
  usesAbilities: false,
  huntsBosses: false,
  huntAt: 0.25,
  leaveAt: 0.2,
  thinkMs: 2200,
  attrs: [...ATTR_IDS],
  blunder: 0.2,
};

export const BOT_PROFILES: Record<string, BotProfile> = { skilled: SKILLED, novice: NOVICE };

const DIRS8: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

function healAmount(item: ItemInstance): number {
  const use = itemDef(item.defId).use;
  return use && use.target === 'self' && use.effect.type === 'heal' ? use.effect.amount : 0;
}

export class Bot {
  /** Set once something has gone wrong that playing on cannot fix. */
  stuck: string | null = null;
  private waitMs = 0;
  private goal: { x: number; y: number; kind: string } | null = null;
  private goalTicks = 0;
  private goalFrom = -1;
  private avoid = new Set<number>();
  private skipPickups = new Set<number>();
  private floorKey = '';
  private turnKey = '';
  private turnActs = 0;
  private attrTurn = 0;
  private roomDone = -1;
  private refusals = 0;
  private combatActs = 0;
  private idleTicks = 0;
  private bagFull = false;
  private stop: () => void;

  constructor(
    private game: Game,
    readonly profile: BotProfile,
  ) {
    this.stop = game.events.on('ActionRefused', (e) => {
      this.refusals++;
      if (e.reason.startsWith('Your bag is full')) this.bagFull = true;
    });
  }

  detach(): void {
    this.stop();
  }

  /** Call once before every tick. Sends at most one command. */
  act(dtMs: number): void {
    const s = this.game.state;
    const key = `${s.runSeed}:${s.floor.depth}`;
    if (key !== this.floorKey) {
      this.floorKey = key;
      this.goal = null;
      this.avoid.clear();
      this.skipPickups.clear();
      this.roomDone = -1;
      this.idleTicks = 0;
    }
    if (s.mode === 'intermission') return this.intermission();
    if (s.mode === 'combat') return this.fight();
    if (s.mode === 'explore') return this.explore(dtMs);
  }

  private send(cmd: Parameters<Game['dispatch']>[0]): void {
    this.game.dispatch(cmd);
  }

  // ------------------------------------------------------------ between floors

  private intermission(): void {
    const s = this.game.state;
    const im = s.intermission;
    if (!im) return;
    const rb = im.rebrand;
    if (rb && rebrandPending(s)) {
      // The first card is the one the show thinks fits best; the joke is last.
      if (!rb.pickedSpecies) return this.send({ type: 'ChooseSpecies', speciesId: (rb.species.find((o) => !o.wildcard) ?? rb.species[0]!).id });
      return this.send({ type: 'ChooseClass', classId: (rb.classes.find((o) => !o.wildcard) ?? rb.classes[0]!).id });
    }
    if (this.profile.shops && im.offers.length > 0 && !im.signed && !s.party.sponsor) {
      return this.send({ type: 'SignSponsor', sponsorId: im.offers[0]!.id });
    }
    this.send({ type: 'Continue' });
  }

  // ------------------------------------------------------------ fights

  private foes(s: GameState, me: Actor): Actor[] {
    const out: Actor[] = [];
    for (const id in s.actors) {
      const a = s.actors[id]!;
      if (a.hp <= 0 || a.faction === me.faction || a.faction === 'neutral' || a.hidden) continue;
      if (!s.floor.visible[a.pos.y * s.floor.width + a.pos.x]) continue;
      out.push(a);
    }
    return out;
  }

  private bestHeal(me: Actor, apLimit: number): ItemInstance | null {
    let best: ItemInstance | null = null;
    for (const item of me.inventory) {
      const amount = healAmount(item);
      if (amount <= 0 || itemDef(item.defId).use!.ap > apLimit) continue;
      if (!best || amount > healAmount(best)) best = item;
    }
    return best;
  }

  private fight(): void {
    const s = this.game.state;
    const c = s.combat;
    const me = leaderOf(s);
    if (!c || c.active !== me.id || c.path || c.actionDelayMs > 0) return;
    const p = this.profile;

    // One fight cannot go on for ever: something has gone wrong if it does.
    if (++this.combatActs > 6000) {
      this.stuck = `a fight on floor ${s.floor.depth} that would not end`;
      return;
    }
    // If the last thing tried changed nothing, stop trying it.
    const key = `${c.round}:${me.ap}:${me.freeSteps}:${me.pos.x},${me.pos.y}:${me.hp}:${me.mana}:${me.charge}`;
    if (key === this.turnKey) {
      if (++this.turnActs >= 2) {
        this.turnActs = 0;
        return this.send({ type: 'EndTurn', actorId: me.id });
      }
    } else {
      this.turnKey = key;
      this.turnActs = 0;
    }

    const share = me.hp / me.hpMax;
    const onStairs = s.floor.tiles[me.pos.y * s.floor.width + me.pos.x] === Tile.StairsDown;
    if (onStairs && share < p.escapeAt) return this.send({ type: 'Descend', actorId: me.id });

    if (share < p.healAt) {
      const heal = this.bestHeal(me, me.ap);
      if (heal) return this.send({ type: 'UseItem', actorId: me.id, uid: heal.uid });
      if (p.usesAbilities) {
        for (const known of me.abilities) {
          const view = abilityView(s, me, known.id);
          if (!view || view.blocked || view.ap > me.ap || view.def.target !== 'self') continue;
          if (view.def.effects.some((e) => e.type === 'heal')) return this.send({ type: 'UseAbility', actorId: me.id, id: known.id });
        }
      }
    }

    const foes = this.foes(s, me);
    const w = s.floor.width;

    // Somebody still learning wastes the odd turn. Decided once a round, from the round itself, so a seed is a seed.
    if (p.blunder > 0 && me.ap < me.apMax && ((c.round * 2654435761 + s.floor.depth * 40503 + s.stats.fights * 9973) >>> 0) % 100 < p.blunder * 100) {
      return this.send({ type: 'EndTurn', actorId: me.id });
    }

    // Get out from under anything that has been announced.
    const danger = new Set<number>();
    if (p.dodgesSlams) for (const f of foes) for (const t of f.telegraph?.tiles ?? []) danger.add(t.y * w + t.x);
    if (p.dodgesSlams && moveBudget(me) > 0) {
      if (danger.has(me.pos.y * w + me.pos.x)) {
        let best = -1;
        let bestCost = Infinity;
        for (const [i, node] of reach(s, me.pos, moveBudget(me))) {
          if (node.cost === 0 || danger.has(i) || node.cost >= bestCost) continue;
          best = i;
          bestCost = node.cost;
        }
        if (best >= 0) return this.send({ type: 'CombatClick', actorId: me.id, x: best % w, y: Math.floor(best / w) });
      }
    }

    if (foes.length === 0) return this.send({ type: 'EndTurn', actorId: me.id });

    // Something that does damage and costs Mana or Charge, on whoever is weakest in range.
    if (p.usesAbilities) {
      for (const known of me.abilities) {
        const view = abilityView(s, me, known.id);
        if (!view || view.blocked || view.ap > me.ap || view.def.target !== 'enemy') continue;
        if (!view.def.effects.some((e) => e.type === 'damage')) continue;
        if (view.def.friendlyFire) continue;
        const inRange = foes
          .filter((f) => chebyshev(me.pos, f.pos) <= Math.max(1, view.range) && hasLineOfSight(s.floor, me.pos, f.pos))
          .sort((a, b) => a.hp - b.hp);
        if (inRange[0]) return this.send({ type: 'UseAbility', actorId: me.id, id: known.id, x: inRange[0].pos.x, y: inRange[0].pos.y });
      }
    }

    let target: Actor | null = null;
    let score = -1;
    for (const f of foes) {
      const opt = attackOption(s, me, f);
      if (!opt.ok || !opt.affordable) continue;
      const expected = (opt.chance / 100) * ((opt.min + opt.max) / 2);
      // Finishing something off is worth more than chipping at something healthy.
      const value = expected / Math.max(1, f.hp) + (expected >= f.hp ? 1 : 0) + (opt.attack.kind === 'melee' ? 0.05 : 0);
      if (value > score) {
        score = value;
        target = f;
      }
    }
    // A melee swing next turn usually beats a thrown brick now: close in first if it can be done.
    const adjacent = foes.some((f) => chebyshev(me.pos, f.pos) <= 1);
    if (target && (adjacent || chebyshev(me.pos, target.pos) <= 1 || moveBudget(me) < 2)) {
      return this.send({ type: 'CombatClick', actorId: me.id, x: target.pos.x, y: target.pos.y });
    }

    // Walk at the nearest of them.
    const nearest = foes.slice().sort((a, b) => chebyshev(me.pos, a.pos) - chebyshev(me.pos, b.pos))[0]!;
    const here = chebyshev(me.pos, nearest.pos);
    if (moveBudget(me) > 0 && here > 1) {
      let best = -1;
      let bestDist = here;
      let bestCost = Infinity;
      for (const [i, node] of reach(s, me.pos, moveBudget(me))) {
        if (node.cost === 0 || danger.has(i)) continue;
        const d = chebyshev({ x: i % w, y: Math.floor(i / w) }, nearest.pos);
        if (d < bestDist || (d === bestDist && node.cost < bestCost)) {
          best = i;
          bestDist = d;
          bestCost = node.cost;
        }
      }
      // Keep enough back to swing on arrival when that is possible.
      if (best >= 0) return this.send({ type: 'CombatClick', actorId: me.id, x: best % w, y: Math.floor(best / w) });
    }
    if (target) return this.send({ type: 'CombatClick', actorId: me.id, x: target.pos.x, y: target.pos.y });
    this.send({ type: 'EndTurn', actorId: me.id });
  }

  // ------------------------------------------------------------ exploring

  private passable(s: GameState, i: number): boolean {
    const t = s.floor.tiles[i]!;
    if (WALKABLE[t] || t === Tile.DoorClosed) return true;
    return t === Tile.DoorLocked && s.party.keyRing.includes(s.floor.locks[i] ?? '');
  }

  /** The nearest known tile with something unknown next to it. */
  private frontier(s: GameState, from: Vec2): Vec2 | null {
    const f = s.floor;
    const { width, height, explored } = f;
    const seen = new Uint8Array(width * height);
    const queue = new Int32Array(width * height);
    let head = 0;
    let tail = 0;
    const start = from.y * width + from.x;
    seen[start] = 1;
    queue[tail++] = start;
    while (head < tail) {
      const i = queue[head++]!;
      const x = i % width;
      const y = Math.floor(i / width);
      let unknown = false;
      for (const [dx, dy] of DIRS8) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const ni = ny * width + nx;
        if (!explored[ni]) {
          unknown = true;
          continue;
        }
        // Straight steps only, so the count is never fooled by a corner it cannot cut.
        if ((dx !== 0 && dy !== 0) || seen[ni] || !this.passable(s, ni)) continue;
        seen[ni] = 1;
        queue[tail++] = ni;
      }
      if (unknown && i !== start && !this.avoid.has(i)) return { x, y };
    }
    return null;
  }

  private canReach(s: GameState, from: Vec2, to: Vec2): boolean {
    return travelPath(s.floor, from, to, { keyRing: s.party.keyRing, exploredOnly: true }) !== null;
  }

  private knownStairs(s: GameState, me: Actor): Vec2 | null {
    let best: Vec2 | null = null;
    let bestLen = Infinity;
    for (const st of s.floor.stairs) {
      if (!s.floor.explored[st.y * s.floor.width + st.x]) continue;
      const path = findPath(s.floor, me.pos, st, { keyRing: s.party.keyRing, exploredOnly: true });
      if (path && path.length < bestLen) {
        best = st;
        bestLen = path.length;
      }
    }
    return best;
  }

  /** Things to do that take no walking. Returns true if it did one. */
  private chores(s: GameState, me: Actor): boolean {
    const p = this.profile;
    if (me.attrPoints > 0) {
      this.send({ type: 'RaiseAttr', actorId: me.id, attr: p.attrs[this.attrTurn++ % p.attrs.length]! });
      return true;
    }
    if (me.perkOffer && me.perkOffer.length > 0) {
      this.send({ type: 'ChoosePerk', actorId: me.id, perkId: me.perkOffer[0]! });
      return true;
    }
    // Wear whatever is worth more than what is on.
    for (const item of me.inventory) {
      const def = itemDef(item.defId);
      if (def.use || def.carried || def.bound) continue;
      const slot = slotFor(me, item);
      if (!slot) continue;
      const worn = me.equipment[slot];
      if (worn && itemDef(worn.defId).bound) continue;
      if (!worn || itemValue(item) > itemValue(worn) * 1.05) {
        const before = this.refusals;
        this.send({ type: 'EquipItem', actorId: me.id, uid: item.uid });
        if (this.refusals === before) return true;
      }
    }
    // No room: the cheapest thing that is not medicine goes on the floor, and stays there.
    if (this.bagFull) {
      this.bagFull = false;
      const junk = me.inventory
        .filter((it) => healAmount(it) <= 0 && !itemDef(it.defId).carried && !itemDef(it.defId).bound)
        .sort((a, b) => itemValue(a) - itemValue(b))[0];
      if (junk) {
        this.send({ type: s.inSafeRoom && currentShop(s) ? 'SellItem' : 'DropItem', actorId: me.id, uid: junk.uid });
        for (const pk of s.floor.pickups) if (pk.pos.x === me.pos.x && pk.pos.y === me.pos.y) this.skipPickups.add(pk.id);
        return true;
      }
    }
    // The Estate Box opens anywhere.
    if (s.party.boxes.some((b) => b.source === 'estate')) {
      this.send({ type: 'OpenBox' });
      return true;
    }
    if (p.shops) {
      for (const item of me.inventory) {
        const use = itemDef(item.defId).use;
        if (use && use.target === 'self' && (use.effect.type === 'learn' || use.effect.type === 'schematic')) {
          const before = this.refusals;
          this.send({ type: 'UseItem', actorId: me.id, uid: item.uid });
          if (this.refusals === before) return true;
        }
      }
    }
    const share = me.hp / me.hpMax;
    const room = s.inSafeRoom ? safeRoomAt(s.floor, me.pos.x, me.pos.y) : null;
    if (room) {
      if (s.party.boxes.length > 0) {
        this.send({ type: 'OpenAllBoxes' });
        return true;
      }
      if (!room.rested && share < p.restAt) {
        this.send({ type: 'Rest', actorId: me.id });
        return true;
      }
      if (p.shops && this.roomDone !== room.id) {
        this.roomDone = room.id;
        for (const item of me.inventory) if (item.unidentified) this.send({ type: 'IdentifyItem', actorId: me.id, uid: item.uid });
        this.send({ type: 'VisitShop', actorId: me.id });
        // Stock up on whatever heals, while the money lasts.
        for (let n = 0; n < 6; n++) {
          const shop = currentShop(s);
          const carried = me.inventory.reduce((sum, it) => sum + (healAmount(it) > 0 ? it.qty : 0), 0);
          const entry = shop?.stock.filter((e) => healAmount(e.item) > 0 && e.price <= s.party.credits).sort((a, b) => a.price - b.price)[0];
          if (!entry || carried >= 5) break;
          const before = this.refusals;
          this.send({ type: 'BuyItem', actorId: me.id, uid: entry.item.uid });
          if (this.refusals !== before) break;
        }
        return true;
      }
    } else if (share < p.healAt) {
      const heal = this.bestHeal(me, Infinity);
      if (heal) {
        this.send({ type: 'UseItem', actorId: me.id, uid: heal.uid });
        return true;
      }
    }
    return false;
  }

  private explore(dtMs: number): void {
    const s = this.game.state;
    const me = leaderOf(s);
    const p = this.profile;
    const f = s.floor;
    this.combatActs = 0;
    this.turnKey = '';

    if (this.chores(s, me)) return;

    const here = me.pos.y * f.width + me.pos.x;
    // On the way somewhere: let it walk, but notice if it is not getting anywhere.
    if (me.path && this.goal) {
      if (here === this.goalFrom) {
        if (++this.goalTicks > 120) {
          this.avoid.add(this.goal.y * f.width + this.goal.x);
          this.send({ type: 'CancelTravel', actorId: me.id });
          this.goal = null;
        }
      } else {
        this.goalFrom = here;
        this.goalTicks = 0;
      }
      // Something worth jumping has come into view.
      if (this.goal && this.goal.kind !== 'stairs' && this.goal.kind !== 'mob' && this.prey(s, me)) {
        this.send({ type: 'CancelTravel', actorId: me.id });
        this.goal = null;
      }
      return;
    }

    if (this.goal) {
      // Arrived, or the route gave out.
      const at = this.goal;
      this.goal = null;
      if (at.x === me.pos.x && at.y === me.pos.y) {
        if (at.kind === 'stairs') return this.send({ type: 'Descend', actorId: me.id });
        if (at.kind === 'frontier') this.avoid.add(here);
        if (at.kind === 'pickup') for (const pk of f.pickups) if (pk.pos.x === at.x && pk.pos.y === at.y) this.skipPickups.add(pk.id);
        this.waitMs = p.thinkMs;
      } else if (at.kind !== 'mob') {
        this.avoid.add(at.y * f.width + at.x);
      }
    }
    if (this.waitMs > 0) {
      this.waitMs -= dtMs;
      return;
    }

    const share = me.hp / me.hpMax;
    const stairs = this.knownStairs(s, me);
    const clockShare = s.clock.remainingMs / Math.max(1, s.clock.totalMs);
    const leaving = clockShare < p.leaveAt || s.clock.stage !== 'normal';
    const go = (to: Vec2, kind: string): boolean => {
      if (to.x === me.pos.x && to.y === me.pos.y) return false;
      if (!this.canReach(s, me.pos, to)) return false;
      this.goal = { x: to.x, y: to.y, kind };
      this.goalFrom = here;
      this.goalTicks = 0;
      this.send({ type: 'TravelTo', actorId: me.id, x: to.x, y: to.y });
      return true;
    };

    if (leaving && stairs) {
      if (stairs.x === me.pos.x && stairs.y === me.pos.y) return this.send({ type: 'Descend', actorId: me.id });
      if (go(stairs, 'stairs')) return;
    }

    // A bed, if one is known and it is needed.
    if (!leaving && share < p.restAt * 0.7 && !s.inSafeRoom && !this.bestHeal(me, Infinity)) {
      const bed = f.rooms.find((r) => r.kind === 'safe' && r.seen && !r.rested);
      if (bed && go({ x: bed.x + Math.floor(bed.w / 2), y: bed.y + Math.floor(bed.h / 2) }, 'bed')) return;
    }
    // Boxes to open, and somewhere known to open them.
    if (!leaving && s.party.boxes.length >= 2 && !s.inSafeRoom) {
      const room = f.rooms.find((r) => r.kind === 'safe' && r.seen);
      if (room && go({ x: room.x + Math.floor(room.w / 2), y: room.y + Math.floor(room.h / 2) }, 'boxes')) return;
    }

    if (!leaving) {
      const prey = this.prey(s, me);
      if (prey) {
        const opt = attackOption(s, me, prey);
        const near = chebyshev(me.pos, prey.pos);
        // In reach: clicking it starts the fight with the first round free.
        if (opt.ok && (near <= 1 || opt.attack.kind === 'melee')) {
          this.goal = { x: prey.pos.x, y: prey.pos.y, kind: 'mob' };
          this.goalFrom = here;
          this.goalTicks = 0;
          return this.send({ type: 'TravelTo', actorId: me.id, x: prey.pos.x, y: prey.pos.y });
        }
        // Otherwise get next to it.
        let spot: Vec2 | null = null;
        let len = Infinity;
        for (const [dx, dy] of DIRS8) {
          const to = { x: prey.pos.x + dx, y: prey.pos.y + dy };
          const i = to.y * f.width + to.x;
          if (!f.explored[i] || !WALKABLE[f.tiles[i]!] || this.avoid.has(i)) continue;
          const path = findPath(f, me.pos, to, { keyRing: s.party.keyRing, exploredOnly: true });
          if (path && path.length < len) {
            spot = to;
            len = path.length;
          }
        }
        if (spot && go(spot, 'mob')) return;
      }

      // Anything lying about.
      let pick: Vec2 | null = null;
      let pickDist = Infinity;
      for (const pk of f.pickups) {
        if (this.skipPickups.has(pk.id) || !f.explored[pk.pos.y * f.width + pk.pos.x]) continue;
        const d = chebyshev(me.pos, pk.pos);
        if (d < pickDist && d <= 30) {
          pick = pk.pos;
          pickDist = d;
        }
      }
      if (pick) {
        if (go(pick, 'pickup')) return;
        for (const pk of f.pickups) if (pk.pos === pick) this.skipPickups.add(pk.id);
      }
    }

    const edge = this.frontier(s, me.pos);
    if (edge && (!leaving || !stairs)) {
      if (go(edge, 'frontier')) return;
      this.avoid.add(edge.y * f.width + edge.x);
      return;
    }
    if (stairs) {
      if (stairs.x === me.pos.x && stairs.y === me.pos.y) return this.send({ type: 'Descend', actorId: me.id });
      if (go(stairs, 'stairs')) return;
    }
    // Nowhere left to go and no way down. Give the floor a while (a tide, a door, a belt), then call it.
    if (++this.idleTicks > 2400 && s.clock.pausedBy.length > 0) {
      this.stuck = `floor ${f.depth} (${f.themeId}): nothing to explore, no stairs in reach, and the clock is stopped`;
    } else if (this.idleTicks % 200 === 0) {
      this.avoid.clear();
      this.skipPickups.clear();
    }
  }

  /** Something in view that has not noticed the bot and is worth a fight. */
  private prey(s: GameState, me: Actor): Actor | null {
    const p = this.profile;
    if (!p.ambushes || s.inSafeRoom || me.hp / me.hpMax < p.huntAt) return null;
    let best: Actor | null = null;
    let bestDist = Infinity;
    for (const id in s.actors) {
      const a = s.actors[id]!;
      if (a.hp <= 0 || a.faction === me.faction || a.faction === 'neutral' || a.hidden || a.aware) continue;
      if (!s.floor.visible[a.pos.y * s.floor.width + a.pos.x]) continue;
      if (a.boss) {
        // The optional boss is for a crawler who is ahead of the floor and has something to drink.
        const ready = me.hp / me.hpMax >= 0.85 && me.level >= s.floor.depth * 2 + 2 && this.bestHeal(me, Infinity) !== null;
        if (!p.huntsBosses || a.boss === 'floor' || !ready) continue;
      }
      const d = chebyshev(me.pos, a.pos);
      if (d < bestDist && d <= 12) {
        best = a;
        bestDist = d;
      }
    }
    return best;
  }
}

// ------------------------------------------------------------------ whole runs

export interface BotFloor {
  depth: number;
  theme: string;
  /** Floor clock used, in seconds. */
  usedSec: number;
  leftSec: number;
  level: number;
  hpShare: number;
  kills: number;
  followers: number;
  credits: number;
}

export interface BotResult {
  seed: string;
  profile: string;
  outcome: 'died' | 'finished' | 'stuck' | 'timeout';
  detail: string;
  /** Floor it ended on. */
  depth: number;
  theme: string;
  level: number;
  floors: BotFloor[];
  ticks: number;
  kills: number;
  bosses: number;
  followers: number;
  fame: number;
  species: string | null;
  cls: string | null;
  /** Every boss that came into view, and how that went. */
  bossFights: { id: string; tier: 'district' | 'floor'; depth: number; result: 'won' | 'lost' | 'left' }[];
}

export interface PlayOptions {
  maxTicks?: number;
  /** Called with the game before the first tick, to attach listeners. */
  setup?: (game: Game) => void;
}

/** Play one seeded run from start to finish with nobody watching. */
export function playRun(make: (seed: string) => Game, seed: string, profile: BotProfile, opts: PlayOptions = {}): BotResult {
  const game = make(seed);
  const bot = new Bot(game, profile);
  const floors: BotFloor[] = [];
  let fame = 0;
  let cause = '';
  let killsAtEntry = 0;
  const bossFights: BotResult['bossFights'] = [];
  const bossNames = new Map<string, string>();
  game.events.onAny((e) => {
    const s = game.state;
    if (e.type === 'BossRevealed') {
      bossFights.push({ id: e.bossId, tier: e.tier, depth: s.floor.depth, result: 'left' });
      bossNames.set(e.bossId, e.name);
    } else if (e.type === 'BossKilled') {
      const fight = bossFights.find((b) => b.id === e.bossId && b.depth === e.depth);
      if (fight) fight.result = 'won';
    } else if (e.type === 'CrawlerDied') {
      const fight = bossFights.find((b) => b.depth === s.floor.depth && e.cause.toLowerCase().includes((bossNames.get(b.id) ?? '\u0000').toLowerCase()));
      if (fight) fight.result = 'lost';
    }
    if (e.type === 'FloorCleared') {
      const me = leaderOf(s);
      floors.push({
        depth: e.depth,
        theme: s.floor.themeId,
        usedSec: Math.round((s.clock.totalMs - e.remainingMs) / 1000),
        leftSec: Math.round(e.remainingMs / 1000),
        level: me.level,
        hpShare: me.hp / me.hpMax,
        kills: s.stats.kills - killsAtEntry,
        followers: s.party.followers,
        credits: s.party.credits,
      });
      killsAtEntry = s.stats.kills;
    } else if (e.type === 'CrawlerDied') cause = e.cause;
    else if (e.type === 'RunSummary') fame = e.fame;
  });
  opts.setup?.(game);
  game.announce();

  const maxTicks = opts.maxTicks ?? 400_000;
  let ticks = 0;
  let outcome: BotResult['outcome'] = 'timeout';
  let detail = '';
  for (; ticks < maxTicks; ticks++) {
    const mode = game.state.mode;
    if (mode === 'dead') {
      outcome = 'died';
      detail = cause;
      break;
    }
    if (mode === 'ended') {
      outcome = 'finished';
      break;
    }
    bot.act(50);
    if (bot.stuck) {
      outcome = 'stuck';
      detail = bot.stuck;
      break;
    }
    game.tick(50);
  }
  bot.detach();
  const s = game.state;
  const me = leaderOf(s);
  if (outcome === 'timeout') detail = `still in ${s.mode} on floor ${s.floor.depth} after ${ticks} ticks`;
  return {
    seed,
    profile: profile.name,
    outcome,
    detail,
    depth: s.floor.depth,
    theme: s.floor.themeId,
    level: me.level,
    floors,
    ticks,
    kills: s.stats.kills,
    bosses: s.stats.bosses,
    followers: s.party.followers,
    fame,
    species: me.species,
    cls: me.cls,
    bossFights,
  };
}

/** Fold a batch of runs into the numbers a balance pass wants. */
export function summarize(results: BotResult[]): string {
  const n = results.length;
  if (n === 0) return 'no runs';
  const pct = (k: number) => `${((100 * k) / n).toFixed(1)}%`;
  const median = (xs: number[]) => (xs.length === 0 ? 0 : xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)]!);
  const lines: string[] = [];
  const finished = results.filter((r) => r.outcome === 'finished').length;
  const stuck = results.filter((r) => r.outcome === 'stuck' || r.outcome === 'timeout');
  lines.push(`${results[0]!.profile}: ${n} runs, ${finished} finished (${pct(finished)}), ${stuck.length} stuck`);
  for (let d = 1; d <= 5; d++) {
    const cleared = results.filter((r) => r.floors.some((f) => f.depth === d));
    const died = results.filter((r) => r.outcome === 'died' && r.depth === d).length;
    const fl = cleared.map((r) => r.floors.find((f) => f.depth === d)!);
    lines.push(
      `  floor ${d}: cleared ${pct(cleared.length)}, died here ${pct(died)}; of those who cleared it: clock used ${median(fl.map((f) => f.usedSec))}s, ` +
        `level ${median(fl.map((f) => f.level))}, hp ${Math.round(median(fl.map((f) => f.hpShare)) * 100)}%, kills ${median(fl.map((f) => f.kills))}, ` +
        `followers ${median(fl.map((f) => f.followers))}, credits ${median(fl.map((f) => f.credits))}`,
    );
  }
  const causes = new Map<string, number>();
  for (const r of results) if (r.outcome === 'died') causes.set(r.detail, (causes.get(r.detail) ?? 0) + 1);
  const top = [...causes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  lines.push(`  deaths: ${top.map(([c, k]) => `${c} x${k}`).join('; ')}`);
  const themes = new Map<string, { died: number; seen: number }>();
  for (const r of results) {
    for (const fl of r.floors) (themes.get(fl.theme) ?? themes.set(fl.theme, { died: 0, seen: 0 }).get(fl.theme)!).seen++;
    if (r.outcome === 'died') {
      const t = themes.get(r.theme) ?? themes.set(r.theme, { died: 0, seen: 0 }).get(r.theme)!;
      t.seen++;
      t.died++;
    }
  }
  lines.push(`  death rate by theme: ${[...themes.entries()].map(([t, v]) => `${t} ${Math.round((100 * v.died) / Math.max(1, v.seen))}%`).join(', ')}`);
  for (const tier of ['district', 'floor'] as const) {
    const parts: string[] = [];
    for (let d = 1; d <= 5; d++) {
      const fights = results.flatMap((r) => r.bossFights.filter((b) => b.tier === tier && b.depth === d));
      if (fights.length === 0) continue;
      const won = fights.filter((b) => b.result === 'won').length;
      const lost = fights.filter((b) => b.result === 'lost').length;
      parts.push(`floor ${d}: met ${fights.length}, killed ${won}, killed by ${lost}`);
    }
    lines.push(`  ${tier} bosses: ${parts.join('; ')}`);
  }
  // Each floor boss by name: how often meeting it ended the run, at each depth it turns up on.
  const byBoss = new Map<string, Map<number, { met: number; lost: number }>>();
  for (const r of results) {
    for (const b of r.bossFights) {
      if (b.tier !== 'floor') continue;
      const depths = byBoss.get(b.id) ?? new Map<number, { met: number; lost: number }>();
      const cell = depths.get(b.depth) ?? { met: 0, lost: 0 };
      cell.met++;
      if (b.result === 'lost') cell.lost++;
      depths.set(b.depth, cell);
      byBoss.set(b.id, depths);
    }
  }
  for (const [id, depths] of [...byBoss].sort((x, y) => x[0].localeCompare(y[0]))) {
    const parts = [...depths].sort((x, y) => x[0] - y[0]).map(([d, c]) => `f${d} ${c.lost}/${c.met} (${Math.round((100 * c.lost) / c.met)}%)`);
    lines.push(`  killed by ${id}: ${parts.join(', ')}`);
  }
  for (const r of stuck.slice(0, 8)) lines.push(`  STUCK ${r.seed}: ${r.detail}`);
  lines.push(`  first deaths: ${results.filter((r) => r.outcome === 'died').slice(0, 10).map((r) => `${r.seed} f${r.depth} L${r.level} ${r.detail}`).join('; ')}`);
  return lines.join('\n');
}
