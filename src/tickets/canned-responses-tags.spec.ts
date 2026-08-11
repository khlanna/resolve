import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { TicketsService } from './tickets.service';
import { TicketsRepository } from './tickets.repository';
import { AuditService } from '../audit/audit.service';
import { Ticket } from './ticket.entity';
import { TicketComment } from './ticket-comment.entity';
import { AuditEntry } from '../audit/audit-entry.entity';
import { CannedResponse } from '../canned-responses/canned-response.entity';
import { CannedResponsesRepository } from '../canned-responses/canned-responses.repository';
import { CannedResponsesService } from '../canned-responses/canned-responses.service';

// Tests derived only from .claude/specs/canned-responses-tags.md — each
// test names the AC id(s) it covers. No implementation exists yet; these
// are expected to fail (red) until canned responses + tags are built.
describe('canned responses & ticket tags', () => {
  let moduleRef: TestingModule;
  let tickets: TicketsService;
  let cannedResponses: CannedResponsesService;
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
        CannedResponsesService,
        CannedResponsesRepository,
      ],
    }).compile();

    tickets = moduleRef.get(TicketsService);
    cannedResponses = moduleRef.get(CannedResponsesService);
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

  const validCanned = { name: 'Ack', body: 'Thanks, looking into it.' };

  describe('canned responses', () => {
    it('AC1 creates a canned response with id, createdAt, updatedAt, and trimmed name/body', async () => {
      const c = await cannedResponses.create({ name: '  Ack  ', body: '  Thanks!  ' });
      expect(c.id).toEqual(expect.any(String));
      expect(c.name).toBe('Ack');
      expect(c.body).toBe('Thanks!');
      expect(c.createdAt).toEqual(expect.any(String));
      expect(c.updatedAt).toEqual(expect.any(String));
    });

    it.each([undefined, '  '])(
      'AC2 rejects a missing/empty name (%s) naming "name"',
      async (name) => {
        await expect(
          cannedResponses.create({ ...validCanned, name } as never),
        ).rejects.toThrow(
          expect.objectContaining({ message: expect.stringContaining('name') }),
        );
      },
    );

    it.each([undefined, '  '])(
      'AC3 rejects a missing/empty body (%s) naming "body"',
      async (body) => {
        await expect(
          cannedResponses.create({ ...validCanned, body } as never),
        ).rejects.toThrow(
          expect.objectContaining({ message: expect.stringContaining('body') }),
        );
      },
    );

    it('AC4 lists canned responses ordered by createdAt ascending', async () => {
      const a = await cannedResponses.create({ name: 'A', body: 'first' });
      const b = await cannedResponses.create({ name: 'B', body: 'second' });
      const c = await cannedResponses.create({ name: 'C', body: 'third' });
      const list = await cannedResponses.findAll();
      expect(list.map((x) => x.id)).toEqual([a.id, b.id, c.id]);
    });

    it('AC5 applying to a missing ticket returns 404, checked before the canned response id', async () => {
      const c = await cannedResponses.create(validCanned);
      await expect(
        tickets.applyCannedResponse('agent-1', 'tkt_missing', 'also_missing'),
      ).rejects.toThrow(NotFoundException);
      void c;
    });

    it('AC6 applying a missing canned response id to an existing ticket returns 404', async () => {
      const t = await tickets.create('test', valid);
      await expect(
        tickets.applyCannedResponse('agent-1', t.id, 'cnd_missing'),
      ).rejects.toThrow(NotFoundException);
    });

    it('AC7 applies a canned response as a public comment and bumps updatedAt', async () => {
      const t = await tickets.create('test', valid);
      const c = await cannedResponses.create(validCanned);
      const comment = await tickets.applyCannedResponse('agent-1', t.id, c.id);

      expect(comment.body).toBe(c.body);
      expect(comment.author).toBe('agent-1');
      expect(comment.internal).toBe(false);

      const after = await tickets.findById(t.id);
      expect(after.comments).toHaveLength(1);
      expect(after.comments[0].id).toBe(comment.id);
      expect(new Date(after.updatedAt).getTime()).toBeGreaterThanOrEqual(
        new Date(t.updatedAt).getTime(),
      );
    });

    it('AC8 records exactly one audit entry, never also ticket.commented', async () => {
      const t = await tickets.create('test', valid);
      const c = await cannedResponses.create(validCanned);
      const comment = await tickets.applyCannedResponse('agent-1', t.id, c.id);

      const entries = await audit.list(t.id);
      expect(entries.map((e) => e.action)).toEqual([
        'ticket.created',
        'ticket.canned_response_applied',
      ]);
      expect(entries[1].details).toEqual({
        cannedResponseId: c.id,
        commentId: comment.id,
      });
    });

    it('AC9 applying a canned response is allowed on a closed ticket', async () => {
      const t = await tickets.create('test', valid);
      for (const to of ['open', 'in_progress', 'resolved', 'closed']) {
        await tickets.changeStatus('test', t.id, to);
      }
      const c = await cannedResponses.create(validCanned);
      await expect(
        tickets.applyCannedResponse('agent-1', t.id, c.id),
      ).resolves.toBeDefined();
    });

    it('AC10 creating a canned response writes no audit entry', async () => {
      await tickets.create('test', valid); // 1 entry: ticket.created
      await cannedResponses.create(validCanned);
      const all = await audit.list();
      expect(all).toHaveLength(1);
      expect(all[0].action).toBe('ticket.created');
    });
  });

  describe('tags on ticket creation', () => {
    it('AC11 normalizes tags: lowercased, trimmed, deduplicated', async () => {
      const t = await tickets.create('test', {
        ...valid,
        tags: ['Bug', ' bug ', 'VIP'],
      } as never);
      expect(t.tags).toEqual(['bug', 'vip']);
    });

    it('AC12 omitting tags creates a ticket with tags: []', async () => {
      const t = await tickets.create('test', valid);
      expect(t.tags).toEqual([]);
    });

    it('AC13 validates existing fields before tags: an invalid customerEmail wins over invalid tags', async () => {
      await expect(
        tickets.create('test', {
          ...valid,
          customerEmail: 'not-an-email',
          tags: [123],
        } as never),
      ).rejects.toThrow(
        expect.objectContaining({
          message: expect.stringContaining('customerEmail'),
        }),
      );
    });

    it.each(['bug', [1, 2]])(
      'AC14 rejects tags that are not an array of strings (%j) naming "tags"',
      async (tags) => {
        await expect(
          tickets.create('test', { ...valid, tags } as never),
        ).rejects.toThrow(
          expect.objectContaining({ message: expect.stringContaining('tags') }),
        );
      },
    );

    it('AC15 rejects an empty/whitespace-only tag naming "tags"', async () => {
      await expect(
        tickets.create('test', { ...valid, tags: ['bug', '   '] } as never),
      ).rejects.toThrow(
        expect.objectContaining({ message: expect.stringContaining('tags') }),
      );
    });

    it('AC16 rejects more than 10 unique tags naming "tags"', async () => {
      const tags = Array.from({ length: 11 }, (_, i) => `tag${i}`);
      await expect(
        tickets.create('test', { ...valid, tags } as never),
      ).rejects.toThrow(
        expect.objectContaining({ message: expect.stringContaining('tags') }),
      );
    });

    it('AC17 records the normalized tags in the ticket.created audit details', async () => {
      const t = await tickets.create('test', {
        ...valid,
        tags: ['VIP', 'vip', 'Urgent'],
      } as never);
      const entries = await audit.list(t.id);
      expect(entries[0].action).toBe('ticket.created');
      expect(entries[0].details).toEqual({
        subject: t.subject,
        priority: t.priority,
        tags: ['vip', 'urgent'],
      });
    });
  });

  describe('POST /tickets/:id/tags (full replace)', () => {
    it('AC18 replaces the full tag set, normalized, and bumps updatedAt', async () => {
      const t = await tickets.create('test', { ...valid, tags: ['a'] } as never);
      const updated = await tickets.setTags('agent-1', t.id, ['B', ' b ', 'c']);
      expect(updated.tags).toEqual(['b', 'c']);
      expect(new Date(updated.updatedAt).getTime()).toBeGreaterThanOrEqual(
        new Date(t.updatedAt).getTime(),
      );
    });

    it.each([undefined, 'bug', [1, 2]])(
      'AC19 rejects a missing/non-array tags value (%j) naming "tags"',
      async (tags) => {
        const t = await tickets.create('test', valid);
        await expect(tickets.setTags('agent-1', t.id, tags)).rejects.toThrow(
          expect.objectContaining({ message: expect.stringContaining('tags') }),
        );
      },
    );

    it('AC20 records a ticket.tags_changed audit entry with from/to', async () => {
      const t = await tickets.create('test', { ...valid, tags: ['a'] } as never);
      await tickets.setTags('agent-1', t.id, ['b']);
      const entries = await audit.list(t.id);
      expect(entries[1]).toMatchObject({
        action: 'ticket.tags_changed',
        details: { from: ['a'], to: ['b'] },
      });
    });

    it('AC21 setting tags on a missing ticket returns 404', async () => {
      await expect(
        tickets.setTags('agent-1', 'tkt_missing', ['a']),
      ).rejects.toThrow(NotFoundException);
    });

    it('AC22 setting tags is allowed on a closed ticket', async () => {
      const t = await tickets.create('test', valid);
      for (const to of ['open', 'in_progress', 'resolved', 'closed']) {
        await tickets.changeStatus('test', t.id, to);
      }
      await expect(tickets.setTags('agent-1', t.id, ['a'])).resolves.toBeDefined();
    });
  });

  describe('GET /tickets?tag=', () => {
    it('AC23 matches after lowercasing and trimming the query value', async () => {
      const t = await tickets.create('test', { ...valid, tags: ['vip'] } as never);
      const page = await tickets.findAll({ tag: '  VIP  ' });
      expect(page.items.map((i) => i.id)).toEqual([t.id]);
    });

    it('AC24 combines with status/priority (AND) and paginates the filtered set', async () => {
      const match = await tickets.create('test', {
        ...valid,
        priority: 'high',
        tags: ['vip'],
      } as never);
      await tickets.create('test', { ...valid, priority: 'low', tags: ['vip'] } as never);
      await tickets.create('test', { ...valid, priority: 'high', tags: ['other'] } as never);

      const page = await tickets.findAll(
        { tag: 'vip', priority: 'high' },
        { limit: 10, offset: 0 },
      );
      expect(page.total).toBe(1);
      expect(page.items.map((i) => i.id)).toEqual([match.id]);
    });

    it('AC25 returns items: [] and total: 0 when nothing matches', async () => {
      await tickets.create('test', { ...valid, tags: ['vip'] } as never);
      const page = await tickets.findAll({ tag: 'no-such-tag' });
      expect(page.items).toEqual([]);
      expect(page.total).toBe(0);
    });
  });
});
