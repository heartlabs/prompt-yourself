# Edge lifecycle — spike

> **Not a specification.** This file states what the human expects to learn from a spike iteration.
> The measurements and the results live in the plan of the same iteration, never here. The durable
> specification is written after the spike, in a later iteration, and does not reuse this file.

Nothing here is implemented, and nothing here is a commitment for v1. It records what the alignment
conversation settled, what it left open, and the reality checks that must run before
`journal-graph.md` is rewritten. The outcome of this iteration is data and coverage of the problem,
not code.

## Why this exists

Measured on the full-journal compile (`out/`, 88 entries, 203 events):

| | entity↔entity edges | all edges in the file |
|---|---|---|
| count | 876 | 2536 |
| weight = 1 | 660 (75.3 %) | 2320 (91.5 %) |
| weight ≥ 10 | 22 (2.5 %) | 22 (0.9 %) |
| distinct pairs | 695 (max 18 edges for one pair) | 2355 |
| `edge.create` / `edge.reinforce` | — | 2536 / 551 (18 % of edge ops) |
| `edge.update_caption` | 152 on 81 edges, **114 (75 %) share no content word** with the caption they replace | same |
| `edge.retire` / `edge.revive` | **0 / 0** | 0 / 0 |

The other 1660 edges are the compiler's mechanical event→entity edges. Only the 876 are the read
model, so the left column is what the rest of this document is about.

Two failures, both visible in that table:

1. **Relations are born as stories about one day and never end.** Three quarters of the read model
   is a single-datestamp remainder, and nothing has ever ended, in 88 entries.
2. **The only edit that exists rewrites identity while inheriting evidence.** Worked example:
   `me → carmen` was created `2026-06-04` as `is father of`, reinforced 16 times, then relabelled
   to `is overwhelmed by the severity of her sickness` (10-22), `finds it incredibly sad how she
   became and very hard to process emotionally` (11-12), and `picked up from school and had an
   appointment with` (11-18). It now reads weight 25. The caption on display has 2 events behind
   it; 23 of its 25 belong to claims it no longer makes.

## What the conversation settled

### D1 — the claim

- Every edge caption is a **present-tense predicate phrase**, and it is never rewritten to
  reflect status. `brings to school` + the ended marker is read as "used to bring to school".
- The reader applies the marker; no tense is encoded in the words, and no future form exists.
- Consequence accepted: **episodes stop being edges.** "Picked her up on Tuesday" has no
  present-tense form that is a claim about now, so it belongs to the event.

### D2 — the lifecycle

- An edge holds from the event that makes it true until an event makes it false. That second
  event **ends** it. It is never rewritten, because rewriting claims the past said something it
  did not.
- **Only an event ends an edge.** Silence never does.
- Endings are content, not bookkeeping: retired edges are the story of what stopped being true.
  Today `retired_edges: 0` is presented as a health signal; under this model it means every
  change was suppressed.

### Words

We are redefining two words, and the model depends on the reader keeping them apart:

- **ending** is a lifecycle event: an entry says the claim no longer holds. It changes status.
- **expiring** is not a lifecycle event: an edge past its expiry keeps its status and only its
  label is downgraded. It never moves an edge to ended.

### D3 — the expectation marker

A second, independent attribute: how long the claim is *expected* to hold. It is a review
policy, not a classification.

- `durable` — a change would have been mentioned in the journal. Never re-checked; silence
  proves nothing.
- `temporary` — expected to resolve; must carry an expiry (inferred or guessed). Silence past the expiry is evidence
  against it - but no proof.
- no marker — no expectation declared. This is the default and the **safe** default: it means
  the reader should go read the context (weight, last mention, the originating entry).
- `ended` is not part of this attribute; it is a status transition. The two are shown in one
  visual language but never stored as one enum, or "durable but ended" and "expectation revised
  from temporary to durable" become unrepresentable.

The marker earns its place because it 
- might drive a future review queue: durable keeps the queue quiet so
the temporary edges stand out.
- is an important signal for the confidence the consumer of the graph may have in an edge

### D4 — expiry

- An expiry is only legitimate when it comes from an **announced end** in the journal ("the bus
  starts on the 20th"). That is deferred event-truth, not truth changing on a timer.
- A **guessed** duration is allowed but must stay in the expiry field with its provenance
  visible. It never migrates into the caption: "is expected to recover within days" turns a
  pessimistic label into a false claim, and nothing marks it as uncertain.

### D5 — no future marker

A future fact is phrased as a present expectation: `is expected to bring her to school`. The
date lives in the expiry field. The expectation is always the diarist's; anybody else's is
phrased as a fact about them. Such edges are born `temporary` with an announced expiry, and end
when the world catches up or does not.

### D6 — derived display states

Five states, computed at read time from (marker, expiry, last assertion, status) — **never
stored**, because a stored label is wrong the moment the clock moves:

| state | meaning |
|---|---|
| durable | probably still true |
| temporary, before expiry | recent, may still be true |
| temporary, past expiry | probably not true (an opinion, not a status) |
| ended | not true (a fact) |
| unmarked | go read context |

They order edges by relevance, and degrade gracefully: a wrong state puts an edge in a
neighbouring bucket instead of corrupting it. The state is not the only ordering input — weight
remains the only salience signal.

## Consequences accepted

- **Weight now means evidence inside one claim's life**, and freezes when the claim ends. This is
  the only reading that survives the "hates → loves" objection.
- **`durable` is the marker that most needs a contradiction path.** It is silent by design, so
  durable edges must stay in front of the compiler; otherwise a contradicting entry creates a
  parallel edge and the old claim stays current, guarded from review by its own marker.
- **An unmarked default means most of the graph reads "don't know if this holds".** That is the
  honest default; the fix is showing the last-mention date, not weakening the default.
- **Expired-but-unended is a valid resting state.** An edge past its expiry keeps its status:
  nothing works that pile, it may stay that way forever, and that is fine. The graph keeps the
  claim, the label keeps telling the reader how much to trust it, and no mechanism is obliged to
  touch it.

## Deferred

Agreed out of scope for this spike:

- **What an "interesting edge" is.** Being refined over the coming weeks; it decides whether a
  daily mood rating is the best edge in the graph or noise, so weight must not be tuned before
  it.
- **Who or what matures edges**, if anything.
