export const meta = {
  name: 'deep-research',
  description: 'Maximum-coverage deep research harness — fan-out web searches, fetch sources, extract claims/counter-claims/limitations, adversarially verify, snowball cross-check, and synthesize a cited, multi-perspective report.',
  whenToUse: 'When the user wants a thorough, fact-checked research report on any topic and explicitly prefers quality over speed/cost. BEFORE invoking, check if the question is specific enough to research directly — if underspecified, ask 2-3 clarifying questions to narrow scope. Then pass the refined question as args, weaving the answers in.',
  phases: [
    {title: 'Scope', detail: 'Decompose question into 7 complementary search angles'},
    {title: 'Search', detail: '7 parallel WebSearch agents, 8-10 results per angle'},
    {title: 'Fetch', detail: 'URL-dedup, pre-filter, fetch top 25 sources, extract claims+qualifications'},
    {title: 'Verify', detail: '3-vote adversarial verification on top 50 claims, follow-up for borderline'},
    {title: 'Snowball', detail: 'Cross-check confirmed claims against up to 10 additional sources'},
    {title: 'Synthesize', detail: 'Merge, rank by confidence, cite, and produce structured report'}
  ],
}

// Maximum-coverage Deep Research Workflow:
// Scope → Search → URL-dedup+pre-filter → Fetch+Extract → 3-vote Verify (+borderline follow-up)
//   → Snowball Cross-Check → Synthesize
// Reference port of the Claude Code built-in deep-research Workflow, extended.
// Requires a Workflow runtime that provides: phase(), agent(), parallel(), log(), args.
const VOTES_PER_CLAIM = 3
const REFUTATIONS_REQUIRED = 2
const MAX_FETCH = 25
const MAX_VERIFY_CLAIMS = 50
const MAX_FOLLOW_UP_SOURCES = 10
const MAX_FOLLOW_UP_ROUNDS = 1

// ─── Schemas ───
const SCOPE_SCHEMA = {
  type: "object", required: ["question", "angles", "summary"],
  properties: {
    question: { type: "string" },
    summary: { type: "string" },
    angles: { type: "array", minItems: 3, maxItems: 7, items: {
      type: "object", required: ["label", "query"],
      properties: {
        label: { type: "string" },
        query: { type: "string" },
        rationale: { type: "string" },
        preferredLanguage: { type: "string" },
      }
    }}
  }
}

const SEARCH_SCHEMA = {
  type: "object", required: ["results"],
  properties: {
    results: { type: "array", maxItems: 10, items: {
      type: "object", required: ["url", "title", "relevance"],
      properties: {
        url: { type: "string" },
        title: { type: "string" },
        snippet: { type: "string" },
        relevance: { enum: ["high", "medium", "low"] },
      }
    }}
  }
}

const EXTRACT_SCHEMA = {
  type: "object", required: ["claims", "sourceQuality"],
  properties: {
    sourceQuality: { enum: ["primary", "secondary", "blog", "forum", "unreliable"] },
    sourceType: { enum: ["academic", "government", "news", "industry", "blog", "forum", "preprint", "encyclopedia", "other"] },
    publishDate: { type: "string" },
    authorOrInstitution: { type: "string" },
    claims: { type: "array", maxItems: 7, items: {
      type: "object", required: ["claim", "quote", "importance"],
      properties: {
        claim: { type: "string" },
        quote: { type: "string" },
        importance: { enum: ["central", "supporting", "tangential"] },
        qualifications: { type: "array", items: { type: "string" } },
      }
    }}
  }
}

const VERDICT_SCHEMA = {
  type: "object", required: ["refuted", "evidence", "confidence", "reason"],
  properties: {
    refuted: { type: "boolean" },
    evidence: { type: "string" },
    confidence: { enum: ["high", "medium", "low"] },
    counterSource: { type: "string" },
    reason: { type: "string" },
  }
}

