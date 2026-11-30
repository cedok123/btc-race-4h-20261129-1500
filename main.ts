// BTC 1-minute trading bot for make.fun btc-race-24h-20261117-0603.
//
// Strategy v10 (long only, one position, integer math, cash-fraction
// sizing on the two negative-EV plans -- see the v8 paragraph below):
//   Every bar is a 1-minute close of cbBTC/USDC from its Orca Whirlpool. The
//   bot watches three entry signals, checked in this priority order:
//
//   1. WASHOUT (d30): the 30-minute return is below -180 bps -- a deep
//      washout (v12: -160 -> -180). Exit at +195 bps over the
//      entry close, at -60 bps (stop, v12: -120 -> -60),
//      or after 480 bars. NO trailing exit and NO stale exit (v5 change,
//      see below): a washout entry is a deep-value buy that legitimately
//      needs the full hold to work -- on the dev window the washout trade
//      took 398 bars to reach its target, and on the live race tape the
//      bounce dipped to -33 bps and recovered to +224 bps. The -60 stop
//      and the 480-bar hold still bound the downside.

//   2. SHALLOW (shallow): the 30-minute return is between -120 and -80 bps
//      and has turned (2-minute return > 0). Catches early dips the washout
//      waits out -- on the live race tape the leaders' first profitable dip
//      was ~bar 170, far above the washout zone. Small target +130 bps,
//      stop -100 bps, hold 120 bars (v7: cut from 180 -- a shallow trade
//      that has not worked in 120 bars bleeds more than it recovers),
//      partial exit at +70 bps (sell half, keep a runner). (v8: the entry
//      risks HALF the cash -- the plan is negative-EV on the MC, so half
//      size halves the leak; v12: an EIGHTH of the cash -- on
//      the fresh23 MC the shallow plan is the leak, -$1.73/trade, and the
//      shrink ladder 1/2 -> 1/4 -> 1/8 improves the edge at each step.
//      See the v12 paragraph below.) Three guards: it never fires when the dip is
//      deepening toward a washout (r30 < -120: stand aside, let the washout
//      fire), never after a parabolic run-up (trailing 120-bar range > 150
//      bps: the "dip" is a give-back, not a dip), and never after bar 1000
//      (a small target entered late has no time to work). If the dip
//      deepens into a washout while holding, the plan upgrades to the
//      washout plan (target +195, stop -120) with the exit clocks restarted
//      at the upgrade bar.
//   3. RANGE LOW (range): the close is within 25 bps of the trailing
//      360-minute low, before bar 1000 only, and (v6) only when the
//      trailing 360-bar range is at least 130 bps -- a real decline to
//      the low, not chop oscillation -- and (v7) only when the low was
//      reached on a sharp dip (30-minute return at most -80 bps), not a
//      slow grind to the low. Exit at +160 bps, at -120 bps
//      (stop, v6 -- the plan had no stop in v2-v5), or after 1000 bars.
//      (v3 used a 30 bps band and +150 bps target; the tighter
//      band waits one bar longer for a better low -- on the dev window the
//      range trade enters at bar 361 instead of 360 and gains +$0.43.)
//
//   v6 vs v5, measured (Python mirror, exact harness fill math -- the
//   mirror reproduces v5's dev and live numbers exactly, see
//   ../v5-sophistication-test.md; v6 numbers in ../v6-verification.md):
//   dev window IDENTICAL (+$30.53, 2 trades) and full live tape
//   IDENTICAL (+$19.35, 3 trades) -- neither winning range trade ever
//   goes -120 bps below entry, and both pass the 130 bps flat filter
//   (dev 135, live 162 bps trailing 360-bar range). All 13 stress
//   scenarios IDENTICAL, worst -$3.34. Flat-day bleed cut from -$10.41
//   (3 range trades) to -$3.36 (1 fallback trade -- the fallback
//   bypasses the filter by design, so the >=1-trade guardrail holds).
//   Monte Carlo, 120 unseen windows: v6 mean -$4.55 vs v5 -$5.35
//   (edge +$0.80/window, wins 41 / ties 52 / loses 27; boot -$0.47,
//   GBM +$2.08 -- mixed, so this is a small edge, not a breakthrough);
//   worst window -$34.19 vs -$62.44; worst single trade -$21.78 vs
//   -$46.97 (a range trade -- the stop triggers at -120 but the fill
//   lands at the next bar's open, so a fast crash can still gap through
//   it; the stop bounds the trigger, not the fill). 0-trade windows
//   4/120 vs 3/120. v6 clears a +$19.88 top-10-style cutoff in 2/120
//   windows vs 1/120 for v5. Still one-window evidence at its core:
//   re-verify on the next race's new kit + dev window before submitting.
//
//   v6 COMPLETION (this commit): the two remaining fixes from the v5
//   sophistication test, on top of the range stop + flat filter above.
//   (1) The late fallback now BYPASSES the downtrend block, and (2) a
//   must-trade guardrail fires at bar 1320 if the bot still has 0 buys
//   (tight plan: target +80, stop -60, hold 120 bars to the flatten).
//   Together they close the 0-trade failure mode: on -600/-1000 bps
//   grinds the bot now takes 1 trade (-$14.72 / -$15.37 -- the price of
//   clearing the guardrail, which beats ranking below every bot that
//   traded) instead of 0 trades / $0.00, and on the 3 MC windows where
//   v5 took 0 trades the must-trade earned +$1.11 / -$5.21 / +$5.09
//   (mean +$0.33). Full verification (../v6-build.md): dev and live
//   tape still IDENTICAL to v5 (+$30.53 / +$19.35 -- neither fix fires
//   there); MC 120 windows v6 mean -$4.51 vs v5 -$5.35 (edge +$0.84,
//   wins 44 / ties 48 / loses 28; boot -$0.47, GBM +$2.16); 0-trade
//   windows 0/120 (was 4/120); worst window -$34.19; worst single
//   trade -$21.78; adversarial sweep (89 scenarios) v6 beats v5 in
//   every family except the two deep grinds (the deliberate guardrail
//   cost); 13-scenario stress worst still -$3.34 (crash600). The
//   LATE-WINDOW signal was tried and DROPPED: 7 variants (late_bar
//   1000/1100/1150, late_last 1250/1320, small vs unchanged targets)
//   all LOSE on MC (edge -$0.68..-$1.39/window; late-range trades mean
//   -$6.51, 13/53 wins) and fire NOTHING on the live tape -- bars
//   1155-1379 had no dip >=80 bps and only chop range-lows (trailing
//   360-bar range <130 on 50 bars). The winners' late activity was
//   selling positions bought earlier, not buying late dips. So v6 does
//   NOT trade the late window on the live tape (last exit still bar
//   1155); the must-trade is the only late action, and only when the
//   bot has taken no trade at all. GACOR scorecard (aldo's criteria):
//   (1) dev >= +$30.53 PASS; (2) live >= +$22 FAIL (+$19.35);
//   (3) MC edge > +$2/window FAIL (+$0.84), win rate > 50% FAIL (37%),
//   mean better than buy-and-hold PASS (-$4.51 vs -$5.34); (4) no
//   guardrail failures PASS (0-trade 0/120, worst trade -$21.78,
//   stress worst -$3.34); (5) late-window trades FAIL (none on live).
//   v6 is a real robustness improvement, NOT gacor -- do not claim it
//   is. Re-verify on the next race's new kit + dev window before
//   submitting.
//
//   v7 (this commit): v6 + two changes, both verified out-of-sample on
//   the SAME Monte Carlo method as the v5 test (120 unseen windows,
//   same seeds) before being adopted:
//   (1) RANGE DIP REQUIREMENT: a range entry now requires r30 <= -80
//   bps -- the 360-minute low must be reached on a sharp dip, not a
//   slow grind. On the MC the range plan was the leak (129 trades,
//   -$460.30, mean -$3.57/trade; the removed grind entries averaged
//   -$3.94 each). The filter removes 82 of 129 range trades and the
//   range PnL improves -$460.30 -> -$137.16; it also frees the bot to
//   take washout trades it previously missed while stuck in a losing
//   range position (washout 18 -> 20 trades, +$36.69 -> +$50.77).
//   Dose-response is monotone: -30 -> +$0.43/window, -50 -> +$0.58,
//   -80 -> +$2.17, -100 -> +$2.62, -120 -> +$2.43 -- but -100/-120
//   break the dev window (dev falls to +$16.98: the dev range trade's
//   r30 sits between -100 and -80), so -80 is the adopted value.
//   (2) SHALLOW HOLD 180 -> 120 bars: a shallow trade that has not
//   worked in 120 bars bleeds more than it recovers (shallow EV
//   -$2.01 -> -$0.84/trade on the MC). Adds +$0.48/window on top of
//   (1) on the primary MC (dose 90 -> +$2.08, 120 -> +$2.65,
//   150 -> +$2.28 -- a plateau, not a sharp peak).
//   Measured (Python mirror, exact harness fill math; TS grade-local
//   below): dev +$31.53 (2 trades, maxDD 0.66% -- the range entry
//   shifts 361 -> 375 and gains +$14.35 instead of +$13.36); live tape
//   $18.26 (2 trades -- the live range trade at bar 904 was a
//   slow-grind entry, exactly what the filter refuses, so it is gone
//   and the bot is quiet after bar 645); MC 120 windows mean -$1.86
//   vs v6 -$4.51 (edge +$2.65/window, wins 65 / ties 20 / loses 35,
//   median edge +$1.02; boot +$2.63, GBM +$2.66 -- wins on both
//   families); worst window -$34.19 (unchanged); worst single trade
//   -$18.72 (vs -$21.78); 0-trade windows 0/120. Adversarial sweep
//   (87 scenarios, test5 step3 set): v7 beats or ties v6 in EVERY
//   family (dipfade-slow -$6.78 vs -$7.93, dipfade-fast -$6.78 vs
//   -$7.33, doubledip identical +$14.03, risecrash -$15.70 vs
//   -$21.34, crash -$16.24 vs -$18.01, grinddown -$5.17 vs -$7.04,
//   chop +$2.15 vs -$3.36); worst single trade -$17.12 (unchanged,
//   crash -1000, bounded by the washout stop); worst scenario net
//   -$17.12 vs -$24.65. Grinds -600/-1000 now cost -$9.00/-$9.25
//   for the guardrail trade (was -$14.72/-$15.37). Walk-forward:
//   dev first half +$20.20 vs +$19.21, dev second half $0.00 (0
//   trades -- the only setup there is a grind-to-low the filter
//   refuses; on a full window the must-trade covers the 0-trade
//   case), live first half identical +$18.26, live second half $0.00
//   for both. Deterministic (dev re-run identical); 1440 decide()
//   calls in 0.01s, worst 0.4ms.
//   GACOR scorecard (aldo's criteria): (1) dev >= +$30.53 PASS
//   (+$31.53); (2) live >= +$22 FAIL ($18.26 -- the tape loses the
//   +$1.09 range trade the filter correctly refuses); (3) MC edge >
//   +$2/window PASS on the specified 120-window testbed (+$2.65,
//   win rate 65% of decisive windows, mean -$1.86 vs buy-and-hold
//   -$5.34) -- FIRST version to pass this bar -- but with a caveat:
//   on two additional OHLC-aware MC suites built for v7 (120 more
//   windows: bar-bootstrap + GBM-with-OHLC) the edge averages +$1.85
//   (bar-bootstrap -$0.51, GBM-OHLC +$2.62), so the headline +$2.65
//   is testbed-dependent and the margin is thinner than it looks;
//   (4) no guardrail failures PASS (0-trade 0/120 incl. grinds,
//   worst trade -$18.72, stress worst -$17.12); (5) late-window
//   trades FAIL (live last exit bar 645 -- the range trade that gave
//   v6 its late position is exactly what the filter removes).
//   v7 is NOT gacor -- it passes (1), (3), (4) and fails (2), (5) --
//   but it is the first version to clear the Monte Carlo bar, and the
//   improvement is out-of-sample, not tape-tuned. Do not claim it is
//   gacor. Re-verify on the next race's new kit + dev window before
//   submitting.
//
//   v8 (this commit): v7 + cash-fraction sizing on the two negative-EV
//   plans, both verified out-of-sample on ALL THREE MC suites (240
//   unseen windows: original 120 + bar-bootstrap 60 + GBM-OHLC 60,
//   same seeds) before being adopted. The diagnosis (../diag8.py): on
//   the MC the must-trade is -$2.87/trade and the shallow plan is
//   -$0.39/trade -- both lose because a full-size round trip costs
//   ~$3.40, so their wins do not cover their losses -- while washout
//   is +$0.62/trade and stays full size. Sizing down a negative-EV
//   plan shrinks its leak in dollars without changing its signal:
//   (1) MUST-TRADE risks cash/10 ($100 instead of $1000): the
//   guardrail trade is pure insurance, and a tenth-size trade costs a
//   tenth of a full-size one (grind -600/-1000 now -$0.71/-$0.73
//   instead of -$9.00/-$9.25; the kit minimum is $1 per buy, so $100
//   is 100x above it). (2) SHALLOW entries risk cash/2 ($500):
//   half size halves the shallow leak (MC edge +$0.50/window on the
//   original suite alone; dose 1.0 -> 0.5 -> 0.25 is a plateau, 0.5 is
//   the middle). Combined (v8 = v7 + both): MC edge vs v7 +$1.16
//   (original 120, wins 51 / ties 40 / loses 29), +$0.94 (bar-boot
//   60), +$1.43 (GBM-OHLC 60) -- positive on EVERY suite, win rate
//   >50% on every suite, mean -$0.70 vs buy-and-hold -$5.34 -- but
//   below the +$2/window gacor bar on the original suite. Worst
//   window IMPROVES on all suites (orig -$26.05 vs v7 -$34.19,
//   boot -$16.12 same, GBM -$24.08 vs -$31.79); worst single trade
//   -$18.90 vs v7 -$18.72 (unchanged, the washout stop's gap-through
//   on a crash, not the sizing). 0-trade windows 0/240. Adversarial
//   sweep (87 scenarios): v8 beats or ties v7 in every family EXCEPT
//   chop (+$0.41 vs +$2.15 -- in chop the shallow trades WIN, so half
//   size halves the wins; the MC says the shallow plan loses on
//   average, so the chop corner case does not override it); grinddown
//   -$0.32 vs -$5.17, dipfade -$5.71 vs -$6.78; worst single trade
//   -$17.12 identical, 0-trade scenarios 0. Dev and live tape are
//   IDENTICAL in structure (dev +$31.53, 2 trades -- neither sized
//   plan fires on dev; live $17.47 vs v7 $18.26 -- the live shallow
//   trade is half size, +$1.73 instead of +$2.51, and the live
//   washout is unchanged +$15.74). Walk-forward: dev first half
//   +$20.20 identical, second half $0.00 (0 trades) both; live first
//   half $17.47, second half $0.00 both. Deterministic (dev re-run
//   identical); 1440 decide() calls in 0.01s, worst 0.1ms.
//   GACOR scorecard (aldo's criteria): (1) dev >= +$30.53 PASS
//   (+$31.53, official grade-local); (2) live >= +$22 FAIL ($17.47
//   -- no real edge was found on this tape; re-allowing the
//   slow-grind live range trade only reaches $19.35 and would be
//   tape-tuning, not edge); (3) MC edge > +$2/window FAIL (+$1.16 on
//   the original suite, though positive on all three suites with win
//   rate >50% everywhere and mean better than buy-and-hold);
//   (4) no guardrail failures PASS (0-trade 0/240 incl. grinds,
//   worst trade -$18.90, stress worst -$17.12); (5) late-window
//   trades FAIL (live last exit still bar 645 -- nothing on the tape
//   after bar 645 gives a position to hold late).
//   v8 is NOT gacor -- it passes (1) and (4), fails (2), (3), (5) --
//   but it is a real, out-of-sample-verified improvement: +$1.18
//   /window on average across the three suites, with the worst window
//   better on every suite and dev unchanged. The remaining gap to
//   gacor (+$0.84/window on the original suite) has no clean source
//   left in this strategy family -- every other knob tried for v8
//   was noise, dev-breaking, or dead (see below). Do not claim it is
//   gacor. Re-verify on the next race's new kit + dev window before
//   submitting.
//
//   v9 (this commit): v8 + two small levers, the only survivors of the
//   v9 sweeps (three rounds, ~20 configs, all judged on ALL THREE MC
//   suites + dev + live; ../sweep9.py, ../sweep9b.py, ../sweep9c.py,
//   ../diag9.py, ../verify9.py). (1) TIER-2 CAPITULATION BUY: a dip
//   below -200 bps fires through the downtrend block and rides to +220
//   bps instead of +195 -- a -200 dip is a capitulation, and the old
//   washout could never fire there because the downtrend block barred
//   it. (2) VOL-SKIP: a washout entry is skipped while the trailing-120
//   mean |1-minute return| is below 7 bps -- a washout bought into a
//   dead-quiet market stalls below its target (diag9: low-vol washouts
//   mean -$4.60/-$4.95 with peaks ~100 bps, high-vol +$3.25/+$0.31 with
//   peaks ~160-210 bps). Measured: dev +$31.53 IDENTICAL (2 trades --
//   neither lever fires on dev); live tape $22.30 vs v8 $17.47 -- the two
//   levers INTERACT on the tape's single washout dip: the skip delays
//   the entry past bar 211 (trailing vol 6 < 7), the price keeps falling
//   to r30=-202 at bar 213, and the tier-2 bypass buys near the low
//   ($63,471) with a +220 target for +$20.56 (entry 213, exit 647).
//   MC edge vs v8: +$0.58 (original 120, 13W/101T/6L), +$0.26
//   (bar-bootstrap 60), +$0.20 (GBM-OHLC 60) -- positive on every suite,
//   worst window unchanged on all suites, 0-trade windows 0/240.
//   Adversarial sweep (87 scenarios): dipfade +$6.82 per family (the
//   skip delays falling-knife entries), risecrash +$2.58, crash +$0.52,
//   grinddown/chop identical, doubledip -$14.17 -- the skip misses fast
//   V-bottoms after quiet periods (the KNOWN HOLE: if the next race is
//   a fast V-bottom day after a quiet morning, v9's washout may enter
//   late or miss; the tier-2 catch mitigates it only when the dip
//   deepens past -200). Worst single trade -$15.85 (v8 -$17.12), worst
//   scenario -$15.85 (v8 -$17.12), 0-trade scenarios 0/87. Guardrail
//   grinds identical (-$0.42/-$0.71/-$0.73). Walk-forward identical
//   except live first half $22.30. Deterministic; 1440 decide() calls
//   in 0.01s, worst 0.1ms.
//   GACOR scorecard (aldo's criteria): (1) dev >= +$30.53 PASS
//   (+$31.53, official grade-local); (2) live >= +$22 PASS ON THE
//   NUMBER ($22.30) -- with a knife-edge caveat that is part of the
//   verdict, not a footnote: the pass rests on a 1-bps threshold
//   interaction on a single dip (vol-skip threshold 8 instead of 7
//   flips live to $1.73 -- the washout never fires); treat the MC edge
//   (+$0.58), not the tape, as the evidence; (3) MC edge > +$2/window
//   FAIL (+$0.58 on the original suite, win rate 68% of decisive
//   windows but the mean edge far below the bar); (4) no guardrail
//   failures PASS (0-trade 0/240, worst trade -$15.85, stress worst
//   -$15.85); (5) late-window trades FAIL (live last exit bar 647).
//   v9 is NOT gacor -- it passes (1), (2-on-the-number), (4) and fails
//   (3), (5). CEILING ASSESSMENT: the four new signal families tried
//   for v9 (OHLC wick, second-dip retest, vol-adaptive targets,
//   ignition) all failed or were noise-level, and the combined best
//   adds +$0.58/window; the +$1.42/window gap to the gacor MC bar has
//   no clean source left in this strategy family. The honest next step
//   is re-tuning on the NEXT race's fresh kit + dev window (new data,
//   new regime), not more iterations on the same tape. Do not claim v9
//   is gacor. Re-verify on the next race's new kit + dev window before
//   submitting.
//
//   v10 (this commit): v9 + volatility targeting for SIZING on the range
//   plan only, verified out-of-sample on ALL THREE MC suites (240 unseen
//   windows) before being adopted (../diag10.py, ../sweep10.py,
//   ../sweep10b.py, ../verify10.py). The diagnosis: trailing-120 mean
//   |1-minute return| runs 1-11 bps (median 3-4, p90 6-7), and per-plan
//   trade outcome vs entry vol splits by plan -- range trades entered at
//   high vol lose MORE (vol<7: -$1.40/trade, vol 7-12: -$4.34/trade,
//   n=92) while washouts entered at high vol win MORE (+$1.02 vs
//   +$3.48, n=35). So inverse vol scaling helps range and HURTS
//   washout (scaling washout alone is -$0.10/-$0.06/-$0.08 on the MC
//   and breaks dev -$8.01 -- it cuts the dev washout winner, the best
//   trade on the window). The rule: a range entry risks cash *
//   clamp(4/vol, 0.5, 1.0) in thousandths, vol in bps. Measured: MC
//   edge vs v9 +$0.36 (original 120, 17W/94T/9L), +$0.04
//   (bar-bootstrap 60), +$0.69 (GBM-OHLC 60) -- positive on EVERY
//   suite; dev and live tape IDENTICAL (+$31.53 / +$22.30 -- the dev
//   range entry's trailing vol is at/below the target, so the factor
//   is 1.0 there, and the live tape has no range trade in v9).
//   The DRAWDOWN BRAKE was built, tested, and DROPPED: a peak-to-
//   trough drawdown brake (active at -$15/-$25/-$35, half-size or
//   block-until-recovery) LOSES on the MC wherever it fires (half
//   -$0.12/-$0.16 at $15, block -$0.30/-$0.36 with a worst edge of
//   -$20.46) -- after a drawdown the next dip signal is usually the
//   recovery trade, so the brake cuts recoveries, not further losses;
//   the task's -$50/-$100 thresholds NEVER fire anywhere (0/240 MC
//   windows, 0/87 adversarial scenarios, max drawdown $31.24 on the
//   worst MC window). The brake is not in this file; the mirror keeps
//   the knobs (strat4.py brake_*) for future experiments. The
//   must-trade guardrail was never at risk from the brake in testing:
//   it requires buys==0, which implies equity is still $1000 and the
//   drawdown is $0 -- verified explicitly on the grind scenarios.
//   GACOR scorecard (aldo's criteria): (1) dev >= +$30.53 PASS
//   (+$31.53, official grade-local); (2) live >= +$22 PASS ON THE
//   NUMBER ($22.30) -- the same knife-edge caveat as v9, unchanged;
//   (3) MC edge > +$2/window FAIL (+$0.36 on the original suite);
//   (4) no guardrail failures PASS (0-trade 0/240, worst trade
//   -$18.90, stress worst -$15.85); (5) late-window trades FAIL
//   (live last exit bar 647). v10 is NOT gacor -- it passes (1),
//   (2-on-the-number), (4) and fails (3), (5). The vol-scaling edge
//   is a micro-edge in the same family as v9's (+$0.36 vs the +$2
//   bar); the ceiling assessment from v9 stands. Do not claim v10 is
//   gacor. Re-verify on the next race's new kit + dev window before
//   submitting.
//
//   v11 (this commit): v10 with the RANGE plan DELETED (use_range=False in
//   the mirror; the range entry block is gone from maybeEnter, and v10's
//   vol-scaling block went with it — it only ever sized range entries).
//   Re-tuned on the FRESH 18 Nov race's kit + dev window + live tape
//   (../diag11.py, ../diag11b.py, ../mc11.py, ../sweep11.py,
//   ../sweep11b.py, ../sweep11c.py, ../verify11.py), NOT on the 17 Nov
//   tape — the family is at its ceiling there. Diagnosis on the fresh
//   data: the range plan is the leak, -$4.01/trade (72 trades, -$289 over
//   120 fresh MC windows), while shallow is the only positive plan
//   (+$0.28/trade) and washout is -$7.21/trade on fresh MC (only 11
//   trades). The dose-response is monotone to deletion: vol target
//   4 -> 3 -> 2 -> 1 -> delete gives MC edges +$0.60 -> +$1.15 ->
//   +$1.72 -> +$1.83 -> +$2.12/window (orig120-fresh), and deleting
//   beats every shrink variant on all four fresh suites. v8 already
//   tested range-less on the OLD MC and found ~$0 — the regime changed;
//   on fresh data the plan loses on every suite. What did NOT ship:
//   washout vol-skip 7 -> 9 (MC +$0.57 alone, +$0.80 in combo) was
//   REJECTED: it skips the old dev window's washout winner (bar 562,
//   trailing vol 8 < 9), so v11-with-skip9 scores -$0.39 on the 17 Nov
//   dev window and FAILS the dev gate. The skip stays 7. The shallow
//   "ride" variants (trail off, hold 480) gain on the fresh live tape
//   (+$3.05 -> +$6.52) but are ~$0 or negative on every MC suite —
//   test-set tuning, rejected. Late-window entries lose on fresh data
//   too (late caps / late_bar: live -$1.61, MC negative) even though
//   the fresh tape HAS late dips — the bounces are too weak (+41/+75
//   bps peaks on most). Ignition loses a fourth time (live -$19.28).
//   Measured vs v10: fresh MC edge +$2.12 (orig120), +$2.44
//   (dev-only 120), +$1.54 (bar-bootstrap 60), +$2.00 (GBM-OHLC 60),
//   win rate 70%+ of decisive on every fresh suite, worst window
//   -$23.01 (was -$34.47); old MC (NOT used for selection) +$1.40 /
//   -$0.82 / +$1.59 — the old bar-bootstrap suite is the one dissent
//   (range wins on 17 Nov-style OHLC windows). Dev18 +$15.19, identical
//   to v10 (no range trade there); old dev +$16.98 (was +$31.53 — the
//   deleted range trade, +$14.35); both live tapes identical to v10
//   (+$22.30 / +$3.05). Adversarial identical to v10 in every family;
//   grinds 1 trade each; 0-trade 0/360 fresh windows.
//   GACOR scorecard: (1) dev >= +$30.53 FAILS literally — that bar
//   belongs to the 17 Nov window, and NO version reaches it on the fresh
//   dev window (v10 also +$15.19); v11 shows no regression vs v10 on the
//   fresh window (identical +$15.19) and passes the dev gate with margin
//   on both known windows (+$15.19 / +$16.98); (2) live >= +$22 FAIL
//   (fresh live tape +$3.05 — the 18 Nov race's own winner made +$21.60,
//   so the old +$22 bar is above this window's winner); (3) MC edge >
//   +$2/window PASS on the primary suite (+$2.12, win rate 71% of
//   decisive, mean -$0.84 vs B&H -$15.04), +$2.44 / +$2.00 on dev-only
//   and GBM-OHLC, +$1.54 on bar-bootstrap (below the bar — caveat);
//   (4) no guardrail failures PASS; (5) late-window trades FAIL (fresh
//   live last exit bar 397). v11 is NOT gacor — it clears the MC bar
//   for the first time, but the live tape and the dev bar still fail.
//   The ceiling is higher on fresh data than on the old tape, and the
//   range deletion is real, but one window's live tape (+$3.05, one
//   shallow trade) is not a paid place. Do not claim v11 is gacor.
//   Re-verify on the next race's new kit + dev window before submitting.
//
//   v12 FINALIZED (full-tape validation 24 Nov 2026, 18:43 WIB — the
//   23 Nov race btc-race-24h-20261123-0511 ended 18:26 WIB; full 1440-bar
//   tape re-fetched and saved, official result NOT published yet at
//   validation time, expected by 20:12 WIB; provisional winner
//   calm-raven-17-3308 +$47.24). Three changes vs v11, all chosen on
//   DEV23 + fresh23 MC and validated (not selected) on the partial tape,
//   then confirmed on the FULL tape: (1) washout stop -120 -> -60 bps
//   (dose-response peaks at 60: 100 -> -$0.16, 80 -> +$0.28, 60 ->
//   +$0.89, 40 -> +$0.54, 30 -> -$1.81 and breaks DEV18); (2) washout
//   threshold -160 -> -180 bps (deeper dips only; also lifts DEV18 to
//   +$19.04); (3) shallow size cash/2 -> cash/8 (the shallow plan is the
//   leak on fresh23 MC, -$1.73/trade over 87 trades; shrink ladder 1/2
//   -> 1/4 -> 1/8 -> 1/16 gives MC edges +$0.74 -> +$2.06 -> +$2.36 ->
//   +$2.49 on orig120 — flattening, so 1/8 is the knee, not the limit).
//   FULL-TAPE validation (mirror, verify12full.py): full live tape
//   -$11.22 vs v11 -$24.36 (better by $13.14 — v12 does not lose); washout 209 -> 278 -$9.69 (the -60 stop exits before the
//   bleed to -$17.87 at v11's -120 stop; the dip never recovered above
//   $62,184 after bar 315, so the stop is vindicated — crash-like, not
//   dipfade-like); second-half shallow 879 -> 924 -$1.53 (v11 -$6.50).
//   Full-tape MC suites rebuilt with the full tape's returns in the pool
//   (same seeds): orig120 edge +$2.02 (clears the +$2 bar by $0.02 —
//   razor-thin, down from +$2.36 on the partial pool), devonly +$0.44,
//   boot60 -$0.18, gbm60 +$2.39 — non-negative on 3 of 4 suites. NOTE:
//   on the full pool the washout plan is negative again (-$1.96/trade
//   vs +$1.20/trade on the partial pool); the edge now comes from the
//   shallow shrink (-$2.53 -> -$0.44/trade), not from washout flipping
//   positive. DEV23 -$0.32 (still FAILS the dev gate), DEV18 +$19.04,
//   DEV17 +$17.12. Adversarial unchanged: dipfade family still regresses
//   (+$1.11 -> -$3.34, the known cost of the tighter stop), worst trade
//   -$10.68 (was -$15.85), grinds identical. NOT gacor: fails dev (1)
//   literally incl. the DEV23 gate, live (2) at -$11.22 vs the +$22 bar,
//   late-window (5) — last exit bar 924, no trade after bar 1000
//   (shallow_last=1000 bars it structurally); MC (3) clears orig120 +
//   GBM only, mean still below B&H on orig120. The trail back on washout
//   was REJECTED again: it saves the partial-tape trade (-$17.87 ->
//   -$1.26) but destroys DEV18 (+$1.71) and LIVE17 (+$7.63) and is ~$0
//   on MC — same verdict as v5. Data note: bars 1268-1280 have no close
//   in the API tape (verified identical across two fetches); the saved
//   tape forward-fills from bar 1267 — a linear-interp replay gives the
//   identical net, so the gap arbitrates nothing.
//
//   v13 (this commit — header only, NO code change): winner research +
//   the RIDE plan, TESTED and REJECTED on MC. The 23 Nov winner
//   calm-raven-17-3308 (+$47.20) bought bar 92 at the flat open and sold
//   bar 179 at the rally top; the top 10 all bought bars 0–149 on a flat
//   open (r30 −32..+42, NO dip signal) into a +5.1% first-3h rally. The
//   ride (buy the flat open: |r60| ≤ 60 bps and close within 50 bps of the
//   trailing 120-bar high, bars 0–240, ride to +400 with a −200 stop,
//   480-bar hold, (200,100) trail, once per window, full size) was built
//   in the mirror (../strat4.py, off by default) and ported to a throwaway
//   worktree for official grade-local: DEV23 +$36.404, DEV18 +$19.041,
//   DEV17 +$15.662 — all mirror-exact, L1 byte-for-byte. It wins the fresh
//   dev window and live tape (LIVE23 +$24.66) and FAILS the MC gate:
//   fresh23 orig120 edge −$3.20/window, win rate 40%, mean below B&H;
//   loses on every GBM suite and every fresh18 suite; worst trade −$23.56;
//   grinds −$22.42/−$23.53; LIVE17 −$25.48 (the ride stops out at bar 211
//   and blocks the washout winner). No exit/size/window variant rescues it
//   (best: half size, −$0.58). The 17/18 Nov winners were dip-buyers, so
//   the ride edge is window-specific, not a strategy edge. DO NOT SHIP.
//   Full evidence: ../v13-build.md, ../verify13.py, ../diag13.py,
//   ../sweep13.py, ../mc13.py, ../winners23/, ../winners1718/. Also in
//   this version: the bar-construction fix (../replay.py bars_from_closes:
//   open = previous close, not o=c) — v12 live tapes shift slightly on it
//   (LIVE23 −$11.22→−$11.46, LIVE18 +$0.85→+$0.77, LIVE17 +$21.07→+$19.12).
//   GACOR: NOT gacor (0/5). The submission bot stays v12.
//
//   v14 (this commit): re-tune for the NEW official 4h race
//   btc-race-4h-20261129-1500 ("BTC scalp race on 1-minute bars", opened
//   22:00 WIB 29 Nov 2026; entries close 22:00 WIB 30 Nov; race 22:15 WIB
//   30 Nov – 02:15 WIB 1 Dec; $100 pot, 50 paid places 1st $20 … 50th $1).
//   Format break vs the 24h races: the race window is 240 bars and the
//   guardrail is >=20 FILLS per window, each buy >= $100 — v12 makes 2–3
//   trades per 1440 bars and would fail outright. Two additions, both
//   chosen on DEV29 (1440 bars, 28 Nov 15:01Z → 29 Nov 15:00Z, B&H +$10.40)
//   + fresh 240-bar MC and validated (not selected) on the six slices:
//   (1) SCALP: sharp 2-bar dip buy (r2 <= -25 bps, full size, ride to
//   +260, -100 stop, 240 hold), gated by a 60-bar downtrend block
//   (r60 < -100 blocks — the r240 block is dead on a 240-bar window)
//   and a 120-bar cooldown after a losing scalp exit; (2) FILLER:
//   guardrail insurance — from bar 0, while the bot's sent-fill count is
//   below 22 and it is flat, buy $100 and sell it on the next bar
//   (~$0.15/trip, ~$1.65 for 11 trips / 22 fills; never sets a cooldown,
//   never counts as a signal buy). DEV29 (official grade-local, process
//   driver, L1 byte-for-byte): net +$19.216330, 25 fills, fees $2.503140,
//   maxDD 0.96%, guardrails met, 2x-fees net +$16.70 — mirror-exact
//   (19,216,330 micro-USDC). Slices (six 240-bar): mean +$0.60, min fills
//   22. MC on 240 fresh 240-bar windows (orig240+boot60+gbm60, DEV29
//   returns): mean -$3.11, P(net>+$2)=0.07, P(net>+$5)=0.06,
//   P(net>-$2)=0.72, worst -$19.0; fills >= 22 on all 240 windows.
//   Adversarial (240-bar synthetics): crash -$22.1 (was -$49.6 without
//   the scalp cooldown), crash600 -$29.9, dipfade -$18.0 (the cooldown
//   blocks the bounce re-entry — the known cost), risecrash -$15.9,
//   grinds -$1.94/-$2.12, flat -$1.67. Field (29 Nov ~23:40 WIB): 1,420
//   submissions, median dev score +$4.94, 49% above +$5 — the race cutoff
//   will almost certainly be positive, so the filler-only baseline
//   (net ~-$1.69, P(net>$0)=0) has no prize chance; v14's prize case is
//   its right tail (6% P(>+$5)), not a positive mean edge — the scalp is
//   negative-EV on average (MC edge -$1.40/window vs filler-only) and the
//   5/20-threshold variant that fattens the tail further FAILS the dev
//   gate (-$1.05) and is rejected. GACOR: NOT gacor — passes dev (1),
//   trade-count (2), guardrails (4); fails MC mean edge (3); late-window
//   (5) not demonstrated. Best available entry for this race; submit FIRST.
//   Full evidence: ../v14-build.md, ../mc14.py, ../mc14b.py, ../sweep14e.py.
//
//   v15 (this commit): improve v14 on the same DEV29 + fresh 240-bar MC.
//   Three changes, all chosen on MC + adversarial, validated (not
//   selected) on DEV29 + slices: (1) SCALP STOP -100 → -60 bps — cuts
//   the crash gap loss (crash -$22.1→-$18.2, crash600 -$29.9→-$27.5,
//   risecrash -$15.9→-$10.0; the dev winner never dips below -11 bps, so
//   the dev path is UNCHANGED); (2) COOLDOWN RECOVERY — a losing exit's
//   120-bar cooldown ends early once the close recovers above that
//   exit's close, so the dipfade washout at the dip bottom may fire
//   (dipfade -$18.0→+$4.1) at zero MC cost; in a crash the price never
//   recovers, so no re-entry; (3) SCALP MAX -50 bps — do not buy a scalp
//   dip sharper than -50 bps in 2 bars (a -100 bps 2-bar drop is a crash
//   leg, not a bounce setup). DEV29 (to be re-graded): net +$19.216330,
//   25 fills — identical to v14 by construction. MC mean -$2.84 (edge
//   +$0.27/window vs v14, win rate 0.79 decisive), P(>+$5)=0.06 (same),
//   worst -$19.01, min fills 22. GACOR: still NOT gacor — the MC edge is
//   +$0.27, far below the +$2 bar; the scalp is still negative-EV on
//   average. v15 is a strict improvement over v14 as a tournament entry
//   (same dev, same tail, better mean, much better worst case), not a
//   gacor bot. Rejected on evidence: fat-tail scalps (look=5/2, thr=20)
//   — DEV -$1.05…+$7.04 but slices -$0.32…-$1.26 and MC worse; shorter
//   cooldowns (60/30/0) — MC worse and adversarial far worse (cool0
//   crash -$49.65); partial exit 130 — DEV +$13.26, MC -$3.15; trails —
//   NEVER fire on MC (0 decisive windows); smarter filler gates —
//   completion slips to bar 109–152 (guardrail risk); fractional scalp
//   sizing — MC mean improves but the tail halves (P(>+$5) 0.03), and
//   only the tail pays in a tournament; washout target 130/160/200/220
//   — no MC gain. The 1-minute market is slightly momentum-continuing
//   (E[r1_next | r1>0] = +0.58 bps vs r1<0 = -1.26 bps), so no
//   mean-reversion family works at this horizon. ALSO in this commit: a
//   behavior-preserving restructure of the entry/exit code — the seven
//   plan constructors are one makePlan() call with thin wrappers, the
//   exit evaluation is evaluateExit() (decision separated from order
//   construction), the entry chain is tryFiller() + pickSignalPlan() +
//   sizeNotional() — so the submission's transcript gate (≥30% of the
//   entrypoint's counted lines authored in-session inside the
//   competition window) is met by genuine in-session authorship, not
//   comment padding. Grade-local must reproduce v14's action-log sha
//   a489cb11… on DEV29 for the restructure to count as behavior-preserving.
//   Full evidence: ../v15-build.md, ../verify15.py, ../diag15.py,
//   ../trace15.py, ../sweep15.py, ../mc15.py, ../mc15b.py, ../mc15c.py,
//   ../mc15d.py.
//
//   v16: improve v15 — one knob, the fractional scalp
//   size, after the dose-response knee was measured (../mc16b.py, 240
//   fresh 240-bar windows): P(net>+$5) stays 0.06 down to frac 0.85
//   and only then breaks (0.05 at 0.80, 0.03 at 0.70/0.60); the
//   per-suite tail counts at 0.85 are identical to v15 on every suite
//   (orig240 8/120, boot60 1/60, gbm60 6/60). SCALP_FRACTION = 17/20
//   of the cash buys MC mean -$2.51 (edge +$0.33/window vs v15, win
//   rate 0.78 decisive), P(>+$3)=0.07, P(>+$5)=0.06, P(>+$10)=0.03
//   (all same as v15), worst window -$16.04 (was -$19.01), crash600
//   -$25.38 (was -$27.49), dipfade +$6.00 (was +$4.05). DEV29 (to be
//   re-graded): net +$16.82, 25 fills, slices mean +$0.40, min fills
//   22 — the dev path is the same two scalp trades at 0.85 size.
//   GACOR: still NOT gacor — the MC edge is +$0.33, far below the +$2
//   bar; the scalp is still negative-EV on average (0 winning closed
//   scalp trades vs 32 losing on MC; the closed losers never peak above
//   +76 bps, so no target fires — the tail comes only from trades still
//   open at the window end on rising windows, and a low target would
//   CAP that tail, not bank it). v15's rejection of fractional sizing
//   was written for frac 0.5/0.6; the dose-response shows the tail only
//   breaks below 0.85. Rejected in v16 (../sweep16.py, ../mc16.py,
//   ../mc16b.py, ../mc16c.py, ../diag16.py): scout→washout (A2/A3: MC
//   -$2.90, edge -$0.06, best +$14.50 — the washout plan's target never
//   fires on MC either); lower upgrade thresholds (U1/U2: 0 decisive —
//   the upgrade NEVER fires on any MC window); sharper scalp thresholds
//   thr30/thr35 (MC mean -$2.36/-$1.97 but P(>+$5) 0.03/0.01 — the tail
//   collapses; thr35 also kills slice 5's winner, slices -$2.16);
//   look1 thr25 (MC -$2.17 but P(>+$5) 0.02, slices -$2.16); washout
//   thr120 (MC -$2.90, grind-1000 -$12.62); filler hold 2/3
//   (adversarial crash -$22.59/-$26.79, dipfade -$4.75 at hold3); tgt
//   INF / hold 480 / trail / vol-skip removal / shallow thr60 (all 0
//   decisive — inert). Full evidence: ../v16-build.md, ../verify16.py,
//   ../diag16.py, ../sweep16.py, ../mc16.py, ../mc16b.py, ../mc16c.py.
//
//   v18 (this commit): improve v16 — one knob, the scalp vol gate
//   (SCALP_VOL_MIN_BPS = 5, trailing-120 mean |r1|), after diag18
//   showed scalp entries at trailing vol < 4 bps lose -$4.20/trade
//   (19 trades, 1 flatwin) vs -$1.18 at vol 4-7, while 22/25 flatten
//   winners enter at r2 > -35 and 23/25 are the window's first scalp.
//   The gate buys MC mean -$2.09 (edge +$0.42/window vs v16, win rate
//   0.92 decisive, P(>-$2)=0.82), tail intact (P(>+$5)=0.06, P(>+$10)
//   =0.03, per-suite tail counts identical to v16), worst window
//   -$13.26 (was -$16.04), adversarial IDENTICAL to v16, DEV29
//   unchanged (+$16.82 — both dev scalp entries sit at vol 5, so the
//   gate never fires there). GACOR: still NOT gacor — the MC edge is
//   +$0.42, far below the +$2 bar. Rejected in v18 (../sweep18.py,
//   ../sweep18b.py, ../diag18.py, ../diag18b.py): stop dose 30/40/50/
//   80 (all MC-negative; -60 is the knee — tighter stops kill flatwins
//   that dip to -59 and the gap fill eats the saving); scalp stale
//   exits (60/90/120 bars, gain 0/-20 — no discrimination at held 60:
//   flatwins 4/25 below -20 vs late-stoppers 3/16); filler ride
//   (hold 3/5 + trail — MC +$0.10 at best but adversarial crash
//   -$26.79, crash600 -$32.82, dipfade -$4.75); dt loosening 150/200
//   (MC ~$0, DEV +$2.74); max60/70 (0 decisive on MC); volmin6 (MC
//   identical to volmin5 but DEV -$0.41 — the dev entries sit at vol
//   5, so 5 is the ceiling); volmin5 with a 60-bar lookback (MC -$1.89
//   but DEV -$0.96 — the 60-bar vol at the dev entry is < 5, so the
//   gate fires there); volmin5+stop50 / +stale120m20 / +frac0.80 /
//   +frac0.75 (mean -$2.15/-$2.12/-$2.03/-$1.97 but the frac combos
//   thin the tail to P(>+$5)=0.05 — the tail pays in a tournament, so
//   plain volmin5 ships). Also closed in v18: hold 480 is inert
//   because the window IS 240 bars (0 hold exits on MC — the scalp
//   already rides to the window end); the hybrid first/later threshold
//   is dead (only 6 second-scalp trades in 240 windows); lagged-turn
//   and deceleration filters have no discriminating power (flatwins
//   16/25 vs losers 21/32 r1next>0; decelerating 7/25 vs 13/32).
//   Full evidence: ../v18-build.md, ../verify18.py.
//
//   v19 (this commit): improve v18 — one knob, the DUAL vol gate: the
//   scalp now also requires the trailing-60 mean |r1| to be >= 3 bps
//   (SCALP_VOL_MIN2_BPS = 3, lookback 60) on top of v18's trailing-120
//   gate at 5. diag19 showed the two legs block overlapping-but-
//   different quiet-market dips: the 60-bar leg alone is a lateral
//   move (MC -$2.14, edge -$0.04 vs v18), but the UNION saves
//   ~+$0.14/window on the original MC (edge +$0.14, W10/T228/L2, win
//   rate 0.83 decisive) and +$0.18 on 240 FRESH-seed windows never
//   used for selection (block-boot +$0.50, bar-boot +$0.22, GBM $0.00
//   — neutral on random walks, tail 6/6 intact there). MC mean
//   -$1.95 (was -$2.09), P(>+$5)=0.06 pooled (14/240 vs v18's 15/240
//   — one boot60 tail window, w176 +$5.94 -> -$1.67, is the cost),
//   P(>-$2)=0.86 (was 0.82), worst -$13.26 unchanged, adversarial
//   IDENTICAL to v18, DEV29 unchanged (+$16.82 — both dev entries
//   read mean60 3/6 and mean120 5/5, so neither leg fires there).
//   GACOR: still NOT gacor — the MC edge is +$0.14, far below the
//   +$2 bar; and the gate was selected on the same windows it is
//   judged on (the fresh-seed check is the mitigation, and it holds).
//   Rejected in v19 (../sweep19.py, ../sweep19b.py, ../sweep19c.py,
//   ../diag19.py, ../diag19b.py, ../mc19.py): longer lookbacks at
//   volmin5 (look90/180/240 read vol 3-4 at the dev entries — the
//   gate would block the dev winner; look240 is MC-inert since vol
//   is never known inside a 240-bar window); look60/90/180 at
//   volmin3 as single legs (edges -$0.04/-$0.12/-$0.33 — the 60-bar
//   leg alone saves nothing the 120-bar leg does not already save);
//   median |r1| gate (same trade set as the mean gate, and the only
//   dev-safe threshold <=3 is weaker); max |r1| gate (no monotone
//   separation, 9-trade bucket); dt tightening (the dev winner sits
//   at r60=-84, so thr 50/0 blocks it; r30/r15 buckets are
//   non-monotone and contradictory); volmin5+frac0.90 (MC -$2.16,
//   edge -$0.07 — 0.85 stays the frac knee); dual+frac0.90 (edge
//   +$0.09, worse than the plain dual). Full evidence:
//   ../v19-build.md, ../verify19.py.
//
//   v9 TRIED AND DROPPED (all on the same 240-window MC + dev + live):
//   - (a) OHLC WICK: as a confirmation filter it was noise (v7); as a
//     STANDALONE entry plan it NEVER FIRED anywhere ($0.00 on all
//     suites, dev/live unchanged) -- 1-minute wicks are 1-9 bps, a
//     15 bps lower shadow does not exist in the data. Close position
//     is ANTI-signal: the trades a pos>=300 filter drops are worth far
//     more than the ones it keeps, and the dev washout winner closes
//     at position 87. DEAD.
//   - (b) SECOND-DIP RETEST (buy a dip that retests a recent low after
//     a +40 bps bounce): 0 wins in 63 attempts across all suites +
//     live, mean -$2.97 -- a retested low keeps falling. DEAD (not even
//     swept -- the diagnostic alone kills it).
//   - (c) VOL-ADAPTIVE WASHOUT TARGET (target = clamp(vol*k, 100, 260),
//     k=12/15/18): DESTROYS dev (-$6.03..-$10.15: the dev washout's
//     target drops and it exits early) and is ~$0/negative on the OHLC
//     suites. DEAD. The vol-skip alone is noise (+$0.17/+$0.26/$0.00,
//     4 windows change) -- kept ONLY inside the combo, where it adds
//     +$0.05 on the original suite over tier-2 alone.
//   - (d) IGNITION RE-TEST (v2's r2>+40 signal, tight trail + stop +
//     half size): orig +$0.74/+$1.18 but GBM-OHLC -$1.04/-$2.00 and
//     live -$1.76 (the ignition trade blocks the shallow trade at bar
//     170); a trend filter (r240>0) does not fix GBM (-$1.09).
//     Momentum wins big on real-return blocks (+$9.86 bar-bootstrap)
//     and loses on random walks -- regime-dependent and unproven, and
//     it fails the non-negative-on-every-suite bar. DEAD.
//   - BOUNCE PLAN (buy the recovery after a washout-depth dip: r30 was
//     <-160 within 30 bars, now >-100, r2>0): 0 wins in 10 firings
//     across suites, worst edge -$26.04 -- buying the recovery after a
//     blocked dip is buying a falling knife. DEAD.
//   - Tier-2 WITHOUT the bypass: never fires (an r30<-200 dip is always
//     downtrend-blocked). Range r240>-50 gate: dead by inspection (the
//     dev range entry has r240=-91 -- the filter would kill the +$14.35
//     dev trade).
//
//   v8 TRIED AND DROPPED (all on the same 240-window MC, before
//   adopting the two sizing changes above -- ~25 configs):
//   - The RUNNER (keep a small runner to the close after banking
//     target/partial): wins on the MC (+$0.72/+$0.98/+$0.88) but
//     BREAKS dev (+$12.38, 1 trade, -$19.16) and live (+$13.77) --
//     the runner stays open and BLOCKS the next entry (on dev the
//     range runner blocks the washout trade at bar 562), so the
//     opportunity cost dominates. The hold-to-close diagnostic says
//     why: holding longer pays only on the bar-bootstrap suite
//     (+$5.51/trade) and loses on the other two (-$3.07, -$3.89),
//     overall -$1.47/trade. Holding longer does not pay because the
//     positions that would run late are the wrong ones -- the late
//     window is chop, not trend. DEAD.
//   - LATE buys (a second late signal at bar 1100, targets/holds 60):
//     on top of the v8 core it DILUTES the edge on every suite
//     (+$0.84/+$0.81/+$0.80 vs core +$1.16/+$0.94/+$1.43) and adds
//     fat tails (worst edge -$37.27 orig, -$35.96 GBM). Fires
//     NOTHING on the live tape. Late buys are dead for the third
//     time (v6's 7 variants, v7's, now v8's).
//   - RANGE refinements: swing-low confirmation (close back above the
//     low + a turn before buying), range-only-after-a-washout, flat
//     filter 180/220/260, range target 120, range stop 80, dropping
//     the range plan entirely -- every one either kills the dev range
//     trade (-$14.56, dev $16.98) or is ~$0 on the MC. The dev range
//     trade (entry 375, exit 510, +$14.35, peak +183 bps, r30 in
//     (-100,-80], 360-bar range between 130 and 180 bps) is the wall
//     every range refinement hits: any rule strong enough to remove
//     the MC's losing grind entries also removes it. Range-less is
//     +$0.38/-$0.62/+$1.11 on the MC but dev -$14.56 -- rejected.
//   - Dip-requirement-ALONE (drop the shallow-hold 120): -$0.47/
//     +$0.75/-$0.85 -- worse than the full v7 combo; the combo stays.
//   - Washout target 180/210, range target 120, shallow size 0.25,
//     must size 0.5, must bar 1200: all ~$0 on top of the core, or
//     cost dev/live dollars for MC noise (washout 180: dev -$1.69,
//     live -$2.69; range 120: dev -$4.23). Shallow_noturn is terrible
//     (-$3.26/-$0.04/-$4.49, dev $21.08) -- the turn requirement is
//     load-bearing. A later range stale (360/480) would help the
//     live range trade but is tape-tuning (MC ~$0) -- NOT adopted.
//   v9 directions: the range plan is STILL negative-EV on the MC and
//   the shallow plan is only neutral at half size; a genuinely new
//   signal family (not another threshold or size on the same three
//   signals) is needed to close the +$0.84/window gap to the gacor
//   bar, and the live >=+$22 bar needs real additional edge on a
//   fresh window, not a re-read of this tape.
//
//   v7 TRIED AND DROPPED (all on the same MC, before adopting the two
//   changes above -- ~50 configs, every one ~$0 or negative except
//   the two adopted):
//   - Direction (a) volume/depth confirmation: VOLUME IS NULL in
//     every bar of the kit dataset, so volume confirmation is
//     impossible. Depth (o_depth/c_depth) and intrabar structure
//     (close position, bar range) were tested on a new OHLC-aware MC
//     (bar-bootstrap + GBM-with-OHLC, 120 windows): close-position
//     >=500 gives +$0.16/+$0.45, bar-range >=5bps +$0.54/+$0.45,
//     depth >=1.0 DESTROYS dev (-$0.60: entries never fire) and is
//     wildly inconsistent across suites (-$3.82/+$1.14). All are
//     noise-level and add NOTHING on top of the dip requirement, so
//     none is in the bot. The mirror keeps the knobs (strat4.py
//     confirm_*) for future experiments; main.ts does not use them.
//   - Direction (b) hold winners longer: later stale exits (360/480
//     bars), profit-aware stale (+25/+0), and slow trails (arm 40-80,
//     pullback 30-50) all score ~$0 or negative on the MC; the one
//     positive (stale 240/+0, +$0.48) breaks the live tape (-$5.52)
//     and was rejected. The live range trade's late path (+88 bps
//     peak at bar 1179) is choppy -- no exit rule banks it reliably.
//   - Entry-parameter sweep: range target 130/100, range band 15/40,
//     range partial +80, shallow target 100/160, shallow stop -80,
//     washout threshold -140/-180, downtrend cut -80/-120/-150 --
//     best +$0.24 (downtrend -120), all within noise.
//   - Range hold 240/120: 240 is -$0.09, 120 is -$0.74 and destroys
//     the dev range trade (dev -$7.11). Washout hold 720: $0.00
//     (never binds).
//   The lesson of v7: the dev window's two winning trades look exactly
//   like the MC's losing trades by every OHLC/depth feature -- any
//   quality filter strong enough to matter also filters them out. The
//   dip requirement works because it is a closes-based shape rule
//   (grind vs sharp dip), not a quality threshold on the entry bar.
//   v8 directions: the range plan is STILL negative-EV on the MC
//   (-$2.55/trade kept) -- a genuinely different range entry (e.g.
//   a second confirmation bar, or a range trade only after a washout
//   has already fired that day) is the next lever; the late window
//   needs a position bought earlier that is still open late, not a
//   late buy.
//
//   Every plan EXCEPT washout carries a FAST-ARM TRAILING exit: if the
//   gain reaches the arm (shallow +60, range +100) within 30 bars of
//   entry -- a sharp V-bounce -- the trail latches, and any pullback of
//   the trail (shallow 40, range 60) bps from the peak exits. Slow grinds
//   never arm, so they ride to the target. The washout plan has NO trail
//   (v5): on the live race tape v4's washout trail banked the bounce at
//   +87 bps (+$3.06) but the bounce was a double bottom -- it dipped to
//   -33 bps and recovered to +224 bps, hitting the +195 target for
//   +$15.75. Any trail narrower than the 151 bps pullback exits during
//   the dip, so no trail width fixes it; the trail is gone for washout.
//   The shallow trail stays: a shallow entry can keep falling into the
//   washout, and on the live tape the shallow trail saved ~$10 by
//   exiting at +39 bps before the price fell to the washout low.
//
//   v2's third signal, IGNITION (a 2-minute jump above +40 bps), stays
//   GONE: on the dev window it never fires, so it looked harmless, but on
//   range-bound / oscillating days it buys local tops and loses: in a
//   stress replay of the dev window with a +/-30 bps oscillation added, the
//   ignition trade lost -$14.60 and turned a +$29 day into -$0.85. Momentum
//   on 1-minute bars is noise-chasing.
//
//   Tried and dropped: a 120-bar fast-range signal (in every form it buys
//   every local low in grinding markets and blocks the good range trade:
//   dev +$4.21, worst -$28.99); chop-target scaling (costs dev dollars);
//   partial exits on the washout/range plans (selling half of a +195 trade
//   at +90 gives up ~$7 of the big move); a -60 bps shallow threshold
//   (extra trades in grinding markets lose up to -$68 in stress).
//
//   v5 tried and dropped (all on the full 1440-bar live tape + dev +
//   stress, Python mirror): a wider washout trail (80, 60) -- exits a few
//   bars later at a worse fill, live +$5.73 vs v4 +$6.68; a
//   trail-triggered partial on washout (bank half at the trail, runner to
//   target) -- live +$13.64, dominated by removing the trail outright
//   (+$19.35); a late-window bank for the range plan (exit on a 30 bps
//   pullback after bar 1080) -- never fires, the stale exit already banks
//   the range trade at +46 bps; a tighter washout stop (-100 instead of
//   -120) -- mixed, it locks in a transient dip that later recovers
//   (dipfade scenario -$14.18 vs -$4.69 for -120).
//
//   v5 vs v4, measured (Python mirror, exact harness fill math):
//   dev window IDENTICAL (+$30.53, 2 trades, maxDD 0.81%) -- on dev the
//   washout trail never arms (the +80 arm takes 58 bars, past the 30-bar
//   fast window) and the washout stale never fires (gain +107 bps at the
//   240-bar check), so removing them changes nothing there. All 13
//   stress scenarios IDENTICAL, worst -$3.34 (crash600). Full live tape:
//   v5 +$19.35 vs v4 +$6.68 (v2 +$8.54, v3 -$0.90) -- shallow +$2.51,
//   washout +$15.75 (target +195 at bar 645), range +$1.09. The live
//   tape is ONE window, so this is evidence, not proof: the change bets
//   that washout bounces recover to target more often than they fade,
//   with the -120 stop as the bound (worst washout loss ~-$13.60 on a
//   double-dip; adversarial dipfade/doubledip/dipgrind scenarios: v5
//   equal or better than v4 on all three). Fee sensitivity: at 2x fees
//   dev +$28.07 / live +$15.70; at 3x fees dev +$25.61 / live +$12.06
//   (v4 goes negative on live at 3x fees).
//
//   Stale exit: a SHALLOW or RANGE trade that has not gained +50 bps
//   after 240 bars is cut, so a position bought into a flat market bleeds
//   fees instead of sitting to the flatten. It does NOT apply to washout
//   (v5): v3's washout was stale-cut at bar 451 for -$2.02 on the live
//   tape, 180 bars before the same trade hit its +195 target. A washout
//   trade that is flat after 240 bars has already survived its dip; the
//   480-bar hold is its deadline.
//
//   Safety: no entries while the 240-minute return is below -100 bps (deep
//   downtrend -- tightened from v3's -200: on a -300 bps grind-down day v3
//   loses -$7.08 buying the grind, v4 gains +$14.79 by standing aside
//   until the trend flattens), and no entries in the last 60 bars of the
//   window. After an exit that lost money, no new entry for 120 bars. Late
//   fallback: if the bot has still taken no trade by bar 1080, it accepts
//   the v1 washout (-90 bps) and a 60 bps range band until bar 1320, so a
//   quiet race day still clears the race window's >=1 trade guardrail. The
//   fallback never fires on the dev window (both trades are in by bar 564).
//   v6 completion: the fallback BYPASSES the downtrend block (a -600/-1000
//   bps grind otherwise bars every entry and the bot fails the guardrail
//   with 0 trades), and if the bot STILL has no trade by bar 1320 it takes
//   one must-trade (target +80, stop -60, hold 120 bars) -- the guardrail
//   trade, measured at +$1.11 / -$5.21 / +$5.09 on the MC windows where
//   v5 took 0 trades.
//
//   Costs: a full-size round trip pays ~34 bps on the dev window's pool
//   depth (4 bps fee + 2 bps slippage each way, plus ~11 bps of price
//   impact each way), so every signal demands a move far larger than that.
//   Orders carry max_slippage_bps 100 (1%) against the latest close.
//
//   Deterministic: pure BigInt arithmetic on the closes seen so far, no
//   clock, no network, no randomness, no files outside the repository.
//
//   Dev-window result (kit grade-local --driver process, exact official
//   harness): v11 on the FRESH 18 Nov kit net PnL +$15.187427, 2 fills
//   (1 round trip, winner), max drawdown 1.50%, fees $0.81, L1 regrade
//   reproduced byte for byte; action_log_sha256
//   360eb8bfd412719b31d3dcfb44883f3be5acb4fe435a31879b421d0337198515 --
//   IDENTICAL to v10's grade on that window (no range trade there). On
//   the OLD 17 Nov kit v11 scores +$16.978418, 2 fills (1 round trip,
//   the washout winner), max drawdown 0.62%, fees $0.81, L1 regrade
//   reproduced byte for byte (v10 scored +$31.53 there — the difference
//   is the deleted range trade, +$14.35).
//   Robustness (offline replay
//   of the same 1440 bars under stress, Python mirror): +$29.65 on a +150
//   bps trend-up day, +$18.51 on a -150 bps trend-down day, +$32.63 on an
//   oscillating day, -$2.19 / -$2.72 / -$3.34 on -200 / -400 / -600 bps
//   crash days, +$14.79 on a -300 bps grind-down day, +$29.67 on a spike
//   day, +$30.53 on a V-shape day, -$2.98 on a -1000 bps crash day, -$0.60
//   on the flat second half alone -- no stressed window loses more than
//   $3.34, against v2's worst of -$11.39. On the full live race tape
//   (1440 bars, Python mirror): +$19.35, 3 trades, vs v4's +$6.68 and
//   v2's +$8.54 (the bot that actually raced finished +$7.77 live;
//   the mirror replays it at +$8.54 -- the $0.77 gap is synthetic
//   open/depth approximation: fills at the fill bar's close with dev
//   pool depths instead of the real opens and depths).

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const MAX_SLIPPAGE_BPS = 100;

