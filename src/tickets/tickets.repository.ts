import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Raw, Repository } from 'typeorm';
import { Ticket, TicketPriority, TicketStatus } from './ticket.entity';
import {
  OffsetPaginatedResult,
  OffsetPaginationParams,
} from '../common/pagination';

type TicketFilter = {
  status?: TicketStatus;
  priority?: TicketPriority;
  tag?: string;
};

@Injectable()
export class TicketsRepository {
  constructor(
    @InjectRepository(Ticket) private readonly repo: Repository<Ticket>,
  ) {}

  async findAll(filter: TicketFilter = {}): Promise<Ticket[]> {
    const tickets = await this.repo.find({
      where: this.buildWhere(filter),
      order: this.order(),
    });
    tickets.forEach((t) => this.sortComments(t));
    return tickets;
  }

  // Pagination is applied after filtering: `where` narrows the set first,
  // then skip/take windows into it, so offset/limit are always relative to
  // the filtered result. Ordering includes `id` as a tie-breaker so the
  // sequence is stable across pages — the same property a future
  // cursor-based strategy would rely on.
  async findPage(
    filter: TicketFilter,
    pagination: OffsetPaginationParams,
  ): Promise<OffsetPaginatedResult<Ticket>> {
    const [tickets, total] = await this.repo.findAndCount({
      where: this.buildWhere(filter),
      order: this.order(),
      skip: pagination.offset,
      take: pagination.limit,
    });
    tickets.forEach((t) => this.sortComments(t));
    return {
      items: tickets,
      total,
      limit: pagination.limit,
      offset: pagination.offset,
    };
  }

  private buildWhere(filter: TicketFilter): Record<string, unknown> {
    const where: Record<string, unknown> = {};
    if (filter.status) where.status = filter.status;
    if (filter.priority) where.priority = filter.priority;
    // tags is stored comma-delimited with leading/trailing commas
    // (see ticket.entity.ts's tagsTransformer), so this LIKE only ever
    // matches a whole tag, never a substring of a neighboring one. `Raw`
    // is used (not `Like`) because TypeORM re-applies the column's array
    // transformer to `Like`'s value, which breaks on a plain string.
    if (filter.tag) {
      where.tags = Raw((alias) => `${alias} LIKE :tagPattern`, {
        tagPattern: `%,${filter.tag},%`,
      });
    }
    return where;
  }

  private order(): Record<string, 'ASC' | 'DESC'> {
    return { createdAt: 'ASC', id: 'ASC' };
  }

  async findById(id: string): Promise<Ticket | null> {
    const ticket = await this.repo.findOne({ where: { id } });
    if (ticket) this.sortComments(ticket);
    return ticket;
  }

  async save(ticket: Ticket): Promise<Ticket> {
    ticket.updatedAt = new Date().toISOString();
    const saved = await this.repo.save(ticket);
    this.sortComments(saved);
    return saved;
  }

  private sortComments(ticket: Ticket): void {
    ticket.comments?.sort((a, b) => a.seq - b.seq);
  }
}