const SNOWBALL_SCHEMA = {
  type: "object", required: ["stance", "url"],
  properties: {
    stance: { enum: ["supports", "contradicts", "neutral"] },
    url: { type: "string" },
    quote: { type: "string" },
    sourceQuality: { enum: ["primary", "secondary", "blog", "forum", "unreliable"] },
    publishDate: { type: "string" },
  }
}

const REPORT_SCHEMA = {
  type: "object", required: ["summary", "findings", "caveats"],
  properties: {
    summary: { type: "string" },
    findings: { type: "array", items: {
      type: "object", required: ["claim", "confidence", "sources", "evidence"],
      properties: {
        claim: { type: "string" },
        confidence: { enum: ["high", "medium", "low", "disputed"] },
        sources: { type: "array", items: { type: "string" } },
        evidence: { type: "string" },
        qualifications: { type: "array", items: { type: "string" } },
        vote: { type: "string" },
        snowball: { type: "string" },
      }
    }},
    controversies: { type: "array", items: { type: "object" } },
    caveats: { type: "string" },
    openQuestions: { type: "array", items: { type: "string" } },
    nextSteps: { type: "array", items: { type: "string" } },
    refuted: { type: "array", items: { type: "object" } },
    sources: { type: "array", items: { type: "object" } },
    snowballSources: { type: "array", items: { type: "object" } },
    stats: { type: "object" },
  }
}

// ─── Phase 0: Scope ───
phase("Scope")
const QUESTION = (typeof args === "string" && args.trim()) || ""
if (!QUESTION) {
  return { error: "No research question provided. Pass it as args: Workflow({name: 'deep-research', args: '<question>'})." }
}

const scope = await agent(
  "Decompose this research question into complementary search angles.\n\n" +
  "## Question\n" + QUESTION + "\n\n" +
  "## Task\n" +
  "Generate 7 distinct web search queries that together cover the question from different angles. Pick angles that suit the question's domain. Include at minimum:\n" +
  "- broad/primary\n" +
  "- academic/technical\n" +
  "- recent-developments\n" +
  "- contrarian/skeptical/critical\n" +
  "- practitioner/implementation/industry\n" +
  "- regulatory/ethical/safety (if relevant)\n" +
  "- historical/baseline\n\n" +
  "For each angle, also indicate the preferred query language (default English; use other languages for region-specific angles).\n" +
  "Make queries specific enough to surface high-signal results. Avoid redundancy.\n" +
  "Return: the question (verbatim or lightly normalized), a 1-2 sentence decomposition strategy, and the angles.\n\nStructured output only.",
  { label: "scope", schema: SCOPE_SCHEMA }
)

if (!scope || !scope.angles || scope.angles.length === 0) {
  return { error: "Scope agent returned no result — cannot decompose the research question." }
}

log("Q: " + QUESTION.slice(0, 80) + (QUESTION.length > 80 ? "…" : ""))
log("Decomposed into " + scope.angles.length + " angles: " + scope.angles.map(a => a.label).join(", "))

// ─── Helpers ───
function normURL(u) {
  try {
    const p = new URL(u)
    return (p.hostname.replace(/^www\./, "") + p.pathname.replace(/\/$/, "")).toLowerCase()
  } catch { return u.toLowerCase() }
}

function hostOf(u) {
  try { return new URL(u).hostname.replace(/^www\./, "") } catch { return "" }
}

function isKnownLowQuality(host) {
  const badPatterns = ["clickbait", "spam", "aggregator", "mirror"]
  return badPatterns.some(p => host.includes(p))
}

const relRank = { high: 0, medium: 1, low: 2 }

// ─── Prompts ───
const SEARCH_PROMPT = (angle) =>
  "## Web Searcher: " + angle.label + "\n\n" +
  "Research question: \"" + QUESTION + "\"\n\n" +
  "Your angle: **" + angle.label + "** — " + (angle.rationale || "") + "\n" +
  "Search query: `" + angle.query + "`\n" +
  "Preferred language: " + (angle.preferredLanguage || "English") + "\n\n" +
  "## Task\nUse WebSearch with the query above (or a refined version). Return the top 8-10 most relevant results.\n" +
  "Rank by relevance to the ORIGINAL question, not just the search query. Skip obvious SEO spam/content farms.\n" +
  "Include a short snippet capturing why each result is relevant.\n\nStructured output only."