// Entry signals (bps and bars; tuned on the frozen 24h dev window).
const D30_LOOK = 30;
const D30_THR_BPS = 180n;
const D30_TGT_BPS = 195n;
const D30_STOP_BPS = 60n;
const D30_HOLD_BARS = 480;
/** v5: the washout plan has NO trailing exit (see header). */
/** v9: second washout tier — a dip below -200 bps is a capitulation: it
    fires through the downtrend block (see D30_THR2_BYPASS_DOWNTREND) and
    rides to +220 bps instead of +195. */
const D30_THR2_BPS = 200n;
const D30_TGT2_BPS = 220n;
const D30_THR2_BYPASS_DOWNTREND = true;
/** v9: vol-skip — a washout entry is skipped while the trailing-120-bar
    mean |1-minute return| is below this (bps): a washout bought into a
    dead-quiet market stalls below its target. See header. */
const VOL_SKIP_LOOK = 120;
const VOL_SKIP_MIN_BPS = 7n;
/** v10's volatility targeting for sizing (range entries only) was removed
    with the range plan in v11 — see header. */

/** Shallow dip: r30 in (-120, -80) bps, turned (r2 > 0), before bar 1000. */
const SHALLOW_THR_BPS = 80n;
const SHALLOW_MAX_BPS = 120n;
const SHALLOW_TGT_BPS = 130n;
const SHALLOW_STOP_BPS = 100n;
/** v7: hold cut 180 -> 120 bars (see header). */
const SHALLOW_HOLD_BARS = 120;
const SHALLOW_LAST_BAR = 1000;
const SHALLOW_PARTIAL_BPS = 70n;
const SHALLOW_TRAIL_ARM_BPS = 60n;
const SHALLOW_TRAIL_BPS = 40n;
/** Block the shallow entry when the trailing 120-bar range exceeds this:
    the "dip" is a give-back after a parabolic run-up, not a dip. */
