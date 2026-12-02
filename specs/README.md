# Specifications

Features are organized in 3 stages:

## 📋 `backlog/`
Unvalidated ideas. Format: `[NNNN]_FEATURE_NAME.md` or `[NNNN]_SPEC_NAME.md`

Every SPEC must pass `/prompt-score` (≥7/10) before moving to `active/`.

## 🚀 `active/`
SPECs under development (during `/orchestrate-feature`).

When complete, move to `completed/`.

## ✅ `completed/`
Finished SPECs with:
- ✅ Code implemented
- ✅ Tests passing
- ✅ Documentation updated
- ✅ Retrospective documented

---

## Numbering

All SPECs use incremental numbering:

```
0001_SPEC_ArchitectureFoundation.md
0002_FEATURE_BLEConnectionManager.md
0003_FEATURE_UDSProtocolHandler.md
...
```

**Advantages**:
- Quick reference: "Work on 0006" vs a long name
- Automatic chronological order
- Easy tracking in commits

---

## SPEC Template

See `CLAUDE.md §5` for the full template.

Critical sections:
- Objective (1 clear sentence)
- Functional Requirements (RF1, RF2, ...)
- Acceptance Criteria (CA1, CA2, ...)
- Architectural Constraints (SOLID, Clean Arch)
- Affected Files
- Required Tests

---

## Workflow

```
Create idea → Write SPEC → /prompt-score → Move to active/
    ↓
    /orchestrate-feature [NNNN]
    ↓
    Code + Tests + Docs → Review ✓
    ↓
    Move to completed/ → Next SPEC
```

---

**First SPEC**: 0001_SPEC_ArchitectureFoundation.md ← Start here
