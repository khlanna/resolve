# Interrogation — canned-responses-tags.md v1

Pass over the first draft looking for undefined transitions, missing
edges, and conflicts with existing code/conventions, before any test or
implementation code exists.

1. **Load-bearing: `AuditEntry.ticketId` is `NOT NULL`.** CLAUDE.md says
   "every mutation... calls `AuditService.record`," and v1 didn't say
   whether creating a canned response (AC1) is audited. But
   `AuditEntry.ticketId` (`src/audit/audit-entry.entity.ts:15`) is a
   required `varchar` — canned responses aren't ticket-scoped, so there's
   no `ticketId` to record against. `src/audit/` is a frozen module (hook
   blocks edits), so widening the schema isn't an option here. **Fix**:
   spec must say explicitly that canned response creation is *not*
   written to the audit trail, and why — otherwise whoever implements this
   either invents a fake `ticketId` or silently skips the audit call with
   no record of the decision.

2. **Double audit-entry risk.** Applying a canned response creates a
   `TicketComment` — the same underlying action `addComment` performs,
   which fires `'ticket.commented'`. The invariant says "exactly one audit
   entry" but v1 never says the apply path must *skip* the
   `'ticket.commented'` action and use only
   `'ticket.canned_response_applied'`. An implementer copying
   `addComment`'s pattern could easily emit both. **Fix**: make this
   exclusion explicit as its own AC.

3. **404 precedence undefined.** `POST
   /tickets/:id/canned-responses/:cannedResponseId/apply` has two ids that
   can each be invalid. AC7/AC8 (v1) don't say which check runs first, so
   two implementations could disagree on which 404 body a caller with both
   ids wrong receives. **Fix**: ticket lookup first, matching
   `addComment`'s existing `findById`-then-validate order.

4. **Validation order for `tags` on ticket creation is unstated.** `create()`
   already validates `subject` → `description` → `customerEmail` →
   `priority` in sequence, throwing on the first failure. v1 doesn't say
   where `tags` validation slots in, so a request with both an invalid
   `customerEmail` and an invalid `tags` array has an undefined winning
   error. **Fix**: tags validated last, after the four existing checks.

5. **`tags` type validation missing entirely.** v1's AC10 assumes `tags` is
   already `string[]`. Nothing says what happens if it's a string, a
   number, an array containing a number/object, or `null`. **Fix**: add an
   explicit AC — non-array, or array with any non-string element, is `400`
   naming `tags`.

6. **Order between "empty tag" and "too many tags" checks.** If a caller
   sends 11 tags and one of them is `"   "`, which 400 fires? v1 left this
   open. **Fix**: per-item emptiness checked before the count check (a
   malformed single entry is a more specific error than "too many").

7. **`POST /tickets/:id/tags` with a missing `tags` key** (`{}`) isn't
   covered by any AC in v1 — falls through the cracks between "replace"
   and "validate." **Fix**: explicit AC, same `400` naming `tags` as the
   creation-time checks.

8. **Status gating for the tags endpoint is asymmetric with everything
   else in the spec.** AC9 (v1) explicitly decided applying a canned
   response ignores ticket status. Tag replacement has no equivalent
   statement — an implementer could reasonably assume tags should be
   frozen on `closed` tickets (unlike comments), since tags plausibly
   affect triage/reporting. This is a real fork, not just an omission.
   **Fix**: decide explicitly (chose: unrestricted, matching comments) and
   say so as its own AC, not left implicit by silence.

9. **`GET /canned-responses` has no pagination story.** Every other list
   endpoint in the app (`GET /tickets`) goes through
   `parseOffsetPagination` with `MAX_PAGE_LIMIT`. v1's AC4 just says
   "returns all." That's fine at demo scale but is a real inconsistency
   with the rest of the API surface. **Fix**: keep unpaginated for v0, but
   move it to Open Questions instead of leaving it as a silent gap.

10. **`?tag=` query value isn't trimmed, only lowercased (v1 AC16).** A
    tag stored as `"vip"` (already trimmed/lowercased at write time per
    AC10) won't match `?tag=%20vip` under a lowercase-only comparison.
    **Fix**: trim the query value too, so read-side normalization matches
    write-side normalization.

11. **Tag filter's interaction with `limit`/`offset` is unstated.**
    CLAUDE.md's pagination contract says offset/limit are relative to the
    *filtered* set. v1 never says the `tag` filter participates in that
    contract the same way `status`/`priority` do — worth being explicit
    since it's a repository-layer behavior a test should pin down.
    **Fix**: fold into the combinable-filters AC.

12. **Does applying a canned response bump `ticket.updatedAt`?** Implied
    by reusing the repository's `save()` (which always stamps
    `updatedAt`), but v1 never says so where a reader would check it.
    **Fix**: state it explicitly in the apply AC rather than leaving it as
    an inference from implementation.

## Not fixing (staying as Open Questions / Non-Goals)

- Per-tag max length / character allowlist — no evidence it's needed yet;
  leaving unrestricted is a legitimate scope call, not a gap.
- Canned response name uniqueness — same; no requirement in the brief.
- Multi-value `?tag=` filtering — explicitly out of scope per the brief.

All twelve numbered findings above are folded into
`canned-responses-tags.md` v2 as new/reworded AC. Nothing here was left
unresolved by silence — the ones judged genuinely open are now in that
file's Open Questions section, not absent from it.
