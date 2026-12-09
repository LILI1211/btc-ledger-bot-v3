// BTC Ledger bot v3: buy the pullback inside an uptrend, not the breakout.
//
// Changes vs v2 (see STRATEGY.md): v2 bought the strongest asset on a
// confirmed 24h breakout and sold at the first 0.2% pullback. The data says
// that entry is systematically late: alt/BTC pairs mean-revert hard
// (corr(r24, next-24h) = -0.35 over all 8 test windows), so by the time a
// 24h breakout is confirmed the move is mostly over and the trail banks a
// tiny gain. V3 instead buys the DIP inside an uptrend — the asset must be
// up over the last 8h, down over the last 4h, and turning up on the last
// step — and keeps the same 0.2% trailing exit, so it banks the bounce
// instead of chasing the top. A second, structural change: the final window
// starts COLD (no pre-window history), so v2's 24h warm-up burned the first
// 97 of 288 steps; v3's 8h warm-up (33 closes) leaves 255 tradable steps.
// A late-window fallback guarantees at least one filled trade (an entry
// with none takes no prize): if nothing has fired by step 220, take the
// strongest asset on a modest 8h-momentum signal, and by step 270 on any
// positive 8h return.
//
// The protocol (agent-fun/btc-ledger/v1), one JSON object per line each way:
//   - In: {"asset":"ETH","t":<close ms>,"open":"...","high":"...","low":"...",
//     "close":"...","volume":"0"} — prices are decimal integer strings in pBTC
//     per whole unit; one line per asset per 15-minute step, in ETH, SOL, RAY
//     order; the next line arrives only after this one is answered.
//   - Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}
//     (N a whole number 20..100). Anything else counts as a hold.
//   - Read lines until end of input, then exit. Deterministic: no randomness,
//     no clock, no network; every decision is a pure function of the lines
//     seen so far. BigInt for all money math (exact, like the grader); plain
//     floats only for log-price signals, which never touch a balance.
//
// Strategy (see STRATEGY.md for the full reasoning and the honest numbers):
//   1. Warm up 8h (33 closes) per asset, then watch the 8h log return.
//   2. Enter once: the asset with the strongest 8h return, when that return
//      is above +1.5% AND the 4h return is below -0.5% (a pullback inside
//      the uptrend) AND the last step turned up. Buy 20% of total holdings
//      — the minimum size, deliberately small. Single asset only: no second
//      buy while one is still waiting to fill.
//   3. Trailing exit: once in, track the highest log close since entry; sell
//      everything when the price falls 0.2% below that peak. It banks the
//      bounce instead of riding the round trip (which costs both final BTC
//      and drawdown at once under score = F x (1 - D)).
//   4. One brake: if total holdings fall 1.5% below their peak, sell
//      everything, then stay out for 24 steps. After any exit the bot never
//      re-enters (one trade per window): every re-entry variant tested
//      churned the gain away on 15-minute noise.
//   5. Fallback: if no trade has been decided by step 220, enter the
//      strongest asset by 8h return when that return is above +0.3%; by
//      step 270, on any positive 8h return. This only ever fires in a window
//      where the pullback setup never appeared, and only to keep the entry
//      prize-eligible.
//
// What it keeps of the rules, only as far as its one question needs:
//   - An order decided on a line fills at the open of that asset's next
//     candle (t + 15 minutes). The mirror below tracks that exactly: a buy's
//     spend and a sell's quantity are recorded at decision time and applied
//     when the asset's next line arrives; a line arriving later means the
//     order was rejected (no candle) and nothing changed. An order on the
//     last step never fills.
//   - Total holdings E = BTC balance + every position at its latest close.
//     A buy's spend is floor(E * pct / 100) and must fit inside the free BTC
//     balance less other buys still waiting to fill.
//   - A sell of 100% sells the whole position (the engine sells the whole
//     position whenever the asked quantity is at least what is held).
//   - Prices are compared as integers (BigInt) wherever money is involved;
//     the log-price history is floats, used only for signals.

const STEP_MS = 15 * 60_000;
const PBTC = 10n ** 12n;
const HOLD = { action: 'hold' } as const;