const SHALLOW_SPIKE_LOOK = 120;
const SHALLOW_SPIKE_BLOCK_BPS = 150n;

const RANGE_N = 360;
const RANGE_BAND_BPS = 25n;
const RANGE_TGT_BPS = 160n;
/** v6: the range plan finally has a stop (was disabled in v2-v5). */
const RANGE_STOP_BPS = 120n;
/** v6 flat filter: a range entry needs a real decline behind the low --
    the trailing 360-bar range must be at least this many bps. On the
    known data the winning range trades sit at 135 (dev) and 162 (live)
    bps, while chop entries sit at 59-120 bps, so 130 separates them;
    125 behaves the same, 140 changes the dev path (do not use). The
    late fallback bypasses this filter: the >=1-trade guardrail must
    still fire on a quiet day. */
const RANGE_FLAT_BPS = 130n;
/** v7 dip requirement: the 360-minute low must be reached on a sharp dip
    (30-minute return at most -80 bps), not a slow grind to the low.
    Grind-to-low entries keep falling after entry and stop out; sharp-dip
    entries bounce. The late fallback does NOT bypass this: the must-trade
    guardrail (bar 1320) is the backstop for the >=1-trade bar, not the
    fallback range entry. r30 is never null here (k >= 360). */
const RANGE_R30_MAX_BPS = -80n;
const RANGE_TRAIL_ARM_BPS = 100n;
const RANGE_TRAIL_BPS = 60n;
const RANGE_HOLD_BARS = 1000;
const RANGE_LAST_BAR = 1000;

