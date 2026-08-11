# Canned Responses & Ticket Tags

## Context

Agents answering tickets retype the same replies constantly ("thanks, we're
looking into it", "please attach a screenshot"). Canned responses let an
agent save a reusable reply and post it to a ticket as a comment in one
call. Tags let agents/triage classify tickets with free-form labels and
filter `GET /tickets` by them, alongside the existing `status`/`priority`
filters. Both features build on the existing `tickets` module — no new
modules, no changes to the status machine or the audit module.

## Invariants

- A canned response's body is copied verbatim into the new comment at the
  moment it's applied. There is no templating/interpolation.
- A ticket's `tags` are always stored lowercase, trimmed, and deduplicated
  — never as submitted if submitted with different casing/whitespace/dupes.
- A ticket has at most 10 tags at any time.
- Every mutation that touches a *ticket* (applying a canned response,
  changing tags) produces exactly one audit entry, per the existing
  `AuditService.record` convention. Canned response creation is the one
  exception — see AC10.

## Non-Goals

- Editing or deleting canned responses (create + list only).
- Incremental tag add/remove endpoints (tag updates are full-set replace).
- Multi-value tag filtering (`?tag=a&tag=b`) — single value only.
- Variable interpolation in canned response bodies.
- Marking a canned-response-applied comment `internal: true` — it's always
  a customer-facing comment.
- Canned response categories, search, or usage counts.
- Pagination on `GET /canned-responses` (see Open Questions).

## Acceptance Criteria

### Canned responses

- **AC1** — `POST /canned-responses` with a non-empty `name` and non-empty
  `body` (both trimmed) creates a canned response and returns it with an
  `id`, `createdAt`, `updatedAt`.
- **AC2** — `POST /canned-responses` with a missing or empty/whitespace-only
  `name` returns `400` naming `name`.
- **AC3** — `POST /canned-responses` with a missing or empty/whitespace-only
  `body` returns `400` naming `body`.
- **AC4** — `GET /canned-responses` returns all canned responses ordered by
  `createdAt` ascending, unpaginated.
- **AC5** — `POST /tickets/:id/canned-responses/:cannedResponseId/apply`
  looks up the ticket first: if it doesn't exist, returns `404` — checked
  before the canned response id, so a request with both ids wrong reports
  the ticket 404 (mirrors `addComment`'s existing `findById`-then-validate
  order).
- **AC6** — Given an existing ticket, if the `cannedResponseId` doesn't
  exist, returns `404`.
- **AC7** — Given both exist, creates a new comment on the ticket whose
  `body` equals the canned response's `body` verbatim, `author` equals the
  `X-Actor` header (default `'api'`), and `internal` is `false`. Returns
  the created comment. The ticket's `updatedAt` is stamped, same as any
  other write through the repository's `save()`.
- **AC8** — AC7's action records exactly one audit entry: action
  `'ticket.canned_response_applied'`, details `{ cannedResponseId,
  commentId }`. It does **not** additionally emit `'ticket.commented'` —
  the two actions are mutually exclusive for this endpoint.
- **AC9** — Applying a canned response is allowed regardless of the
  ticket's current status (including `resolved`/`closed`) — consistent
  with `addComment`, which has no status gating.
- **AC10** — Creating a canned response (AC1) does **not** write to the
  ticket audit trail. `AuditEntry.ticketId` is a required column and
  canned responses aren't ticket-scoped, so there is nothing to record
  against; `src/audit/` is a frozen module and out of scope to change.

### Tags

- **AC11** — `POST /tickets` accepts an optional `tags` array of strings;
  the stored ticket's `tags` are the input lowercased, trimmed, and
  deduplicated.
- **AC12** — `POST /tickets` omitting `tags` creates a ticket with `tags:
  []`.
- **AC13** — Tag validation on `POST /tickets` runs after the existing
  `subject` → `description` → `customerEmail` → `priority` checks, so an
  otherwise-invalid ticket reports one of those errors first, never a tags
  error.
- **AC14** — `POST /tickets` where `tags` is present but not an array, or
  is an array containing a non-string element, returns `400` naming
  `tags`.
- **AC15** — `POST /tickets` where any tag is empty or whitespace-only
  after trim returns `400` naming `tags` — checked before AC16's count
  check.
- **AC16** — `POST /tickets` where the normalized tag set (after
  lowercase/trim/dedupe) has more than 10 entries returns `400` naming
  `tags`.
- **AC17** — `ticket.created` audit details include the normalized `tags`
  array.
- **AC18** — `POST /tickets/:id/tags` with `{ tags: string[] }` replaces
  the ticket's full tag set, applying the same normalization (AC11) and
  validation (AC14, AC15, AC16) as ticket creation, and stamps
  `updatedAt`. Returns the updated ticket.
- **AC19** — `POST /tickets/:id/tags` where the body is missing `tags` or
  `tags` is not an array returns `400` naming `tags` (same rule as AC14,
  applied here too).
- **AC20** — `POST /tickets/:id/tags` records an audit entry with action
  `'ticket.tags_changed'` and details `{ from, to }` (both arrays of the
  normalized tag strings).
- **AC21** — `POST /tickets/:id/tags` on a ticket id that doesn't exist
  returns `404`.
- **AC22** — `POST /tickets/:id/tags` is allowed regardless of the
  ticket's current status — same rationale as AC9.
- **AC23** — `GET /tickets?tag=<value>` returns only tickets whose `tags`
  include `<value>` lowercased **and trimmed** before matching (so the
  read side normalizes the same way the write side does).
- **AC24** — `GET /tickets?tag=<value>&status=<x>&priority=<y>` combines
  the tag filter with the existing `status` and `priority` filters using
  AND semantics, and participates in offset pagination the same way those
  filters do — `limit`/`offset` are relative to the tag-filtered set.
- **AC25** — `GET /tickets?tag=<value>` with no matching tickets returns
  `items: []` and `total: 0` (not a `404`).

## Constraints

- Canned responses and tag changes go through the module's repository
  layer only — no direct TypeORM `DataSource`/`Repository` access from
  services, per the existing layering rule.
- `tags` storage must behave identically on SQLite (tests, `better-sqlite3`)
  and PostgreSQL (runtime), matching the dialect-neutral design already
  used for date fields.
- New ids (`CannedResponse.id`) follow the existing `newId(prefix)`
  convention used for tickets (`tkt_`) and comments (`cmt_`).

## Open Questions

Decisions made below to keep scope tight; flagging each explicitly rather
than leaving it implicit.

- **`GET /canned-responses` pagination**: unpaginated in v0 (AC4). Fine at
  current scale; would need the same `parseOffsetPagination` treatment as
  `GET /tickets` if the list grows large.
- **Tag update semantics**: `POST /tickets/:id/tags` fully replaces the tag
  set rather than adding/removing individual tags, to keep the endpoint
  surface small. Add/remove-by-name is a plausible v1 follow-up if agents
  find full-replace error-prone (races between two agents tagging the same
  ticket).
- **Tag character set / length**: no restriction beyond
  non-empty-after-trim. Not validating a max length per tag or a character
  allowlist (e.g. spaces are permitted in a tag) — could be tightened later
  if garbage tags show up in practice.
- **Canned response name uniqueness**: not enforced in v0. Duplicate names
  are allowed; the id is the only stable identifier.
- **Canned response lifecycle**: no edit/delete endpoint. A mistake means
  creating a corrected canned response and leaving the old one; cleanup is
  out of scope for v0.
- **Multi-tag filtering**: only one `?tag=` value is supported per request;
  filtering by multiple tags (AND or OR) is deferred.
