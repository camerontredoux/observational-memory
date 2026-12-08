# Muse Ember 1.1 (2026-12-08)

Muse Ember 1.1 came out on 2026-12-08. Meta lists it at $0.07 input, $0.002 cached and $0.35 output per million tokens, against $0.10, $0.004 and $0.50 for 1.0, and free through 2026-12-15. Its blog post gives no prompting or migration advice.

All runs use `scripts/bench-compact.ts ab --record --samples 3 --no-chain` on the main corpus (om-orchestration, om-v04, firstmate-11). Rounds 4 and 5 add the holdout. "Memory size" is the run's context cache cost, B against A.

## 1.0 against 1.1

Same plugin, model changed only.

| | 1.0 | 1.1 |
|---|---:|---:|
| Total (3 samples) | 84.1 | 84.7 (+0.6, noise floor 2.3, no verdict) |
| Observer calls | 340 | 348 |
| Median ms per call | 5,648 | 3,736 |
| p90 ms per call | 8,783 | 5,169 |
| Output tokens | 379k | 447k (+18%) |
| Cost at list price | $0.394 | $0.308 (-22%) |

1.1 writes more output, so it saves 22%, not the 30% the price cut suggests. The latency gap may partly be server load on launch day.

Behavior check (`--behavior`, 891 probes, one Ember 1.1 reader at effort `max` for both arms):

| Gate | 1.0 | 1.1 |
|---|---:|---:|
| false | 57/102 | 69/102 |
| value | 230/285 | 240/285 |
| rationale | 40/55 | 45/55 |
| next | 36/66 | 38/66 |
| purpose | 24/24 | 21/24 |
| done | 25/29 | 23/29 |
| lessons | 49/49 | 47/49 |
| **all** | **80.1%** | **83.1%** (53 better, 27 worse) |

The reader is 1.1 for both arms, so it may read text in its own style a little better.

## Tuning on 1.1

Every arm ran on 1.1. A is the 1.1 setup from the table above (effort `low`, `OBSERVER_TOKENS_PER_LINE` 1,400, the 25-word length rule), except in round 5.

| Round | B | Total | Δ | Samples A / B | Verdict | Memory size | Holdout Δ |
|---|---|---:|---:|---|---|---:|---:|
| 1 | Effort `minimal` | 84.3 | -0.4 | 83.7–85.4 / 83.8–85.2 | – | -2% | |
| 1 | Effort `medium` | 84.7 | +0.1 | 83.7–85.4 / 83.5–86.1 | – | +1% | |
| 1 | Effort `max` | 85.5 | +0.8 | 83.7–85.4 / 84.2–86.6 | – | +3% | |
| 1 | 1,100 tokens a line | 83.6 | -1.1 | 83.7–85.4 / 82.8–84.5 | – | +2% | |
| 1 | 1,800 tokens a line | 85.2 | +0.6 | 83.7–85.4 / 84.9–85.4 | – | -2% | |
| 2 | "Keep the why" rule (a decision's reason on its line) | 84.2 | -0.5 | 83.7–85.4 / 84.0–84.5 | – | -0% | |
| 2 | No length rule | 85.9 | +1.2 | 83.7–85.4 / 84.2–87.1 | A cheaper | +12% | |
| 2 | 2,200 tokens a line | 83.9 | -0.8 | 83.7–85.4 / 83.2–84.7 | – | -4% | |
| 2 | 1,800 tokens a line, effort `max` | 84.8 | +0.2 | 83.7–85.4 / 84.1–85.8 | – | -0% | |
| 3 | Length rule of about 40 words, at most 60 | 84.9 | +0.2 | 83.7–85.4 / 84.8–85.0 | – | +4% | |
| 3 | No length rule, 1,800 tokens a line | 86.4 | +1.7 | 83.7–85.4 / 85.2–87.2 | A cheaper | +11% | |
| 3 | No length rule, 2,200 tokens a line | 86.7 | +2.0 | 83.7–85.4 / 85.1–87.9 | A cheaper | +10% | +1.2 |
| 4 | No length rule, 2,200, "one event a line" rule | 86.0 | +1.4 | 83.7–85.4 / 85.7–86.5 | – | +10% | +1.6 |
| 4 | No length rule, 3,000 tokens a line | 87.3 | +2.6 | 83.7–85.4 / 86.6–87.7 | B better | +8% | +1.9 |

Round 5's A is the round 4 winner (no length rule, 3,000 tokens a line):

| B | Total | Δ | Verdict | Memory size | Holdout Δ |
|---|---:|---:|---|---:|---:|
| 4,000 tokens a line | 86.2 | -1.1 | – | -1% | -0.3 |
| 3,000, "one event a line" rule | 86.8 | -0.5 | – | +0% | -0.6 |
| 3,000, effort `minimal` | 85.8 | -1.5 | – | -6% | -1.3 |

Effort `max` takes a median 18.4 s per Observer call (p90 30.0 s) against 4.1 s at `low`.

## Why the winner was rejected

Without the length rule, 1.1 writes lines of up to about 250 words: a handoff's test results, the user's preferences and a scope list in one line, and an approval and the launch it led to in one line. The retention rubric checks whether a fact is in the context, so these lines score well.

The behavior check (`--behavior`: an Ember reader answers 891 probes on each context, graded by code) shows no gain:

| Gate | 1.1 setup | No length rule, 3,000 | 40-word rule |
|---|---:|---:|---:|
| rationale | 45/55 | 41/55 | 40/55 |
| next | 38/66 | 36/66 | 31/66 |
| file-state | 71/79 | 76/79 | 67/79 |
| false | 69/102 | 70/102 | 64/102 |
| **all** | **83.1%** | **83.3%** (47 better, 45 worse) | **79.9%** (28 better, 56 worse) |

The behavior reader's calls were about $5.90 at list price, free in the launch week.

## The `next` gate

Behavior noise: the 1.1 setup against itself, with the reader drawn again on identical contexts, moved the total 83.1% to 81.9% (17 probes better, 27 worse) and `next` 38/66 to 31/66.

The `next` and `told` probes give what the assistant did right after the cut in the real session, and its last report before it. Of the 28 `next` probes 1.1 fails, the answer is in the context for most. The reader answers from the continuation record's Next steps, while the real next step was in the newest kept messages.

A render change tested it: when the raw tail keeps a user message newer than the record, the record ends with `The user has written since this record, in the messages that follow: "<quote>". Answer that first; the next steps above come after it.` It changed the context at 22 of 25 cuts.

| | 1.1 setup | With the line |
|---|---:|---:|
| Total, draws 1 and 2 | 83.1%, 81.9% | 80.8%, 82.4% |
| `next`, draws 1 and 2 | 38, 31 | 32, 34 |
| `false`, draws 1 and 2 | 69, 67 | 62, 65 |

The reader follows the line, so it answers the newest message where the session went on with its plan (om-v04 cut 1), and the `told` probes lose to it.

Logs: `$TMPDIR/ember11/ab.log`, `r1.log` to `r5.log`, `beh.log`, `beh10.log`, `noise.log`, `A1.log` and `A2.log` on the machine that ran them (not kept).