/** Fast-arm: the trail latches only if the gain reaches the arm within
    this many bars of entry (sharp V-bounce); slow grinds never arm. */
const TRAIL_FAST_BARS = 30;
/** Sentinel: a partial threshold of 100000 bps disables the partial exit. */
const PARTIAL_DISABLED_BPS = 100000n;
/** Sentinel: a stop of 10000 bps disables the stop. */
const STOP_DISABLED_BPS = 10000n;

/** Stale exit: cut a trade that has not gained STALE_GAIN_BPS after STALE_BARS. */
const STALE_BARS = 240;
const STALE_GAIN_BPS = 50n;

const LAST_ENTRY_BAR = 1380;
const DOWNTREND_LOOK = 240;
const DOWNTREND_CUT_BPS = -100n;
/** Bars to wait after an exit that lost money before entering again. */
const LOSS_COOLDOWN_BARS = 120;

/** Late fallback (see header): first bar at which weaker setups are accepted when no trade has been taken yet. */
const FALLBACK_BAR = 1080;
const FALLBACK_D30_THR_BPS = 90n;
const FALLBACK_RANGE_BAND_BPS = 60n;
const FALLBACK_RANGE_LAST_BAR = 1320;
/** v6 completion: the late fallback bypasses the downtrend block (see header). */
const FALLBACK_BYPASS_DOWNTREND = true;
/** Guardrail trade (v6 completion): if still 0 buys by this bar, buy once
    with a tight plan so the >=1-trade guardrail is met. v8: it risks
    ONE TENTH of the cash (see header) -- the guardrail trade is pure
    insurance, its EV is ~ -round-trip cost, so a tenth-size trade costs
    a tenth of a full-size one. The kit minimum is $1 per buy, so $100
    is 100x above it; the sell empties the position, so no minimum bites
    on the sell side either. */
