# Deep Research Skill (Maximum-Coverage Mode)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![GitHub Repository](https://img.shields.io/badge/GitHub-cd4374%2Fskill--deep--research-blue?logo=github)](https://github.com/cd4374/skill-deep-research)

An autonomous, multi-phase **Deep Research Harness** designed for AI Agents (such as Antigravity, Claude Code, and other LLM Agent workflows). 

It executes a sequential, stateful prompt chain to deliver maximum-coverage, multi-perspective, adversarially verified research reports with source attribution and evidentiary rigor.

---

## 🌟 Key Features

- 🌐 **7-Angle Fan-Out Search**: Automatically decomposes any research topic into 7 distinct perspectives (academic, recent developments, contrarian/skeptical, industry practitioner, regulatory/ethical, historical baseline, and primary angle).
- 🔍 **Adversarial Claim Verification**: Extracts falsifiable claims and runs independent verification checks (3 votes per claim) to filter out hallucinations and unverified assumptions.
- ❄️ **Snowball Cross-Checking**: Recursively fetches cited sources, counter-claims, and foundational references for deep-dive validation.
- 📊 **Evidentiary Rigor & Stats**: Emits structured research metadata, citation mapping, and confidence scoring alongside the final synthesized report.
- ⚡ **No Compromise on Quality**: Designed explicitly for quality-first deep research without artificial token or truncation limits.

---

## 📁 Repository Structure

```
.
├── SKILL.md                          # Main Skill specification and prompt chain workflow
├── original-workflow-extracted.js    # Reference port of Claude Code Workflow logic
└── README.md                         # Project documentation
```

---

## ⚙️ Configuration Defaults

| Parameter | Default Value | Description |
| :--- | :--- | :--- |
| `SEARCH_ANGLES` | `7` | Complementary search angles |
| `RESULTS_PER_ANGLE` | `8–10` | Search results per angle |
| `MAX_FETCH` | `25` | Maximum distinct sources to fetch & extract |
| `CLAIMS_PER_SOURCE` | `3–7` | Falsifiable claims per source |
| `MAX_VERIFY_CLAIMS` | `50` | Top claims sent to adversarial verification |
| `VOTES_PER_CLAIM` | `3` | Independent adversarial voters per claim |

---

## 🚀 Workflow Phases

1. **Phase 0 — Scope**: Question decomposition into 7 strategic search angles.
2. **Phase 1 — Broad Search**: Fan-out multi-query web search & URL deduplication.
3. **Phase 2 — Fetch & Extract**: Full page content retrieval, claim extraction & limitation tagging.
4. **Phase 3 — Adversarial Verification**: Claim-by-claim verification & refutation checks.
5. **Phase 4 — Snowballing**: Recursive citation expansion and targeted follow-up search.
6. **Phase 5 — Synthesis**: Deep multi-perspective report drafting with direct source attribution.
7. **Phase 6 — Audit**: Stats emission and final verification checklist.

---

## 📥 Installation & Usage

### 1. Agent Skill Registration
Copy `SKILL.md` into your agent skills folder (e.g., `.agents/skills/deep-research/SKILL.md` or `.claude/skills/deep-research/SKILL.md`).

### 2. Invocation
Trigger the skill via command or direct intent:

```bash
/deep-research <your research question or topic>
```

---

## 📄 License

MIT License. Feel free to use, modify, and integrate into your agent tools!
