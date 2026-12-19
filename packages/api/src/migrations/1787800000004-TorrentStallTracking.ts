import { MigrationInterface, QueryRunner } from "typeorm";

export class TorrentStallTracking1787800000004 implements MigrationInterface {
    name = 'TorrentStallTracking1787800000004'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "torrent" ADD "manual" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`ALTER TABLE "torrent" ADD "stalledSince" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "torrent" ADD "lastReannouncedAt" TIMESTAMP WITH TIME ZONE`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "torrent" DROP COLUMN "lastReannouncedAt"`);
        await queryRunner.query(`ALTER TABLE "torrent" DROP COLUMN "stalledSince"`);
        await queryRunner.query(`ALTER TABLE "torrent" DROP COLUMN "manual"`);
    }

}