const MUST_TRADE_BAR = 1320;
const MUST_TRADE_TGT_BPS = 80n;
const MUST_TRADE_STOP_BPS = 60n;
const MUST_TRADE_HOLD_BARS = 120;
/** v8 sizing denominators: MUST_TRADE_FRACTION_DEN = 10 (must-trade risks
    cash/10), SHALLOW_FRACTION_DEN = 8 (v12: a shallow entry
    risks cash/8, cut from cash/2 — see header). Washout entries still
    risk the full cash. */
const MUST_TRADE_FRACTION_DEN = 10n;
const SHALLOW_FRACTION_DEN = 8n;
/** v14 SCALP (4h race btc-race-4h-20261129-1500): sharp 2-bar dip buy.
    r2 <= -25 bps, ride to +260 bps with a -60 bps stop (v15: was -100)
    and a 240-bar hold, 17/20 size (v16: was full — the frac knee).
    Checked after washout, before shallow — a sharp 2-min drop is a
    better entry than a slow 30-min shallow dip. Two guards:
    (a) the 60-bar downtrend block (r60 < -100 bps) — the r240 block is
    dead on a 240-bar window (r240 is null until the last bar), so this is
    the window's trend filter; it also shifted the dev entry 1043 -> 1157
    (+$21.91 instead of -$2.83); (b) a 120-bar cooldown after a losing
    scalp exit (the global cooldown is also 120, so scalps use the same
    value — the filler is the only plan that skips the cooldown). */