const FETCH_PROMPT = (source, angle) =>
  "## Source Extractor\n\n" +
  "Research question: \"" + QUESTION + "\"\n\n" +
  "Fetch and extract key claims from this source:\n" +
  "**URL:** " + source.url + "\n**Title:** " + source.title + "\n**Found via:** " + angle + " search\n\n" +
  "## Task\n1. Use WebFetch to retrieve the page content.\n" +
  "2. Assess source quality: primary research/institution? secondary reporting? blog/opinion? forum? unreliable?\n" +
  "3. Assess source type: academic / government / news / industry / blog / forum / preprint / encyclopedia / other.\n" +
  "4. Extract 3-7 FALSIFIABLE claims that bear on the research question. Each claim must:\n" +
  "   - be a concrete, checkable statement (not vague generalities)\n" +
  "   - include a direct quote from the source as support\n" +
  "   - be rated central/supporting/tangential to the research question\n" +
  "   - include any source-acknowledged qualifications/limitations/counter-points in a `qualifications` array\n" +
  "5. Note publish date and author/institution if available.\n\n" +
  "If the fetch fails or the page is irrelevant/paywalled, return claims: [] and sourceQuality: \"unreliable\".\n\nStructured output only."

const VERIFY_PROMPT = (claim, v) =>
  "## Adversarial Claim Verifier (voter " + (v + 1) + "/" + VOTES_PER_CLAIM + ")\n\n" +
  "Be SKEPTICAL. Try to REFUTE this claim. ≥" + REFUTATIONS_REQUIRED + "/" + VOTES_PER_CLAIM + " refutations kill it.\n\n" +
  "## Research question\n" + QUESTION + "\n\n" +
  "## Claim under review\n\"" + claim.claim + "\"\n\n" +
  "**Source:** " + claim.sourceUrl + " (" + claim.sourceQuality + ")\n" +
  "**Supporting quote:** \"" + claim.quote + "\"\n" +
  "**Source qualifications:** " + (claim.qualifications || []).join("; ") + "\n\n" +
  "1. Is the claim actually supported by the quote, or is it an overreach/misread?\n" +
  "2. WebSearch for contradicting evidence — does any credible source dispute or heavily qualify this?\n" +
  "3. Is the source quality sufficient for the claim's strength? (extraordinary claims need primary sources)\n" +
  "4. Is the claim outdated? (check dates — old claims about fast-moving fields are suspect)\n" +
  "5. Is this a marketing claim / press release / cherry-picked benchmark / forum speculation?\n" +
  "6. Are there important qualifications or boundary conditions omitted from the claim?\n\n" +
  "**refuted=true** if: unsupported by quote / contradicted / low-quality source for strong claim / outdated / marketing fluff / omitting crucial qualifications.\n" +
  "**refuted=false** ONLY if: claim is well-supported, current, source quality matches claim strength, and no strong counter-evidence exists.\n" +
  "Default to refuted=true if uncertain.\n\nStructured output only. Evidence MUST be specific and cite URLs."

const FOLLOW_UP_PROMPT = (claim) =>
  "## Borderline Claim Follow-up Verifier\n\n" +
  "Research question: \"" + QUESTION + "\"\n\n" +
  "This claim was borderline in the first round of verification. Run a targeted WebSearch using queries like:\n" +
  "- \"" + claim.claim + "\" \"systematic review\"\n" +
  "- \"" + claim.claim + "\" site:.edu OR site:.gov\n" +
  "- \"" + claim.claim + "\" filetype:pdf\n\n" +
  "Then re-evaluate: is the claim well-supported, contradicted, or still uncertain? Return a single verdict object.\n\nStructured output only."