// Strategy constants (chosen on the practice window + 5 pre-Dec-4 Binance
// windows, validated on Dec 5-8 and Dec 6-9; see STRATEGY.md — the whole
// neighbourhood (entry 1.2-1.8%, pullback -0.4 to -0.6%, trail 0.15-0.25%)
// scores within 0.0002 of this point, so this is a plateau, not a spike).
const WARMUP = 33; // closes needed before the first signal (8h)
const ENTRY_R8 = 0.015; // strongest asset's 8h log return must beat this
const PULLBACK_R4 = -0.005; // 4h log return must be below this (the dip)
const BUY_PCT = 20; // minimum size: one trade, 20% of total holdings
const DD_GUARD_NUM = 985n; // brake at 1.5% below peak: eq*1000 < peak*985
const DD_GUARD_DEN = 1000n;
const GUARD_COOLDOWN = 24; // steps to stay out after the brake fires
const TRAIL = 0.002; // trailing exit: sell when the log close falls this far
// below the highest log close since entry (0.2%).
const FB_STEP = 220; // fallback: first step a modest-momentum entry may fire
const FB_R8 = 0.003; // fallback 8h return threshold from FB_STEP on
const FB_LAST_STEP = 270; // fallback: any positive 8h return from here on

const ASSETS = ['ETH', 'SOL', 'RAY'] as const;
type Asset = (typeof ASSETS)[number];

/** The bot's own ledger mirror: BTC balance + quantities, updated from the
 *  candles it has seen (fills happen at the next step's open). */
class Mirror {
  btc = PBTC;
  qty = new Map<Asset, bigint>(ASSETS.map((a) => [a, 0n]));
  latest = new Map<Asset, bigint>();
  pending = new Map<Asset, { side: 'buy' | 'sell'; amount: bigint; t: number }>();

  equity(): bigint {
    let e = this.btc;
    for (const a of ASSETS) {
      const q = this.qty.get(a)!;
      if (q > 0n) e += (q * this.latest.get(a)!) / PBTC;
    }
    return e;
  }

  pendingBuys(): bigint {
    let s = 0n;
    for (const p of this.pending.values()) if (p.side === 'buy') s += p.amount;
    return s;
  }

  /** A pending order filled at this candle's open when this is the very next
   *  step after it was decided; otherwise it was rejected and nothing
   *  changed. Called on each line before deciding. */
  resolvePending(line: { asset: Asset; t: number; open: bigint }): void {
    const p = this.pending.get(line.asset);
    if (p === undefined) return;
    this.pending.delete(line.asset);
    if (line.t !== p.t + STEP_MS) return;
    if (p.side === 'buy') {
      const q = ((p.amount * 9970n) / 10000n) * PBTC / line.open;
      if (q > 0n) {
        this.btc -= p.amount;
        this.qty.set(line.asset, this.qty.get(line.asset)! + q);
      }
    } else {
      const gross = (p.amount * line.open) / PBTC;
      this.btc += (gross * 9970n) / 10000n;
      this.qty.set(line.asset, this.qty.get(line.asset)! - p.amount);
    }
  }
}

const mirror = new Mirror();
const closes = new Map<Asset, number[]>(ASSETS.map((a) => [a, []]));
let peak = PBTC;
let guardUntil = -1;
let guarded = false;
let done = false; // one trade per window: true after any exit
let buys = 0; // buys decided (fallback may only fire while this is 0)
let lastSellStep = new Map<Asset, number>(ASSETS.map((a) => [a, -1e9]));
let entryPeak = new Map<Asset, number>(ASSETS.map((a) => [a, -Infinity]));
let step = -1;
let lastT: number | null = null;

function sellAll(line: { asset: Asset; t: number; close: bigint }): object {
  const a = line.asset;
  const eq = mirror.equity();
  const want = eq; // pct 100
  let q = (want * PBTC) / line.close;
  const held = mirror.qty.get(a)!;
  if (q > held) q = held;
  if (q <= 0n) return HOLD;
  mirror.pending.set(a, { side: 'sell', amount: q, t: line.t });
  lastSellStep.set(a, step);
  entryPeak.set(a, -Infinity);
  done = true;
  return { action: 'sell', pct: 100 };
}

