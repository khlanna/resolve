import {
  Column,
  Entity,
  OneToMany,
  PrimaryColumn,
} from 'typeorm';
import { TicketComment } from './ticket-comment.entity';

export type TicketStatus =
  | 'new'
  | 'open'
  | 'in_progress'
  | 'waiting_customer'
  | 'resolved'
  | 'closed';

export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';

// Tags are stored comma-delimited with leading/trailing commas so a plain
// `LIKE '%,tag,%'` match (see TicketsRepository) hits whole tags only,
// never a substring of a neighboring tag — works identically on SQLite and
// Postgres with no dialect-specific SQL.
const tagsTransformer = {
  to: (tags: string[] = []): string => (tags.length ? `,${tags.join(',')},` : ''),
  from: (value: string | null): string[] =>
    value ? value.split(',').filter(Boolean) : [],
};

// dates are ISO strings: keeps pg (runtime) and sqlite (tests) identical
@Entity('tickets')
export class Ticket {
  @PrimaryColumn({ type: 'varchar' })
  id: string;

  @Column({ type: 'varchar' })
  subject: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'varchar' })
  customerEmail: string;

  @Column({ type: 'varchar' })
  priority: TicketPriority;

  @Column({ type: 'varchar' })
  status: TicketStatus;

  @OneToMany(() => TicketComment, (c) => c.ticket, {
    cascade: true,
    eager: true,
  })
  comments: TicketComment[];

  @Column({ type: 'varchar' })
  createdAt: string;

  @Column({ type: 'varchar' })
  updatedAt: string;

  @Column({ type: 'varchar', nullable: true })
  resolvedAt: string | null;

  @Column({ type: 'varchar', transformer: tagsTransformer })
  tags: string[];
}