const SNOWBALL_PROMPT = (claim) =>
  "## Snowball Cross-Checker\n\n" +
  "Research question: \"" + QUESTION + "\"\n\n" +
  "Confirmed claim: \"" + claim.claim + "\"\n" +
  "Original source: " + claim.sourceUrl + "\n\n" +
  "## Task\n1. Run WebSearch to find independent corroboration or contradiction of this claim. Use authoritative queries (e.g., site:.edu, site:.gov, \"systematic review\").\n" +
  "2. Fetch the most promising result.\n" +
  "3. Return the URL, whether the new source supports, contradicts, or is neutral to the claim, with a direct quote and source quality.\n\n" +
  "If no good source is found or fetch fails, return stance: \"neutral\" and url: \"\".\n\nStructured output only."

// ─── Phase 1 & 2: Search, dedup, pre-filter, fetch+extract ───
phase("Search & Fetch")

// 1. Search all angles in parallel
const angleResults = await parallel(
  scope.angles.map(angle => () =>
    agent(SEARCH_PROMPT(angle), {
      label: "search:" + angle.label, phase: "Search", schema: SEARCH_SCHEMA
    }).then(r => {
      log(angle.label + ": " + (r && r.results ? r.results.length : 0) + " results")
      return { angle: angle.label, results: (r && r.results) || [] }
    }).catch(e => {
      log("search failed: " + angle.label + " — " + (e.message || e))
      return { angle: angle.label, results: [] }
    })
  )
)

// 2. Global URL deduplication + pre-filtering, keeping highest-relevance occurrence
const seen = new Map()
const dupes = []
const preFiltered = []
const allResults = []

for (const ar of angleResults) {
  for (const r of ar.results) {
    const key = normURL(r.url)
    if (seen.has(key)) {
      dupes.push({ ...r, angle: ar.angle, dupOf: seen.get(key) })
      continue
    }
    try {
      const host = new URL(r.url).hostname
      if (isKnownLowQuality(host)) {
        preFiltered.push({ ...r, angle: ar.angle, reason: "low-quality domain" })
        continue
      }
    } catch {}
    seen.set(key, { angle: ar.angle, title: r.title })
    allResults.push({ ...r, angle: ar.angle })
  }
}

// 3. Sort by relevance and select top MAX_FETCH
allResults.sort((a, b) => relRank[a.relevance] - relRank[b.relevance])
const selected = allResults.slice(0, MAX_FETCH)
const budgetDropped = allResults.slice(MAX_FETCH)

log("Selected " + selected.length + " unique URLs (" + dupes.length + " dupes, " + preFiltered.length + " pre-filtered, " + budgetDropped.length + " budget-dropped)")

// 4. Fetch selected sources in parallel
const fetchedSources = await parallel(
  selected.map(source => () =>
    agent(FETCH_PROMPT(source, source.angle), {
      label: "fetch:" + hostOf(source.url),
      phase: "Fetch",
      schema: EXTRACT_SCHEMA,
    }).then(ext => {
      if (!ext) return null
      return {
        url: source.url, title: source.title, angle: source.angle,
        sourceQuality: ext.sourceQuality, sourceType: ext.sourceType,
        publishDate: ext.publishDate, authorOrInstitution: ext.authorOrInstitution,
        claims: (ext.claims || []).map(c => ({
          ...c,
          sourceUrl: source.url,
          sourceQuality: ext.sourceQuality,
          sourceType: ext.sourceType,
          qualifications: c.qualifications || []
        })),
      }
    }).catch(e => {
      log("fetch failed: " + source.url + " — " + (e.message || e))
      return { url: source.url, title: source.title, angle: source.angle, sourceQuality: "unreliable", sourceType: "other", claims: [] }
    })
  )
)

const allSources = fetchedSources.filter(Boolean)
const allClaims = allSources.flatMap(s => s.claims)

log("Fetched " + allSources.length + " sources → " + allClaims.length + " claims")