function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !ASSETS.includes(asset as Asset) ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const a = asset as Asset;
  const o = BigInt(open);
  const k = BigInt(close);
  if (lastT === null || (t as number) !== lastT) {
    step += 1;
    lastT = t as number;
  }
  mirror.resolvePending({ asset: a, t: t as number, open: o });
  mirror.latest.set(a, k);
  const hist = closes.get(a)!;
  hist.push(Math.log(Number(k)));
  const n = hist.length;
  if (n < WARMUP) return HOLD;

  const eq = mirror.equity();
  if (eq > peak) peak = eq;

  // --- portfolio drawdown brake (latches once, lifts after 24 steps) ---
  if (eq * DD_GUARD_DEN < peak * DD_GUARD_NUM) {
    if (!guarded) {
      guarded = true;
      guardUntil = step + GUARD_COOLDOWN;
    }
    if (mirror.qty.get(a)! > 0n) return sellAll({ asset: a, t: t as number, close: k });
    return HOLD;
  }
  if (step < guardUntil) return HOLD;
  if (guardUntil >= 0) {
    // Brake just lifted: rebase the peak so it does not retrigger instantly.
    peak = eq;
    guardUntil = -1;
  }
  guarded = false;

  const held = mirror.qty.get(a)! > 0n;
  // Trailing exit: bank the bounce at the first real pullback from the peak
  // since entry instead of riding the round trip (which costs both final
  // BTC and drawdown at once under score = F x (1 - D)).
  if (held) {
    const lc = hist[n - 1];
    if (lc > entryPeak.get(a)!) entryPeak.set(a, lc);
    if (lc < entryPeak.get(a)! - TRAIL) {
      return sellAll({ asset: a, t: t as number, close: k });
    }
    return HOLD;
  }

  // --- the one entry ---
  if (done) return HOLD;
  if (step - lastSellStep.get(a)! < 8) return HOLD;
  // Single asset only: a second buy cannot be decided while one is still
  // waiting to fill (the fills land on the next step's open; the mirror
  // quantities stay zero until then, so this check has to look at pending
  // buys, not at holdings).
  // Rotation: only the strongest asset by 8h return may enter.
  let best: Asset | null = null;
  let bestR = 0;
  for (const b of ASSETS) {
    const hb = closes.get(b)!;
    if (hb.length >= WARMUP) {
      const rb = hb[hb.length - 1] - hb[hb.length - WARMUP];
      if (rb > bestR) {
        bestR = rb;
        best = b;
      }
    }
  }
  if (best !== a) return HOLD;
  if (ASSETS.some((b) => mirror.qty.get(b)! > 0n)) return HOLD;
  if (mirror.pendingBuys() > 0n) return HOLD;
  // Pullback entry: up over 8h, dipped over 4h, turning up on the last step.
  // Fallback: no trade yet and late in the window — take the strongest
  // asset on a modest 8h return, so the entry always has a filled trade.
  const r8 = hist[n - 1] - hist[n - WARMUP];
  const r4 = hist[n - 1] - hist[n - 17];
  const r1 = hist[n - 1] - hist[n - 2];
  const pullbackOk = r8 > ENTRY_R8 && r4 < PULLBACK_R4 && r1 > 0;
  const fallbackOk =
    buys === 0 && ((step >= FB_STEP && r8 > FB_R8) || (step >= FB_LAST_STEP && r8 > 0));
  if (!(pullbackOk || fallbackOk)) return HOLD;
  // Cannot spend more BTC than held: the buy's spend must fit inside the
  // free BTC balance less other buys still waiting to fill.
  const freeShare = ((mirror.btc - mirror.pendingBuys()) * 100n) / (eq > 0n ? eq : 1n);
  if (freeShare < 20n) return HOLD;
  const pct = Math.max(20, Math.min(BUY_PCT, Number(freeShare)));
  const spend = (eq * BigInt(pct)) / 100n;
  mirror.pending.set(a, { side: 'buy', amount: spend, t: t as number });
  entryPeak.set(a, hist[n - 1]); // trail reference starts at the entry close
  buys += 1;
  return { action: 'buy', pct };
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays
 * inside its line (the replay never sends one), an empty line is a line, and
 * a last line with no newline is yielded too. Each is answered before the
 * next is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per
  // line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
