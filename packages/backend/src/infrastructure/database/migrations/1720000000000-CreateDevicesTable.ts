import { MigrationInterface, QueryRunner, Table } from 'typeorm';

const TABLE_NAME = 'devices';

/**
 * Creates the `devices` table (CA6, SPEC 0001).
 * Production target is PostgreSQL (PROJECT_DEFINITION.md §3.3); tests run
 * this against an in-memory sqlite DataSource purely to validate table
 * and column shape.
 */
export class CreateDevicesTable1720000000000 implements MigrationInterface {
  name = 'CreateDevicesTable1720000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: TABLE_NAME,
        columns: [
          {
            name: 'id',
            type: 'uuid',
            isPrimary: true
          },
          {
            name: 'address',
            type: 'varchar',
            isUnique: true
          },
          {
            name: 'name',
            type: 'varchar'
          },
          {
            name: 'createdAt',
            type: 'timestamp',
            default: 'CURRENT_TIMESTAMP'
          }
        ]
      }),
      true
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable(TABLE_NAME);
  }
}