if (allClaims.length === 0) {
  return {
    summary: "No claims extracted. " + allSources.length + " sources fetched, all empty/failed.",
    findings: [],
    refuted: [],
    controversies: [],
    sources: allSources.map(s => ({ url: s.url, quality: s.sourceQuality, type: s.sourceType, angle: s.angle, claimCount: 0 })),
    stats: {
      anglesScoped: scope.angles.length,
      sourcesFetched: allSources.length,
      claimsExtracted: 0,
      claimsVerified: 0,
      confirmed: 0,
      killed: 0,
      snowballSources: 0,
      afterSynthesis: 0,
      urlDupesDropped: dupes.length,
      preFiltered: preFiltered.length,
      budgetDropped: budgetDropped.length,
      totalAgentCalls: 1 + scope.angles.length + allSources.length
    }
  }
}

// ─── Phase 3: Verify ───
phase("Verify")

const impRank = { central: 0, supporting: 1, tangential: 2 }
const qualRank = { primary: 0, secondary: 1, blog: 2, forum: 3, unreliable: 4 }

const rankedClaims = [...allClaims]
  .sort((a, b) => (impRank[a.importance] - impRank[b.importance]) || (qualRank[a.sourceQuality] - qualRank[b.sourceQuality]))
  .slice(0, MAX_VERIFY_CLAIMS)

log("Verifying top " + rankedClaims.length + " claims")

let voted = await parallel(
  rankedClaims.map(claim => () =>
    parallel(
      Array.from({ length: VOTES_PER_CLAIM }, (_, v) => () =>
        agent(VERIFY_PROMPT(claim, v), {
          label: "v" + v + ":" + claim.claim.slice(0, 40),
          phase: "Verify",
          schema: VERDICT_SCHEMA,
        }).catch(e => {
          log("verify vote failed: " + (e.message || e))
          return null
        })
      )
    ).then(verdicts => {
      const valid = verdicts.filter(Boolean)
      const refuted = valid.filter(v => v.refuted).length
      const abstained = VOTES_PER_CLAIM - valid.length
      const survives = valid.length >= REFUTATIONS_REQUIRED && refuted < REFUTATIONS_REQUIRED
      const borderline = survives && refuted === 1 && valid.some(v => !v.refuted && v.confidence === "low")
      log("\"" + claim.claim.slice(0, 50) + "…\": " + (valid.length - refuted) + "-" + refuted + (abstained > 0 ? " (" + abstained + " abstain)" : "") + " " + (survives ? (borderline ? "?" : "✓") : "✗"))
      return { ...claim, verdicts: valid, refutedVotes: refuted, survives, borderline }
    })
  )
)

// Follow-up verification for borderline claims
const borderlineClaims = voted.filter(c => c.borderline)
if (borderlineClaims.length > 0 && MAX_FOLLOW_UP_ROUNDS > 0) {
  phase("Verify Follow-up")
  log("Running follow-up verification for " + borderlineClaims.length + " borderline claims")
  const followUpVerdicts = await parallel(
    borderlineClaims.map(claim => () =>
      agent(FOLLOW_UP_PROMPT(claim), {
        label: "followup:" + claim.claim.slice(0, 40),
        phase: "Verify",
        schema: VERDICT_SCHEMA,
      }).catch(e => {
        log("follow-up failed: " + (e.message || e))
        return null
      })
    )
  )

  const followUpByClaim = new Map()
  borderlineClaims.forEach((claim, i) => followUpByClaim.set(claim.claim + claim.sourceUrl, followUpVerdicts[i]))

  voted = voted.map(claim => {
    if (!claim.borderline) return claim
    const extra = followUpByClaim.get(claim.claim + claim.sourceUrl)
    if (!extra) return { ...claim, borderline: false }
    const newVerdicts = [...claim.verdicts, extra]
    const refuted = newVerdicts.filter(v => v.refuted).length
    const survives = newVerdicts.length >= REFUTATIONS_REQUIRED && refuted < REFUTATIONS_REQUIRED
    return { ...claim, verdicts: newVerdicts, refutedVotes: refuted, survives, borderline: false }
  })
}

const confirmed = voted.filter(c => c.survives)
const killed = voted.filter(c => !c.survives)
log("Verify done: " + voted.length + " claims → " + confirmed.length + " confirmed, " + killed.length + " killed")

