import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

import { FileType } from 'src/app.dto';

@Entity()
export class Torrent {
  @PrimaryGeneratedColumn()
  public id!: number;

  @Index({ unique: true })
  @Column('varchar', { unique: true })
  public torrentHash!: string;

  @Index()
  @Column('varchar')
  public resourceType!: FileType;

  @Column('varchar', { default: 'unknown' })
  public quality!: string;

  @Column('varchar', { default: 'unknown' })
  public tag!: string;

  @Index()
  @Column('int')
  public resourceId!: number;

  @Column('boolean', { default: false })
  public completed: boolean = false;

  // Hand-picked torrents (downloadOwnTorrent) are never auto-replaced when
  // they stall; only auto-searched releases are.
  @Column('boolean', { default: false })
  public manual: boolean = false;

  // First tick the torrent was observed stalled; reset once data moves again.
  @Column('timestamptz', { nullable: true })
  public stalledSince: Date | null = null;

  // Last time we asked Transmission to re-announce a stalled torrent.
  @Column('timestamptz', { nullable: true })
  public lastReannouncedAt: Date | null = null;

  @CreateDateColumn()
  public createdAt!: Date;

  @UpdateDateColumn()
  public updatedAt!: Date;
}
