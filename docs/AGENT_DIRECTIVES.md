---
title: "Agent Operating Directives & Guardrails"
date: 2026-12-01
tags:
  - directives
  - guardrails
  - engineering-standards
  - smartgarden
---

# Agent Operating Directives & Guardrails

This document defines the binding execution rules, Git safety policies, and verification standards for **SmartGarden-BRIN-DigitalTwin**.

## 1. Mandatory Git Safety Rules
1. **No Automatic `git push`:** Never push to remote branches without explicit user approval.
2. **No Destructive History Rewrites:** Never run `git reset --hard` or `git rebase -i` without user approval.
3. **Local Snapshots:** Create a pre-work snapshot before major edits and a post-work snapshot after all tests and builds pass.

## 2. Language & Privacy Standards
- All source code, comments, docstrings, UI labels, and documentation must be written in **English**.
- Never commit personal paths (`%USERPROFILE%` / `$HOME` only), credentials, or API keys.

## 3. Verification Gate
- **Frontend:** `npm run lint && npm run build` must pass with 0 errors.
- **Backend:** `pytest backend/tests` must pass 100%.
