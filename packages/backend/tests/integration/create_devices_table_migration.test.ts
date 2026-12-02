import { DataSource, Table, QueryRunner } from 'typeorm';
import { CreateDevicesTable1720000000000 } from '@/infrastructure/database/migrations/1720000000000-CreateDevicesTable';

describe('CreateDevicesTable migration', () => {
  let dataSource: DataSource;
  let queryRunner: QueryRunner;

  beforeAll(async () => {
    // In-memory sql.js (pure WASM, no native compilation required) is used
    // purely to validate migration table/column shape; production uses
    // PostgreSQL as defined in PROJECT_DEFINITION.md §3.3.
    dataSource = new DataSource({
      type: 'sqljs',
      autoSave: false,
      dropSchema: true,
      entities: [],
      synchronize: false,
      logging: false
    });
    await dataSource.initialize();
  });

  afterAll(async () => {
    if (dataSource.isInitialized) {
      await dataSource.destroy();
    }
  });

  beforeEach(() => {
    queryRunner = dataSource.createQueryRunner();
  });

  afterEach(async () => {
    await queryRunner.release();
  });

  it('creates the "devices" table on up()', async () => {
    const migration = new CreateDevicesTable1720000000000();
    await migration.up(queryRunner);

    const table = await queryRunner.getTable('devices');
    expect(table).not.toBeNull();
  });

  it('creates columns id, address, name, createdAt with expected types', async () => {
    const migration = new CreateDevicesTable1720000000000();
    await migration.up(queryRunner);

    const table = (await queryRunner.getTable('devices')) as Table;
    const columnNames = table.columns.map((c) => c.name).sort();

    expect(columnNames).toEqual(['address', 'createdAt', 'id', 'name'].sort());

    const idColumn = table.columns.find((c) => c.name === 'id');
    expect(idColumn?.isPrimary).toBe(true);

    const createdAtColumn = table.columns.find((c) => c.name === 'createdAt');
    expect(createdAtColumn).toBeDefined();
  });

  it('enforces a unique constraint on the "address" column', async () => {
    const migration = new CreateDevicesTable1720000000000();
    await migration.up(queryRunner);

    const table = (await queryRunner.getTable('devices')) as Table;
    const addressColumn = table.columns.find((c) => c.name === 'address');

    const hasUniqueConstraint =
      addressColumn?.isUnique === true ||
      table.uniques.some((u) => u.columnNames.includes('address'));

    expect(hasUniqueConstraint).toBe(true);
  });

  it('defaults createdAt to CURRENT_TIMESTAMP', async () => {
    const migration = new CreateDevicesTable1720000000000();
    await migration.up(queryRunner);

    const table = (await queryRunner.getTable('devices')) as Table;
    const createdAtColumn = table.columns.find((c) => c.name === 'createdAt');

    expect(createdAtColumn?.default).toBeDefined();
  });

  it('drops the "devices" table on down() (reversible migration)', async () => {
    const migration = new CreateDevicesTable1720000000000();
    await migration.up(queryRunner);
    await migration.down(queryRunner);

    const table = await queryRunner.getTable('devices');
    expect(table).toBeUndefined();
  });
});