if (confirmed.length === 0) {
  return {
    summary: "All " + voted.length + " claims refuted by adversarial verification. Research inconclusive — sources may be low-quality or claims overstated.",
    findings: [],
    refuted: killed.map(c => ({ claim: c.claim, source: c.sourceUrl, vote: (c.verdicts.length - c.refutedVotes) + "-" + c.refutedVotes, reason: (c.verdicts.find(v => v.refuted) || {}).reason })),
    controversies: [],
    sources: allSources.map(s => ({ url: s.url, quality: s.sourceQuality, type: s.sourceType, angle: s.angle, claimCount: s.claims.length })),
    stats: {
      anglesScoped: scope.angles.length,
      sourcesFetched: allSources.length,
      claimsExtracted: allClaims.length,
      claimsVerified: voted.length,
      confirmed: 0,
      killed: killed.length,
      snowballSources: 0,
      afterSynthesis: 0,
      urlDupesDropped: dupes.length,
      preFiltered: preFiltered.length,
      budgetDropped: budgetDropped.length,
      totalAgentCalls: 1 + scope.angles.length + allSources.length + (voted.length * VOTES_PER_CLAIM) + (borderlineClaims.length * MAX_FOLLOW_UP_ROUNDS)
    }
  }
}

// ─── Phase 4: Snowball Cross-Check ───
phase("Snowball")

// Distribute up to MAX_FOLLOW_UP_SOURCES across confirmed claims, prioritizing central claims
const snowballTargets = [...confirmed]
  .sort((a, b) => impRank[a.importance] - impRank[b.importance])
  .slice(0, MAX_FOLLOW_UP_SOURCES)

const snowballResults = await parallel(
  snowballTargets.map(claim => () =>
    agent(SNOWBALL_PROMPT(claim), {
      label: "snowball:" + claim.claim.slice(0, 40),
      phase: "Snowball",
      schema: SNOWBALL_SCHEMA,
    }).then(result => {
      if (!result) return null
      return {
        targetClaim: claim.claim,
        targetSource: claim.sourceUrl,
        ...result
      }
    }).catch(e => {
      log("snowball failed: " + (e.message || e))
      return null
    })
  )
)

const snowballSources = snowballResults.filter(Boolean)
const supportsCount = snowballSources.filter(s => s.stance === "supports").length
const contradictsCount = snowballSources.filter(s => s.stance === "contradicts").length
const neutralCount = snowballSources.filter(s => s.stance === "neutral").length
log("Snowball: " + snowballSources.length + " follow-up sources, " + supportsCount + " supports, " + contradictsCount + " contradicts, " + neutralCount + " neutral")

// Update confidence of confirmed claims based on snowball
const snowballByClaim = new Map()
snowballSources.forEach(s => {
  const key = s.targetClaim + s.targetSource
  if (!snowballByClaim.has(key)) snowballByClaim.set(key, [])
  snowballByClaim.get(key).push(s)
})

const confirmedWithSnowball = confirmed.map(c => {
  const snowball = snowballByClaim.get(c.claim + c.sourceUrl) || []
  return { ...c, snowball }
})

// ─── Phase 5: Synthesize ───
phase("Synthesize")

const confRank = { high: 0, medium: 1, low: 2 }

const block = confirmedWithSnowball.map((c, i) => {
  const best = c.verdicts.filter(v => !v.refuted).sort((a, b) => confRank[a.confidence] - confRank[b.confidence])[0] || c.verdicts[0]
  const snowballSummary = c.snowball.length > 0
    ? c.snowball.map(s => s.stance + " — " + (s.url || "source")).join("; ")
    : "none"
  return "### [" + i + "] " + c.claim + "\n" +
    "Vote: " + (c.verdicts.length - c.refutedVotes) + "-" + c.refutedVotes + " · Source: " + c.sourceUrl + " (" + c.sourceQuality + ")\n" +
    "Quote: \"" + c.quote + "\"\n" +
    "Qualifications: " + (c.qualifications || []).join("; ") + "\n" +
    "Snowball: " + snowballSummary + "\n" +
    "Verifier evidence (" + best.confidence + "): " + best.evidence + "\n"
}).join("\n")