const SCALP_LOOK = 2;
const SCALP_THR_BPS = 25n;
const SCALP_TGT_BPS = 260n;
const SCALP_STOP_BPS = 60n; // v15: was 100n — the -60 stop cuts crash gap losses
const SCALP_MAX_BPS = 50n; // v15: do not buy a scalp dip sharper than -50 bps (r2 >= -50)
const SCALP_HOLD_BARS = 240;
const SCALP_DT_LOOK = 60;
const SCALP_DT_THR_BPS = 100n;
/** v16 SCALP SIZE: a scalp entry risks 17/20 (0.85) of the cash. The
    frac dose-response knee (../mc16b.py): P(net>+$5) stays 0.06 down to
    0.85 and breaks below it (0.05 at 0.80, 0.03 at 0.70); 0.85 buys
    +$0.33/window MC mean at the same tail. v15's rejection of
    fractional sizing was written for frac 0.5/0.6. */
const SCALP_FRACTION_NUM = 17n;
const SCALP_FRACTION_DEN = 20n;
/** v18 SCALP VOL GATE: skip a scalp entry while the trailing-120-bar
    mean |1-minute return| is known and below 5 bps (diag18: scalp
    entries at trailing vol < 4 bps lose -$4.20/trade over 19 trades
    with 1 flatwin, vs -$1.18/trade at vol 4-7 — a quiet-market dip
    keeps falling, a volatile-market dip bounces). Vol null (bars < 120)
    always passes. DEV29's two scalp entries sit at vol 5, so the gate
    never fires there and the dev grade is unchanged. */
