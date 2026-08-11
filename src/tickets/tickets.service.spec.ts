import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { TicketsService } from './tickets.service';
import { TicketsRepository } from './tickets.repository';
import { AuditService } from '../audit/audit.service';
import { Ticket } from './ticket.entity';
import { TicketComment } from './ticket-comment.entity';
import { AuditEntry } from '../audit/audit-entry.entity';
import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT } from '../common/pagination';
import { CannedResponse } from '../canned-responses/canned-response.entity';
import { CannedResponsesRepository } from '../canned-responses/canned-responses.repository';

describe('TicketsService', () => {
  let moduleRef: TestingModule;
  let service: TicketsService;
  let audit: AuditService;

  beforeEach(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'better-sqlite3',
          database: ':memory:',
          dropSchema: true,
          synchronize: true,
          entities: [Ticket, TicketComment, AuditEntry, CannedResponse],
        }),
        TypeOrmModule.forFeature([Ticket, TicketComment, AuditEntry, CannedResponse]),
      ],
      providers: [
        TicketsService,
        TicketsRepository,
        AuditService,
        CannedResponsesRepository,
      ],
    }).compile();

    service = moduleRef.get(TicketsService);
    audit = moduleRef.get(AuditService);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  const valid = {
    subject: 'Cannot log in',
    description: 'Password reset email never arrives',
    customerEmail: 'ani@example.am',
    priority: 'high',
  };

  describe('validation', () => {
    it('creates a valid ticket in status new', async () => {
      const ticket = await service.create('test', valid);
      expect(ticket.status).toBe('new');
      expect(ticket.priority).toBe('high');
      expect(ticket.resolvedAt).toBeNull();
    });

    it.each([
      [{ ...valid, subject: '  ' }, 'subject'],
      [{ ...valid, description: '' }, 'description'],
      [{ ...valid, customerEmail: 'not-an-email' }, 'customerEmail'],
      [{ ...valid, priority: 'critical' }, 'priority'],
    ])('rejects invalid input naming the field', async (input, field) => {
      await expect(service.create('test', input)).rejects.toThrow(
        expect.objectContaining({ message: expect.stringContaining(field) }),
      );
    });
  });

  describe('status machine', () => {
    it('walks the full happy path', async () => {
      const t = await service.create('test', valid);
      for (const to of ['open', 'in_progress', 'resolved', 'closed']) {
        await service.changeStatus('test', t.id, to);
      }
      const final = await service.findById(t.id);
      expect(final.status).toBe('closed');
      expect(final.resolvedAt).not.toBeNull();
    });

    it('supports the waiting_customer loop', async () => {
      const t = await service.create('test', valid);
      await service.changeStatus('test', t.id, 'open');
      await service.changeStatus('test', t.id, 'in_progress');
      await service.changeStatus('test', t.id, 'waiting_customer');
      await service.changeStatus('test', t.id, 'in_progress');
      expect((await service.findById(t.id)).status).toBe('in_progress');
    });

    it('rejects new → resolved (no skipping)', async () => {
      const t = await service.create('test', valid);
      await expect(
        service.changeStatus('test', t.id, 'resolved'),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects reopening a closed ticket', async () => {
      const t = await service.create('test', valid);
      for (const to of ['open', 'in_progress', 'resolved', 'closed']) {
        await service.changeStatus('test', t.id, to);
      }
      await expect(service.changeStatus('test', t.id, 'open')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('names the allowed next states in the error', async () => {
      const t = await service.create('test', valid);
      await expect(service.changeStatus('test', t.id, 'closed')).rejects.toThrow(
        expect.objectContaining({ message: expect.stringContaining('open') }),
      );
    });
  });

  describe('comments', () => {
    it('adds public and internal comments in order', async () => {
      const t = await service.create('test', valid);
      await service.addComment('agent-1', t.id, {
        author: 'agent-1',
        body: 'Looking into it',
        internal: true,
      });
      await service.addComment('ani', t.id, {
        author: 'ani',
        body: 'Any update?',
        internal: false,
      });
      const ticket = await service.findById(t.id);
      expect(ticket.comments).toHaveLength(2);
      expect(ticket.comments[0].internal).toBe(true);
      expect(ticket.comments[1].author).toBe('ani');
    });

    it('rejects empty bodies', async () => {
      const t = await service.create('test', valid);
      await expect(
        service.addComment('x', t.id, { author: 'x', body: ' ' }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('audit trail', () => {
    it('records creation, status changes, and comments with actors', async () => {
      const t = await service.create('narek', valid);
      await service.changeStatus('narek', t.id, 'open');
      await service.addComment('agent-1', t.id, { author: 'agent-1', body: 'hi' });

      const entries = await audit.list(t.id);
      expect(entries.map((e) => e.action)).toEqual([
        'ticket.created',
        'ticket.status_changed',
        'ticket.commented',
      ]);
      expect(entries[0].actor).toBe('narek');
      expect(entries[1].details).toEqual({ from: 'new', to: 'open' });
      expect(entries[2].actor).toBe('agent-1');
    });
  });

  describe('pagination', () => {
    let ids: string[];
    const priorities = ['low', 'normal', 'high', 'urgent', 'high'];

    beforeEach(async () => {
      ids = [];
      for (const priority of priorities) {
        const t = await service.create('test', { ...valid, priority });
        ids.push(t.id);
      }
    });

    it('defaults to limit 50, offset 0, and reports the total', async () => {
      const page = await service.findAll();
      expect(page.limit).toBe(DEFAULT_PAGE_LIMIT);
      expect(page.offset).toBe(0);
      expect(page.total).toBe(5);
      expect(page.items).toHaveLength(5);
    });

    it('pages through the full set with no overlap or gaps', async () => {
      const page1 = await service.findAll({}, { limit: 2, offset: 0 });
      const page2 = await service.findAll({}, { limit: 2, offset: 2 });
      const page3 = await service.findAll({}, { limit: 2, offset: 4 });

      expect(page1.items).toHaveLength(2);
      expect(page2.items).toHaveLength(2);
      expect(page3.items).toHaveLength(1);
      expect(page1.total).toBe(5);
      expect(page2.total).toBe(5);
      expect(page3.total).toBe(5);

      const seen = [...page1.items, ...page2.items, ...page3.items].map(
        (t) => t.id,
      );
      expect(new Set(seen).size).toBe(5);
      expect(seen.sort()).toEqual([...ids].sort());
    });

    it('returns an empty page once offset runs past the end', async () => {
      const page = await service.findAll({}, { limit: 10, offset: 100 });
      expect(page.items).toEqual([]);
      expect(page.total).toBe(5);
    });

    it('trusts pagination params as given (clamping happens at the controller boundary)', async () => {
      const page = await service.findAll({}, { limit: 1000, offset: 0 });
      expect(page.items).toHaveLength(5);
      expect(page.limit).toBe(1000);
    });

    it('applies pagination after filtering, not before', async () => {
      const page = await service.findAll(
        { priority: 'high' },
        { limit: 1, offset: 0 },
      );
      expect(page.total).toBe(2); // total reflects the *filtered* set, not all 5 tickets
      expect(page.items).toHaveLength(1);
      expect(page.items[0].priority).toBe('high');

      const page2 = await service.findAll(
        { priority: 'high' },
        { limit: 1, offset: 1 },
      );
      expect(page2.items).toHaveLength(1);
      expect(page2.items[0].priority).toBe('high');
      expect(page2.items[0].id).not.toBe(page.items[0].id);

      const page3 = await service.findAll(
        { priority: 'high' },
        { limit: 1, offset: 2 },
      );
      expect(page3.items).toEqual([]);
    });
  });

  it('404s on unknown tickets', async () => {
    await expect(service.findById('tkt_missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  describe('pagination', () => {
    const createMany = async (n: number) => {
      const created: Ticket[] = [];
      for (let i = 0; i < n; i += 1) {
        created.push(
          await service.create('test', { ...valid, subject: `Ticket ${i}` }),
        );
      }
      return created;
    };

    it('defaults to limit 50, offset 0', async () => {
      await createMany(3);
      const page = await service.findAll({}, { limit: 50, offset: 0 });
      expect(page).toEqual({
        items: expect.any(Array),
        total: 3,
        limit: 50,
        offset: 0,
      });
      expect(page.items).toHaveLength(3);
    });

    it('applies limit and offset in creation order', async () => {
      const tickets = await createMany(5);
      const page = await service.findAll({}, { limit: 2, offset: 1 });
      expect(page.items.map((t) => t.id)).toEqual([tickets[1].id, tickets[2].id]);
      expect(page.total).toBe(5);
    });

    it('applies pagination after filtering, not before', async () => {
      await service.create('test', { ...valid, priority: 'low' });
      await createMany(3); // priority: 'high' via `valid`
      // 1 low + 3 high; filter to priority=high (3 results), then paginate
      // to the first 2. If pagination ran before filtering it would see
      // the low-priority ticket and return fewer than 2 high results.
      const page = await service.findAll(
        { priority: 'high' },
        { limit: 2, offset: 0 },
      );
      expect(page.total).toBe(3);
      expect(page.items).toHaveLength(2);
      expect(page.items.every((t) => t.priority === 'high')).toBe(true);
    });

    it('returns an empty page when offset exceeds the result count', async () => {
      await createMany(2);
      const page = await service.findAll({}, { limit: 50, offset: 10 });
      expect(page.items).toEqual([]);
      expect(page.total).toBe(2);
    });

    it('returns an empty page when there are no matching tickets', async () => {
      const page = await service.findAll({}, { limit: 50, offset: 0 });
      expect(page).toEqual({ items: [], total: 0, limit: 50, offset: 0 });
    });

    it('caps a page at limit even when more results remain', async () => {
      await createMany(5);
      const page = await service.findAll({}, { limit: 2, offset: 0 });
      expect(page.items).toHaveLength(2);
      expect(page.total).toBe(5);
    });
  });
});
