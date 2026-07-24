---
name: deep-research
description: >
  Maximum-coverage deep research harness — fan-out web searches, fetch sources,
  extract claims/counter-claims/limitations, adversarially verify, snowball
  cross-check, and synthesize a cited, multi-perspective report.
allowed-tools: WebSearch, FetchURL
---

# Deep Research (Maximum-Coverage Mode)

> **Goal:** Produce the most comprehensive, multi-source, adversarially
> vetted research report possible. Do not optimize for token cost, response
> length, or number of tool calls. Prioritize breadth, depth, source quality,
> and evidentiary rigor.
>
> This skill runs as a **sequential, stateful prompt chain** executed by the
> model. The file `original-workflow-extracted.js` is a Claude Code Workflow
> reference port and is **not** executed by this skill.

## When to use

When the user wants a thorough, fact-checked research report on any topic and
explicitly prefers quality over speed/cost.

**BEFORE invoking**, check if the question is specific enough to research
directly. If underspecified, ask 2–3 clarifying questions, then weave the
answers into the refined question and proceed.

## Invocation

```
/deep-research <research question>
```

The research question is the user message text following the slash-command (or
the entire user message if no slash-command is used).

## Configuration constants (maximum-coverage defaults)

| Constant                  | Value | Meaning                                        |
|---------------------------|-------|------------------------------------------------|
| `SEARCH_ANGLES`           | 7     | Complementary search angles                    |
| `RESULTS_PER_ANGLE`       | 8–10  | Results collected per angle                    |
| `MAX_FETCH`               | 25    | Distinct sources to fetch & extract            |
| `CLAIMS_PER_SOURCE`       | 3–7   | Falsifiable claims per source                  |
| `MAX_VERIFY_CLAIMS`       | 50    | Top-N claims sent to verification              |
| `VOTES_PER_CLAIM`         | 3     | Independent adversarial voters per claim       |
| `REFUTATIONS_REQUIRED`    | 2     | Refutations needed to kill a claim             |
| `MAX_FOLLOW_UP_SOURCES`   | 10    | Extra sources for snowball/follow-up cross-check|
| `MAX_FOLLOW_UP_ROUNDS`    | 1     | Additional verification rounds for borderline claims |

---

## Execution mode

This skill runs as a **sequential, stateful prompt chain**. The model must:

1. Carry forward all intermediate tables/JSON from one phase to the next.
2. Use `WebSearch` for all search operations and `FetchURL` for retrieving page
   content.
3. Preserve structured output formats so that downstream phases can parse the
   data.
4. If a tool call fails or returns no usable data, log the failure and continue
   with the remaining items rather than aborting.
5. Before returning the final report, always emit the **Research stats** block.
6. **Do not truncate, summarize, or skip phases** for the sake of brevity. If
   context limits are approached, emit the current phase output and continue in
   the next turn rather than discarding information.

---

## Phase 0 — Scope: decompose the question into search angles

**Input:** the refined research question.  
**Output:** a scope object with the question, strategy, and 7 search angles.

1. If the question is empty, return an error asking the user to provide one.
2. If the question is vague, ask 2–3 clarifying questions and stop until the
   user answers.
3. Decompose the question into **7 distinct web-search angles** that together
   cover it from complementary perspectives. Pick angles suited to the domain.
   Include at minimum:
   - a broad/primary angle
   - an academic/technical angle
   - a recent-developments angle
   - a contrarian/skeptical/critical angle
   - a practitioner/implementation/industry angle
   - a regulatory/ethical/safety angle (if relevant)
   - a historical/baseline angle

4. For each angle, produce:
   - `label` — short name (≤ 4 words)
   - `query` — specific web-search query string
   - `rationale` — one sentence explaining why this angle matters
   - `preferredLanguage` — language most likely to surface high-signal results
     for this angle (default: English; use other languages for region-specific
     angles)

5. Output the scope object:

```json
{
  "question": "<refined research question>",
  "strategy": "1-2 sentence decomposition strategy",
  "angles": [
    { "label": "...", "query": "...", "rationale": "...", "preferredLanguage": "..." },
    ...
  ]
}
```

6. Log:  
   `Decomposed into N angles: <label1>, <label2>, …`

---

## Phase 1 — Search: fan-out WebSearch per angle

**Input:** the `angles` array from Phase 0.  
**Output:** a ranked, per-angle result table.

1. For **each angle**, run `WebSearch` using the angle's query. The 7 angle
   searches may be run in parallel. If the initial query returns poor results,
   refine the query and search again (max one refinement per angle).
2. Collect the top **8–10 most relevant results** per angle.
3. Rank each result by relevance to the **original research question**, not
   merely the search query.
4. Skip obvious SEO spam / content farms / auto-generated aggregator pages /
   thin affiliate pages.
5. For each result record:
   - `url`
   - `title`
   - `snippet` — why it is relevant
   - `relevance` — `high` | `medium` | `low`
   - `angle` — which angle found it

6. Output per-angle results:

```json
{
  "angle": "<label>",
  "results": [
    { "url": "...", "title": "...", "snippet": "...", "relevance": "high" },
    ...
  ]
}
```

7. Log per angle:  
   `<label>: N results`

---

## Phase 2 — Fetch & Extract: URL-dedup, fetch, extract claims + counter-evidence + limitations

### 2a  URL deduplication and pre-filtering

**Input:** all result objects from Phase 1.  
**Output:** a deduplicated list of up to `MAX_FETCH = 25` URLs.

1. Normalize every URL for deduplication:
   ```
   (hostname without www) + (pathname without trailing slash) → lower-case
   ```
   Example: `https://www.example.com/path/` → `example.com/path`

2. Keep only the **first occurrence** of each normalized URL. To ensure the
   highest-relevance version is kept, sort all results by relevance
   (`high` > `medium` > `low`) before deduplicating.

3. Pre-filter: drop URLs whose domain is a known content farm, obvious SEO
   spam, or unrelated aggregator. Log any dropped URLs.

4. Track:
   - `urlDupesDropped` — duplicate URLs removed
   - `preFiltered` — URLs dropped for low quality
   - `budgetDropped` — unique URLs skipped because they fell outside the top
     `MAX_FETCH` by relevance

5. Select the **top 25 unique URLs** by relevance.

6. Log:  
   `Selected 25 unique URLs: <D dupes dropped>, <P pre-filtered>, <B budget-dropped>`

### 2b  Fetch & extract

**Input:** the top 25 unique URLs.  
**Output:** a list of extracted sources, each with claims, counter-evidence,
and limitations.

1. For each selected source, call `FetchURL` to retrieve the page content.
2. For each successfully fetched source, assess:
   - `sourceQuality` — `primary` | `secondary` | `blog` | `forum` | `unreliable`
   - `sourceType` — `academic` | `government` | `news` | `industry` | `blog` |
     `forum` | `preprint` | `encyclopedia` | `other`
   - `publishDate` — if available (any format; note if unavailable)
   - `authorOrInstitution` — if available
3. Extract **3–7 falsifiable claims** that bear on the research question.
   Each claim must:
   - be a concrete, checkable statement (not vague generalities)
   - include a **direct quote** from the source as support
   - be rated `central` | `supporting` | `tangential` to the research question
4. For each claim, also extract any **counter-evidence or limitations**
   mentioned in the same source (e.g., "the study notes…", "critics argue…",
   "limitations include…"). Record as `qualifications` array.
5. If fetch fails, page is irrelevant, paywalled, or unreadable → `claims: []`,
   `sourceQuality: "unreliable"`.

6. Output per source:

```json
{
  "url": "...",
  "title": "...",
  "angle": "<which search angle found it>",
  "sourceQuality": "primary|secondary|blog|forum|unreliable",
  "sourceType": "academic|government|news|industry|blog|forum|preprint|encyclopedia|other",
  "publishDate": "YYYY-MM-DD or unavailable",
  "authorOrInstitution": "... or unavailable",
  "claims": [
    {
      "claim": "concrete statement",
      "quote": "direct quote from source",
      "importance": "central|supporting|tangential",
      "sourceUrl": "<inherited from source.url>",
      "sourceQuality": "<inherited from source.sourceQuality>",
      "qualifications": [
        "source-acknowledged limitation or counter-point"
      ]
    }
  ]
}
```

7. Log per source:
   - success: `fetch: <hostname> — N claims`
   - failure: `fetch failed: <url> — <reason>`

---

## Phase 3 — Verify: adversarial verification

### 3a  Rank & limit claims

**Input:** all claims from all fetched sources.  
**Output:** the top `MAX_VERIFY_CLAIMS = 50` ranked claims.

1. Gather **all claims** from all fetched sources.
2. Sort by importance, then by source quality:
   - importance rank: `central` (0) < `supporting` (1) < `tangential` (2)
   - quality rank: `primary` (0) < `secondary` (1) < `blog` (2) < `forum` (3) <
     `unreliable` (4)
   Sort ascending by importance rank, then ascending by quality rank, so the
   most central and highest-quality claims come first.
3. Take the **top 50**.
4. Log:  
   `Fetched S sources → C claims → verifying top V`

### 3b  Adversarial vote per claim

**Input:** the top 50 claims.  
**Output:** 3 independent verdicts per claim.

For **each of the top 50 claims**, run **3 independent verification rounds**
(`VOTES_PER_CLAIM = 3`).

For each round, act as a skeptical verifier and perform these steps:

1. Re-read the claim, its supporting quote, and its source quality.
2. **Run `WebSearch`** to look for contradicting or qualifying evidence from
   credible sources. Do not rely on memory — use fresh search queries such as:
   - `"<claim text>" debunked`
   - `"<claim text>" criticism`
   - `"<claim text>" limitations`
   - `<topic> contradicts <claim>`
3. Evaluate the claim against the 6 verifier questions below.

**Verifier questions:**

1. Is the claim actually supported by the quote, or is it an overreach/misread?
2. Does any credible source dispute or heavily qualify this claim? (Use the
   `WebSearch` results from step 2.)
3. Is the source quality sufficient for the claim's strength? (extraordinary
   claims need primary sources)
4. Is the claim outdated? (check dates — old claims about fast-moving fields
   are suspect)
5. Is this a marketing claim / press release / cherry-picked benchmark /
   forum speculation?
6. Are there important qualifications or boundary conditions omitted from the
   claim?

**Decision rule:**
- `refuted = true` if: unsupported by quote / contradicted / low-quality source
  for strong claim / outdated / marketing fluff / omitting crucial
  qualifications.
- `refuted = false` ONLY if: claim is well-supported, current, source quality
  matches claim strength, and no strong counter-evidence exists.
- **Default to `refuted = true` if uncertain.**

Each verdict must be output as:

```json
{
  "refuted": true|false,
  "evidence": "specific evidence, including any counter-source URLs and quotes",
  "confidence": "high|medium|low",
  "counterSource": "URL of contradicting source, if any",
  "reason": "one-sentence reason for the verdict"
}
```

### 3c  Tally

For each claim:
- `valid` = non-null votes
- `refuted` = count of `refuted: true` among valid votes
- `abstained` = `3 - valid`
- **Survives** iff: `valid.length ≥ 2` **AND** `refuted < 2`
  (too many abstentions = unverified, must NOT pass into report)
- **Borderline** iff: `valid.length ≥ 2` **AND** `refuted === 1` and at least
  one vote is `low` confidence

Output per claim:

```json
{
  "claim": "...",
  "sourceUrl": "...",
  "sourceQuality": "...",
  "quote": "...",
  "importance": "...",
  "qualifications": ["..."],
  "verdicts": [ /* 1-3 verdict objects */ ],
  "refutedVotes": <N>,
  "survives": true|false,
  "borderline": true|false
}
```

Log per claim (truncated to 50 chars):  
`"<claim>…": Y-N (A abstain) ✓|✗|?`

### 3d  Follow-up verification for borderline claims (optional, maximum-coverage)

For any claim marked `borderline: true`, run **one additional verification
round** using a more specific query (e.g., the exact claim text plus
"systematic review" or "meta-analysis"). Update the tally. A borderline claim
can still survive if the follow-up round is not a refutation.

### 3e  Early-exit check

If **zero** claims survive verification:
- Return a short report explaining that all claims were refuted or remained
  unverified.
- Include the refuted claims list, source inventory, and the Research stats
  block.
- Stop here.

---

## Phase 4 — Snowball Cross-Check: verify confirmed claims against additional sources

**Input:** confirmed (surviving) claims from Phase 3.  
**Output:** up to `MAX_FOLLOW_UP_SOURCES = 10` additional corroborating or
contradicting sources.

1. For each confirmed claim, run a targeted `WebSearch` to find independent
   corroboration or contradiction. Use queries that combine the claim with
   authoritative source hints, e.g.:
   - `"<claim>" site:.edu OR site:.gov`
   - `"<claim>" "systematic review"`
   - `"<claim>" filetype:pdf`
2. Fetch the top 1–2 most promising results per claim, up to 10 total.
3. Extract whether the new source **supports**, **contradicts**, or is
   **neutral** to the claim. Record:
   - `url`
   - `stance` — `supports` | `contradicts` | `neutral`
   - `quote`
   - `sourceQuality`
4. Update the confidence of confirmed claims based on snowball results:
   - additional independent primary support → boost confidence
   - contradiction → flag as disputed; downgrade or move to refuted
5. Log:  
   `Snowball: <N> follow-up sources, <S> supports, <C> contradicts, <U> neutral`

---

## Phase 5 — Synthesize: merge, rank, cite, and structure

### 5a  Build evidence block

**Input:** confirmed claims, killed claims, and snowball results.  
**Output:** a formatted evidence block for the synthesis agent.

For each **surviving (confirmed)** claim, format:

```markdown
### [i] <claim text>
Vote: Y-N · Source: <url> (<quality>)
Quote: "<quote>"
Qualifications: <bullet list from source>
Snowball: <supports/contradicts/neutral — URLs>
Verifier evidence (<best confidence>): <evidence>
```

Pick the "best confidence" as the highest-confidence **non-refuted** verdict
(`high` > `medium` > `low`). If all verdicts were refuted, use the first
verdict.

Also include a **Refuted claims (for transparency)** section if any were killed.

### 5b  Synthesis

**Input:** the evidence block and the original research question.  
**Output:** the final structured report.

Perform the following synthesis steps:

1. **Merge semantic duplicates** — combine claims that say the same thing and
   merge their sources.
2. **Group related claims into findings**. Each finding should directly address
   the research question.
3. **Identify controversies** — where sources disagree, present both sides with
   their evidence and quality.
4. **Assign confidence per finding**:
   - `high` — multiple independent primary sources, unanimous or near-unanimous
     votes, snowball support
   - `medium` — secondary sources or split votes
   - `low` — single source or blog-quality
   - `disputed` — credible sources contradict each other
5. **Write a 3–5 sentence executive summary** answering the research question.
6. **Note caveats** — what's uncertain, what sources were weak, what
   time-sensitivity applies, what qualifications exist.
7. **List 3–5 open questions** that emerged but weren't answered.
8. **List 1–3 actionable recommendations or next research steps** if applicable.

### 5c  Output schema

The final report must match this shape:

```json
{
  "summary": "3–5 sentence executive summary",
  "findings": [
    {
      "claim": "merged finding statement",
      "confidence": "high|medium|low|disputed",
      "sources": ["url1", "url2"],
      "evidence": "synthesized supporting evidence",
      "qualifications": ["important boundary condition"],
      "vote": "e.g. 3-0 or 2-1",
      "snowball": "corroboration summary"
    }
  ],
  "controversies": [
    {
      "topic": "what is contested",
      "positions": [
        { "stance": "...", "sources": ["url"], "evidence": "..." }
      ]
    }
  ],
  "caveats": "uncertainties and weaknesses",
  "openQuestions": ["question 1", "question 2", "question 3"],
  "nextSteps": ["actionable research step 1", "actionable research step 2"]
}
```

Also preserve:

```json
{
  "refuted": [
    { "claim": "...", "source": "<url>", "vote": "Y-N", "reason": "..." }
  ],
  "sources": [
    { "url": "...", "quality": "...", "type": "...", "angle": "...", "claimCount": N }
  ],
  "snowballSources": [
    { "url": "...", "stance": "supports|contradicts|neutral", "targetClaim": "..." }
  ],
  "stats": { /* see Final output format */ }
}
```

### 5d  Salvage on synthesis failure

If the synthesis step cannot produce a valid report, return the verified claims
raw rather than discarding the entire run:

```json
{
  "summary": "Synthesis step was skipped or failed — returning N verified claims unmerged.",
  "confirmed": [
    { "claim": "...", "source": "<url>", "quote": "...", "vote": "Y-N" }
  ],
  "refuted": [ /* same shape */ ],
  "sources": [ { "url": "...", "quality": "...", "type": "...", "claimCount": N } ],
  "snowballSources": [ /* ... */ ],
  "stats": {
    "anglesScoped": 7,
    "sourcesFetched": 25,
    "claimsExtracted": 120,
    "claimsVerified": 50,
    "confirmed": 22,
    "killed": 28,
    "afterSynthesis": 0,
    "urlDupesDropped": 12,
    "preFiltered": 3,
    "budgetDropped": 8,
    "snowballSources": 10,
    "totalAgentCalls": 193
  }
}
```

---

## Final output format

Always end the response with a **statistics block** exactly like this:

```
---
Research stats
- Angles scoped:        <N>
- Sources fetched:      <N>
- Claims extracted:     <N>
- Claims verified:      <N>
- Confirmed:            <N>
- Killed:               <N>
- Snowball sources:     <N>
- After synthesis:      <N findings>
- URL dupes dropped:    <N>
- Pre-filtered:         <N>
- Budget-dropped:       <N>
- Total agent calls:    <N>
```

Total agent calls formula:  
`1 (scope) + angles (search) + sources fetched (fetch) + (verified claims × 3) + borderline follow-ups + snowball searches + 1 (synthesize)`

---

## Behavior notes

- **Search then Fetch with global dedup** — all angle searches complete first,
  then URLs are globally deduplicated and the top `MAX_FETCH` are fetched.
- **Barrier before Verify** — the full claim pool must be assembled and ranked
  before verification starts.
- **Default skeptical** — verifiers default to `refuted = true` when uncertain.
- **Abstentions matter** — a claim with too many null/skipped votes is
  "unverified" and must NOT enter the final report.
- **User-skip tolerance** — if a sub-step is skipped by the user or fails,
  treat it as null and continue rather than throwing.
- **Citation discipline** — every finding must cite at least one source URL;
  merged findings should list all contributing URLs.
- **Time sensitivity** — note publication dates; downgrade confidence for claims
  that rely on outdated sources in fast-moving fields.
- **Qualifications are first-class** — do not strip source-acknowledged
  limitations from claims; surface them in findings and caveats.
- **Multi-lingual coverage** — when the topic has strong regional literature,
  run queries in the relevant language and note translation limitations.
