import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

// dates are ISO strings: keeps pg (runtime) and sqlite (tests) identical
@Entity('canned_responses')
export class CannedResponse {
  // auto-increment PK for stable ordering — ids are random (newId), so an
  // id-based tie-break wouldn't preserve creation order, same reasoning as
  // TicketComment.seq.
  @PrimaryGeneratedColumn()
  seq: number;

  @Column({ type: 'varchar', unique: true })
  id: string;

  @Column({ type: 'varchar' })
  name: string;

  @Column({ type: 'text' })
  body: string;

  @Column({ type: 'varchar' })
  createdAt: string;

  @Column({ type: 'varchar' })
  updatedAt: string;
}