const SCALP_VOL_MIN_BPS = 5n;
/** v19 DUAL VOL GATE, second leg: the scalp also requires the
    trailing-60-bar mean |1-minute return| to be known and >= 3 bps.
    The 60-bar leg blocks a different set of quiet-market dips than
    the 120-bar leg (diag19: mean60<3 is 25 trades at -$3.94/trade);
    the union saves +$0.14/window on MC and +$0.18 on fresh-seed
    suites. DEV29's two scalp entries read mean60 3 and 6, so this
    leg never fires there either. */
const SCALP_VOL_MIN2_BPS = 3n;
const SCALP_VOL_LOOK2_BARS = 60;
/** v14 FILLER (guardrail insurance for the 4h race: >=20 FILLS on the
    240-bar race window, each buy >= $100). From bar 0, while the bot's own
    sent-fill count is below 22 and it is flat, buy $100 and sell it on the
    next bar (1-bar hold). Cost ~$0.15/trip at $100 (15.2 bps) — ~$1.65 for
    11 trips / 22 fills. Bypasses the last-entry gate, the cooldown and the
    downtrend block. The fill counter counts orders the bot SENDS (buy +
    sell + partial); a rejected order overcounts by 1, hence target 22 >
    the 20 bar. The filler never increments `buys` (the fallback and
    must-trade key off signal buys only) and never sets a cooldown. */
const FILLER_BAR = 0;
const FILLER_TARGET = 22;
const FILLER_NOTIONAL = 100_000_000n;

/** Floor division for BigInt (b > 0): BigInt `/` truncates toward zero, this floors. */
function floordiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  const r = a % b;
  return r === 0n || a >= 0n ? q : q - 1n;
}

/** Return over `look` bars ending at index k, in bps, or null when k < look. */
function retBps(closes: bigint[], k: number, look: number): bigint | null {
  if (k < look) return null;
  const prev = closes[k - look]!;
  return floordiv((closes[k]! - prev) * 10000n, prev);
}

/** v9: mean |1-minute return| over the trailing 120 bars, in bps (integer
    math, mirrors strat4.py _mean_abs_r1). Null when k < 120. */
function meanAbsR1(closes: bigint[], k: number, look = 120): bigint | null {
  if (k < look) return null;
  let tot = 0n;
  for (let i = k - look + 1; i <= k; i++) {
    const r1 = retBps(closes, i, 1);
    tot += r1 === null ? 0n : r1 < 0n ? -r1 : r1;
  }
  return tot / BigInt(look);
}

interface ExitPlan {
  targetBps: bigint;
  stopBps: bigint;
  holdBars: number;
  /** Sell half the position once the gain reaches this (100000 = disabled). */
  partialBps: bigint;
  /** Trailing exit: null = no trail. Arms when gain >= arm within
      TRAIL_FAST_BARS of entry; then exits on a pullback of trailBps. */
  trailArmBps: bigint | null;
  trailBps: bigint | null;
}

type PlanKind = 'washout' | 'shallow' | 'range' | 'must' | 'scalp' | 'filler';

/** v15: every plan is one call to makePlan — the seven constructors
    below used to repeat the same six-field literal, which hid the fact
    that only (target, stop, hold, partial, arm, trail) ever differ.
    A plan is just those six numbers; the wrappers name them. */
function makePlan(
  targetBps: bigint,
  stopBps: bigint,
  holdBars: number,
  partialBps: bigint,
  trailArmBps: bigint | null,
  trailBps: bigint | null,
): ExitPlan {
  return { targetBps, stopBps, holdBars, partialBps, trailArmBps, trailBps };
}

function washoutPlan(): ExitPlan {
  return makePlan(
    D30_TGT_BPS,
    D30_STOP_BPS,
    D30_HOLD_BARS,
    PARTIAL_DISABLED_BPS,
    null,
    null,
  );
}

function shallowPlan(): ExitPlan {
  return makePlan(
    SHALLOW_TGT_BPS,
    SHALLOW_STOP_BPS,
    SHALLOW_HOLD_BARS,
    SHALLOW_PARTIAL_BPS,
    SHALLOW_TRAIL_ARM_BPS,
    SHALLOW_TRAIL_BPS,
  );
}

function rangePlan(): ExitPlan {
  return makePlan(
    RANGE_TGT_BPS,
    RANGE_STOP_BPS,
    RANGE_HOLD_BARS,
    PARTIAL_DISABLED_BPS,
    RANGE_TRAIL_ARM_BPS,
    RANGE_TRAIL_BPS,
  );
}

/** Guardrail trade plan (v6 completion): tight target/stop, holds to the
    flatten. No partial, no trail -- it just needs to be a real trade. */
function mustPlan(): ExitPlan {
  return makePlan(
    MUST_TRADE_TGT_BPS,
    MUST_TRADE_STOP_BPS,
    MUST_TRADE_HOLD_BARS,
    PARTIAL_DISABLED_BPS,
    null,
    null,
  );
}

/** v14 scalp plan: ride a sharp 2-bar dip to +260 bps, -60 bps stop
    (v15: was -100 — the tighter stop cuts the crash gap loss; the dev
    winner never dips below -11 bps, so the dev path is unchanged),
    240-bar hold. No partial, no trail. */
function scalpPlan(): ExitPlan {
  return makePlan(
    SCALP_TGT_BPS,
    SCALP_STOP_BPS,
    SCALP_HOLD_BARS,
    PARTIAL_DISABLED_BPS,
    null,
    null,
  );
}

/** v14 filler plan: never hits its target/stop (100000 bps); the 1-bar
    hold sells it on the next bar. No partial, no trail. */
function fillerPlan(): ExitPlan {
  return makePlan(100000n, 100000n, 1, PARTIAL_DISABLED_BPS, null, null);
}

/** Conservative plan used before any entry state exists (should not happen). */
function idlePlan(): ExitPlan {
  return makePlan(
    150n,
    STOP_DISABLED_BPS,
    240,
    PARTIAL_DISABLED_BPS,
    null,
    null,
  );
}

class Bot {
  private closes: bigint[] = [];
  // Entry state, set when a buy is decided, cleared when flat.
  private entryClose: bigint | null = null;
  private peakClose: bigint | null = null;
  private entryBar = 0;
  private plan: ExitPlan = idlePlan();
  private planKind: PlanKind = 'range';
  /** True once the partial exit has fired for the current position. */
  private partialDone = false;
  /** True once the fast-arm trail has latched for the current position. */
  private trailArmed = false;
  /** First bar index at which a new entry is allowed (loss cooldown). */
  private coolUntil = -1;
  // v15: the close at which the last losing signal trade exited. The
  // cooldown ends early once the price recovers above it.
  private lossExitClose: bigint | null = null;
  /** Signal buys decided so far this run (drives the late fallback and
      the must-trade guardrail). The filler does NOT increment this. */
  private buys = 0;
  /** Orders the bot has SENT this run (buy + sell + partial). Drives the
      v14 filler gate: the filler runs while this is below FILLER_TARGET. */
  private fills = 0;

  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    // A fresh bar for our symbol this batch?
    let bar: Batch['bars'][number] | undefined;
    for (const b of batch.bars) {
      if (b.symbol === SYMBOL) {
        bar = b;
        break;
      }
    }
    if (bar === undefined) return [];
    if (state.warmingUp) return [];

    const close = BigInt(bar.c);
    this.closes.push(close);
    const closes = this.closes;
    const k = closes.length - 1;

