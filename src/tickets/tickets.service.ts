import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TicketsRepository } from './tickets.repository';
import { AuditService } from '../audit/audit.service';
import { Ticket, TicketPriority, TicketStatus } from './ticket.entity';
import { TicketComment } from './ticket-comment.entity';
import { newId } from '../common/ids';
import {
  DEFAULT_PAGE_LIMIT,
  OffsetPaginatedResult,
  OffsetPaginationParams,
} from '../common/pagination';
import { CannedResponsesRepository } from '../canned-responses/canned-responses.repository';

const PRIORITIES: TicketPriority[] = ['low', 'normal', 'high', 'urgent'];
const MAX_TAGS = 10;

// Shared by ticket creation and POST /tickets/:id/tags: type-check, then
// per-item trim/lowercase/emptiness, then the max-count check — in that
// order, so the most specific error always wins (spec AC14-AC16).
function normalizeTagArray(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.some((t) => typeof t !== 'string')) {
    throw new BadRequestException('tags must be an array of strings');
  }
  const normalized: string[] = [];
  for (const tag of raw as string[]) {
    const trimmed = tag.trim().toLowerCase();
    if (!trimmed) {
      throw new BadRequestException('tags must not contain empty or whitespace-only values');
    }
    if (!normalized.includes(trimmed)) normalized.push(trimmed);
  }
  if (normalized.length > MAX_TAGS) {
    throw new BadRequestException(`tags must contain at most ${MAX_TAGS} unique values`);
  }
  return normalized;
}

export const ALLOWED_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  new: ['open'],
  open: ['in_progress'],
  in_progress: ['waiting_customer', 'resolved'],
  waiting_customer: ['in_progress'],
  resolved: ['closed'],
  closed: [],
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Injectable()
export class TicketsService {
  constructor(
    private readonly tickets: TicketsRepository,
    private readonly audit: AuditService,
    private readonly cannedResponses: CannedResponsesRepository,
  ) {}

  async create(
    actor: string,
    input: {
      subject?: string;
      description?: string;
      customerEmail?: string;
      priority?: string;
      tags?: unknown;
    },
  ): Promise<Ticket> {
    if (!input.subject?.trim()) {
      throw new BadRequestException('subject must be a non-empty string');
    }
    if (!input.description?.trim()) {
      throw new BadRequestException('description must be a non-empty string');
    }
    if (!input.customerEmail || !EMAIL_RE.test(input.customerEmail)) {
      throw new BadRequestException('customerEmail must be a valid email address');
    }
    if (!PRIORITIES.includes(input.priority as TicketPriority)) {
      throw new BadRequestException(
        `priority must be one of: ${PRIORITIES.join(', ')}`,
      );
    }
    const tags = input.tags === undefined ? [] : normalizeTagArray(input.tags);

    const now = new Date().toISOString();
    const ticket = new Ticket();
    ticket.id = newId('tkt');
    ticket.subject = input.subject.trim();
    ticket.description = input.description.trim();
    ticket.customerEmail = input.customerEmail;
    ticket.priority = input.priority as TicketPriority;
    ticket.status = 'new';
    ticket.comments = [];
    ticket.createdAt = now;
    ticket.updatedAt = now;
    ticket.resolvedAt = null;
    ticket.tags = tags;

    await this.tickets.save(ticket);
    await this.audit.record(actor, 'ticket.created', ticket.id, {
      subject: ticket.subject,
      priority: ticket.priority,
      tags: ticket.tags,
    });
    return ticket;
  }

  async changeStatus(actor: string, id: string, to?: string): Promise<Ticket> {
    const ticket = await this.findById(id);
    const allowed = ALLOWED_TRANSITIONS[ticket.status];
    if (!to || !allowed.includes(to as TicketStatus)) {
      throw new BadRequestException(
        `cannot move ticket from '${ticket.status}' to '${to}'; allowed: ${
          allowed.length ? allowed.join(', ') : '(none — terminal state)'
        }`,
      );
    }
    const from = ticket.status;
    ticket.status = to as TicketStatus;
    if (ticket.status === 'resolved') {
      ticket.resolvedAt = new Date().toISOString();
    }
    await this.tickets.save(ticket);
    await this.audit.record(actor, 'ticket.status_changed', ticket.id, {
      from,
      to,
    });
    return ticket;
  }

  async addComment(
    actor: string,
    id: string,
    input: { author?: string; body?: string; internal?: boolean },
  ): Promise<TicketComment> {
    const ticket = await this.findById(id);
    if (!input.author?.trim()) {
      throw new BadRequestException('author must be a non-empty string');
    }
    if (!input.body?.trim()) {
      throw new BadRequestException('body must be a non-empty string');
    }
    const comment = new TicketComment();
    comment.id = newId('cmt');
    comment.author = input.author.trim();
    comment.body = input.body.trim();
    comment.internal = input.internal === true;
    comment.at = new Date().toISOString();

    ticket.comments.push(comment);
    await this.tickets.save(ticket);
    await this.audit.record(actor, 'ticket.commented', ticket.id, {
      commentId: comment.id,
      internal: comment.internal,
    });
    return comment;
  }

  async findAll(
    filter: { status?: TicketStatus; priority?: TicketPriority; tag?: string } = {},
    pagination: OffsetPaginationParams = {
      limit: DEFAULT_PAGE_LIMIT,
      offset: 0,
    },
  ): Promise<OffsetPaginatedResult<Ticket>> {
    const normalized = {
      ...filter,
      tag: filter.tag?.trim().toLowerCase() || undefined,
    };
    return this.tickets.findPage(normalized, pagination);
  }

  async findById(id: string): Promise<Ticket> {
    const ticket = await this.tickets.findById(id);
    if (!ticket) throw new NotFoundException(`ticket ${id} not found`);
    return ticket;
  }

  async applyCannedResponse(
    actor: string,
    ticketId: string,
    cannedResponseId: string,
  ): Promise<TicketComment> {
    const ticket = await this.findById(ticketId);
    const cannedResponse = await this.cannedResponses.findById(cannedResponseId);
    if (!cannedResponse) {
      throw new NotFoundException(`canned response ${cannedResponseId} not found`);
    }

    const comment = new TicketComment();
    comment.id = newId('cmt');
    comment.author = actor;
    comment.body = cannedResponse.body;
    comment.internal = false;
    comment.at = new Date().toISOString();

    ticket.comments.push(comment);
    await this.tickets.save(ticket);
    await this.audit.record(actor, 'ticket.canned_response_applied', ticket.id, {
      cannedResponseId: cannedResponse.id,
      commentId: comment.id,
    });
    return comment;
  }

  async setTags(actor: string, id: string, tagsInput: unknown): Promise<Ticket> {
    const ticket = await this.findById(id);
    const to = normalizeTagArray(tagsInput);
    const from = ticket.tags;

    ticket.tags = to;
    await this.tickets.save(ticket);
    await this.audit.record(actor, 'ticket.tags_changed', ticket.id, { from, to });
    return ticket;
  }
}