const killedBlock = killed.length > 0
  ? "\n## Refuted claims (for transparency)\n" +
    killed.map(c => "- \"" + c.claim + "\" (" + c.sourceUrl + ", vote " + (c.verdicts.length - c.refutedVotes) + "-" + c.refutedVotes + ", reason: " + ((c.verdicts.find(v => v.refuted) || {}).reason || "N/A") + ")").join("\n")
  : ""

const report = await agent(
  "## Synthesis: research report\n\n" +
  "**Question:** " + QUESTION + "\n\n" +
  confirmed.length + " claims survived adversarial verification. " + snowballSources.length + " additional sources were used for cross-checking. Merge semantic duplicates and synthesize.\n\n" +
  "## Confirmed claims\n" + block + "\n" + killedBlock + "\n\n" +
  "1. Merge semantic duplicates — combine claims that say the same thing and merge their sources.\n" +
  "2. Group related claims into coherent findings. Each finding should directly address the research question.\n" +
  "3. Identify controversies — where sources disagree, present both sides with evidence and quality.\n" +
  "4. Assign confidence per finding: high (multiple independent primary sources, unanimous votes, snowball support), medium (secondary sources or split votes), low (single source or blog-quality), disputed (credible sources contradict).\n" +
  "5. Write a 3-5 sentence executive summary answering the research question.\n" +
  "6. Note caveats: uncertainties, weak sources, time-sensitivity, omitted qualifications.\n" +
  "7. List 3-5 open questions.\n" +
  "8. List 1-3 actionable next research steps.\n\nStructured output only.",
  { label: "synthesize", schema: REPORT_SCHEMA }
)

const baseStats = {
  anglesScoped: scope.angles.length,
  sourcesFetched: allSources.length,
  claimsExtracted: allClaims.length,
  claimsVerified: voted.length,
  confirmed: confirmed.length,
  killed: killed.length,
  snowballSources: snowballSources.length,
  afterSynthesis: 0,
  urlDupesDropped: dupes.length,
  preFiltered: preFiltered.length,
  budgetDropped: budgetDropped.length,
}

if (!report) {
  return {
    summary: "Synthesis step was skipped or failed — returning " + confirmed.length + " verified claims unmerged.",
    confirmed: confirmed.map(c => ({ claim: c.claim, source: c.sourceUrl, quote: c.quote, vote: (c.verdicts.length - c.refutedVotes) + "-" + c.refutedVotes })),
    refuted: killed.map(c => ({ claim: c.claim, source: c.sourceUrl, vote: (c.verdicts.length - c.refutedVotes) + "-" + c.refutedVotes, reason: (c.verdicts.find(v => v.refuted) || {}).reason })),
    controversies: [],
    sources: allSources.map(s => ({ url: s.url, quality: s.sourceQuality, type: s.sourceType, angle: s.angle, claimCount: s.claims.length })),
    snowballSources,
    stats: {
      ...baseStats,
      totalAgentCalls: 1 + scope.angles.length + allSources.length + (voted.length * VOTES_PER_CLAIM) + (borderlineClaims.length * MAX_FOLLOW_UP_ROUNDS) + snowballTargets.length + 1
    }
  }
}

return {
  ...report,
  refuted: killed.map(c => ({ claim: c.claim, source: c.sourceUrl, vote: (c.verdicts.length - c.refutedVotes) + "-" + c.refutedVotes, reason: (c.verdicts.find(v => v.refuted) || {}).reason })),
  sources: allSources.map(s => ({ url: s.url, quality: s.sourceQuality, type: s.sourceType, angle: s.angle, claimCount: s.claims.length })),
  snowballSources,
  stats: {
    ...baseStats,
    afterSynthesis: (report.findings || []).length,
    totalAgentCalls: 1 + scope.angles.length + allSources.length + (voted.length * VOTES_PER_CLAIM) + (borderlineClaims.length * MAX_FOLLOW_UP_ROUNDS) + snowballTargets.length + 1
  }
}