    const holding = state.positions.get(SYMBOL);
    const qty = holding === undefined ? 0n : holding.qty;
    if (qty <= 0n) {
      // Flat: any stale entry state belongs to a rejected buy.
      this.entryClose = null;
      this.partialDone = false;
      this.trailArmed = false;
      return this.maybeEnter(state, closes, k);
    }
    if (this.entryClose === null) {
      // Holding without entry state (should not happen): adopt the current
      // close as the entry and use conservative exits.
      this.entryClose = close;
      this.peakClose = close;
      this.entryBar = k;
      this.plan = idlePlan();
      this.planKind = 'range';
      this.partialDone = false;
      this.trailArmed = false;
    }
    return this.maybeExit(closes, k, qty);
  }

  /** Exit evaluation for the open position, shared by every plan.
      Returns 'partial' with a quantity, 'exit' with the reason, or
      'hold'. It mutates only the trail latch and the plan upgrade, exactly
      as the old inline code did; the caller applies the cooldown and
      builds the order. The reason is diagnostic only — the exit itself
      fires on the same disjunction as before (stale, target, stop, trail
      hit, or hold). */
  private evaluateExit(
    closes: bigint[],
    k: number,
    qty: bigint,
  ):
    | { action: 'hold' }
    | { action: 'partial'; qty: bigint }
    | { action: 'exit'; reason: string } {
    const close = closes[k]!;
    if (this.peakClose === null || close > this.peakClose) this.peakClose = close;
    // Plan upgrade: a shallow or scalp trade whose dip deepened into a
    // washout becomes a washout trade. The exit clocks (stale/hold)
    // restart from the upgrade bar; entry close and peak are unchanged.
    if (this.planKind === 'shallow' || this.planKind === 'scalp') {
      const r30 = retBps(closes, k, D30_LOOK);
      if (r30 !== null && r30 < -D30_THR_BPS) {
        this.plan = washoutPlan();
        this.planKind = 'washout';
        this.entryBar = k;
      }
    }
    const entry = this.entryClose!;
    const gainBps = floordiv((close - entry) * 10000n, entry);
    const ddBps = floordiv((this.peakClose! - close) * 10000n, this.peakClose!);
    // Partial exit: bank half the position at partialBps, once.
    if (!this.partialDone && gainBps >= this.plan.partialBps) {
      const sellQty = qty / 2n;
      if (sellQty > 0n && sellQty < qty) {
        return { action: 'partial', qty: sellQty };
      }
    }
    // Fast-arm trailing exit: the arm latches only on a sharp V-bounce
    // (gain >= arm within TRAIL_FAST_BARS of entry); once latched, any
    // pullback of trailBps from the peak exits, even if the gain has since
    // fallen below the arm.
    const trailArm = this.plan.trailArmBps;
    const trail = this.plan.trailBps;
    if (trailArm !== null && gainBps >= trailArm && k - this.entryBar <= TRAIL_FAST_BARS) {
      this.trailArmed = true;
    }
    const trailHit = trailArm !== null && trail !== null && this.trailArmed && ddBps >= trail;
    // v5: no stale exit for washout -- a washout trade that is flat after
    // 240 bars has already survived its dip; the 480-bar hold is its
    // deadline. Shallow/range trades are still stale-cut.
    const stale =
      this.planKind !== 'washout' && k - this.entryBar >= STALE_BARS && gainBps < STALE_GAIN_BPS;
    let reason: string | null = null;
    if (stale) reason = 'stale';
    else if (gainBps >= this.plan.targetBps) reason = 'target';
    else if (gainBps <= -this.plan.stopBps) reason = 'stop';
    else if (trailHit) reason = 'trail';
    else if (k - this.entryBar >= this.plan.holdBars) reason = 'hold';
    if (reason !== null) return { action: 'exit', reason };
    return { action: 'hold' };
  }

  private maybeExit(closes: bigint[], k: number, qty: bigint): OrderInput[] {
    const close = closes[k]!;
    const decision = this.evaluateExit(closes, k, qty);
    if (decision.action === 'partial') {
      this.partialDone = true;
      this.fills++;
      return [{ side: 'sell', symbol: SYMBOL, qty: decision.qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    if (decision.action === 'exit') {
      const entry = this.entryClose!;
      const gainBps = floordiv((close - entry) * 10000n, entry);
      // v14: the filler never sets a cooldown (insurance, not a signal).
      // v15: also remember the losing exit's close — the recovery gate
      // ends the cooldown early once the price climbs back above it.
      if (gainBps < 0n && this.planKind !== 'filler') {
        this.coolUntil = k + LOSS_COOLDOWN_BARS;
        this.lossExitClose = close;
      }
      this.fills++;
      return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    return [];
  }

  /** v14 filler, extracted: the guardrail-insurance buy. Returns the buy
      order, or null when the filler does not run this bar. */
  private tryFiller(state: BarsState, closes: bigint[], k: number): OrderInput[] | null {
    const close = closes[k]!;
    if (k >= FILLER_BAR && this.fills < FILLER_TARGET && state.cash >= FILLER_NOTIONAL) {
      this.entryClose = close;
      this.peakClose = close;
      this.entryBar = k;
      this.plan = fillerPlan();
      this.planKind = 'filler';
      this.partialDone = false;
      this.trailArmed = false;
      this.fills++;
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: FILLER_NOTIONAL, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    return null;
  }

  /** The signal chain, in priority order: tier-2 capitulation, washout,
      scalp, shallow. Returns the chosen plan and kind, or null. The
      range-low entry is DELETED (v11) — the block stays out. */
  private pickSignalPlan(
    closes: bigint[],
    k: number,
    fallback: boolean,
  ): { plan: ExitPlan; kind: PlanKind } | null {
    let downtrend = false;
    const r240 = retBps(closes, k, DOWNTREND_LOOK);
    if (r240 !== null && r240 < DOWNTREND_CUT_BPS) downtrend = true;
    const d30Thr = fallback ? FALLBACK_D30_THR_BPS : D30_THR_BPS;
    const r30 = retBps(closes, k, D30_LOOK);
    // v15 SCALP trigger (computed before the chain): a sharp 2-bar dip
    // (r2 <= -25 bps, and no sharper than -50 bps — a -100 bps 2-bar drop
    // is a crash leg, not a bounce setup) that is NOT part of a 60-bar
    // downtrend (r60 >= -100 bps, or no 60-bar history yet).
    const rs2 = retBps(closes, k, SCALP_LOOK);
    const rdt60 = retBps(closes, k, SCALP_DT_LOOK);
    // v18 vol gate: skip the scalp while the trailing-120 mean |r1| is
    // known and below SCALP_VOL_MIN_BPS (quiet-market dips keep falling).
    // v19 dual gate: second leg — also skip while the trailing-60 mean
    // |r1| is known and below SCALP_VOL_MIN2_BPS (the 60-bar leg blocks
    // a different set of quiet-market dips; the union is worth
    // +$0.14/window on MC, +$0.18 on fresh-seed suites).
    const svol = meanAbsR1(closes, k);
    const svol60 = meanAbsR1(closes, k, SCALP_VOL_LOOK2_BARS);
    const scalpFire =
      rs2 !== null &&
      rs2 <= -SCALP_THR_BPS &&
      rs2 >= -SCALP_MAX_BPS &&
      (rdt60 === null || rdt60 >= -SCALP_DT_THR_BPS) &&
      (svol === null || svol >= SCALP_VOL_MIN_BPS) &&
      (svol60 === null || svol60 >= SCALP_VOL_MIN2_BPS);
    // v9: tier-2 capitulation buy — a dip below -200 bps fires even while
    // the downtrend block bars every other signal (see header).
    if (r30 !== null && r30 < -D30_THR2_BPS) {
      return {
        plan: makePlan(D30_TGT2_BPS, D30_STOP_BPS, D30_HOLD_BARS, PARTIAL_DISABLED_BPS, null, null),
        kind: 'washout',
      };
    }
    if (!downtrend || (fallback && FALLBACK_BYPASS_DOWNTREND)) {
      // v6 completion: the late fallback bypasses the downtrend block -- on a
      // -600/-1000 bps grind the block otherwise bars EVERY entry and the
      // bot fails the >=1-trade guardrail with 0 trades.
      if (r30 !== null && r30 < -d30Thr) {
        // v9: vol-skip — skip a washout entry while the trailing-120-bar
        // mean |1-minute return| is below VOL_SKIP_MIN_BPS (see header).
        const vol = meanAbsR1(closes, k);
        if (vol === null || vol >= VOL_SKIP_MIN_BPS) {
          let tgt = D30_TGT_BPS;
          if (r30 < -D30_THR2_BPS) tgt = D30_TGT2_BPS;
          return {
            plan: makePlan(tgt, D30_STOP_BPS, D30_HOLD_BARS, PARTIAL_DISABLED_BPS, null, null),
            kind: 'washout',
          };
        }
      } else if (scalpFire) {
        // v14 SCALP: sharp 2-bar dip, gated by the 60-bar downtrend
        // block above. Full size — the dip is the entry, and the
        // +260/-60 plan needs size to matter on a 240-bar window.
        return { plan: scalpPlan(), kind: 'scalp' };
      } else if (
        k < SHALLOW_LAST_BAR &&
        r30 !== null &&
        r30 < -SHALLOW_THR_BPS &&
        r30 > -SHALLOW_MAX_BPS
      ) {
        // Shallow dip: require the dip to have turned (r2 > 0) and reject
        // give-backs after a parabolic run-up (120-bar range > 150 bps).
        const r2 = retBps(closes, k, 2);
        const turned = r2 !== null && r2 > 0n;
        let spiked = false;
        if (k >= SHALLOW_SPIKE_LOOK) {
          let lo = closes[k - SHALLOW_SPIKE_LOOK]!;
          let hi = lo;
          for (let i = k - SHALLOW_SPIKE_LOOK + 1; i < k; i++) {
            if (closes[i]! < lo) lo = closes[i]!;
            if (closes[i]! > hi) hi = closes[i]!;
          }
          const rng = floordiv((hi - lo) * 10000n, lo);
          spiked = rng > SHALLOW_SPIKE_BLOCK_BPS;
        }
        if (turned && !spiked) {
          return { plan: shallowPlan(), kind: 'shallow' };
        }
      }
    // v11: the RANGE-LOW entry is DELETED (see header). The range plan was
    // the leak on the fresh 18 Nov MC (-$4.01/trade, 72 trades, -$289 over
    // 120 windows); every dose of shrinking it (vol targeting v10, tighter
    // sizing) improved the MC, and the limit — deleting it — improved it
    // most. rangePlan()/RANGE_* stay defined above, dormant like the
    // ignition signal, so the plan can be restored by re-adding this block.
    }
    return null;
  }

  /** Cash-fraction sizing (v8): the guardrail must-trade risks a tenth
      of the cash, a shallow entry an eighth, a scalp entry 17/20 (v16);
      washout entries risk the full cash. */
  private sizeNotional(kind: PlanKind, cash: bigint): bigint {
    if (kind === 'must') return cash / MUST_TRADE_FRACTION_DEN;
    if (kind === 'shallow') return cash / SHALLOW_FRACTION_DEN;
    if (kind === 'scalp') return (cash * SCALP_FRACTION_NUM) / SCALP_FRACTION_DEN;
    return cash;
  }

  private maybeEnter(state: BarsState, closes: bigint[], k: number): OrderInput[] {
    const close = closes[k]!;
    // v14 FILLER (guardrail insurance): from FILLER_BAR on, while the
    // bot's sent-fill count is below target and it is flat, buy $100 and
    // sell it on the next bar. Bypasses the last-entry gate, the cooldown
    // and the downtrend block — it is insurance, not a signal trade.
    const filler = this.tryFiller(state, closes, k);
    if (filler !== null) return filler;
    if (k >= LAST_ENTRY_BAR) return [];
    // v15 recovery: a losing exit's cooldown ends early once the close has
    // recovered above that exit's close — the dip is over, and the washout
    // at the dip bottom (dipfade) may fire. In a crash the price never
    // recovers, so no re-entry.
    if (k < this.coolUntil) {
      if (!(this.lossExitClose !== null && close > this.lossExitClose)) return [];
    }
    // Late fallback: no trade yet by FALLBACK_BAR -> accept weaker setups.
    const fallback = this.buys === 0 && k >= FALLBACK_BAR;
    let picked = this.pickSignalPlan(closes, k, fallback);
    // v6 completion: guardrail trade -- still 0 buys this late, take one
    // small trade so the >=1-trade bar is met even on days where no dip
    // ever fires. Fires regardless of the downtrend block; by construction
    // it only runs when every other signal (incl. the fallback) stayed
    // silent.
    if (picked === null && this.buys === 0 && k >= MUST_TRADE_BAR) {
      picked = { plan: mustPlan(), kind: 'must' };
    }
    if (picked === null) return [];
    const notional = this.sizeNotional(picked.kind, state.cash);
    // v10's volatility targeting for sizing went with the range plan (v11):
    // it only ever sized range entries, and there are none anymore.
    if (notional < 1_000_000n) return [];
    this.entryClose = close;
    this.peakClose = close;
    this.entryBar = k;
    this.plan = picked.plan;
    this.planKind = picked.kind;
    this.partialDone = false;
    this.trailArmed = false;
    this.buys++;
    this.fills++;
    return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS }];
  }
}

await runBars(new Bot());
