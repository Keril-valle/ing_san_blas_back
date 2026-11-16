import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { BusquedaNormalizadaService } from './busqueda-normalizada.service';
import { TipoSacramentoRegistro as Tipo } from '../../Common/Enums/TipoSacramentoRegistro';
import { CreateRegistroSacramentosNormalizado1788000000005 } from '../../migrations/1788000000005-CreateRegistroSacramentosNormalizado';
import { PersonaSacramento } from './Entities/persona-sacramento.entity';
import { SacramentoRegistro } from './Entities/sacramento-registro.entity';
import { BautismoRegistro } from './Entities/bautismo-registro.entity';
import { BautismoAbuelo } from './Entities/bautismo-abuelo.entity';
import { ComunionRegistro } from './Entities/comunion-registro.entity';
import { ConfirmacionRegistro } from './Entities/confirmacion-registro.entity';
import { MatrimonioRegistro } from './Entities/matrimonio-registro.entity';
import type { CreateSacramentoNormalizadoDto } from './DTO/create-sacramento-normalizado.dto';

// Nunca se lee DATABASE_URL: esta suite solo admite una conexión local indicada para pruebas.
const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite('prerrequisitos sacramentales con PostgreSQL real', () => {
  let db: DataSource;
  let admin: DataSource;
  let service: BusquedaNormalizadaService;
  const schema = `requisitos_${Date.now()}`;
  const persona = { cedula: '1-2345-6789', nombre: 'Ana', primerApellido: 'Prueba' };
  const conyuge = { cedula: '2-3456-7890', nombre: 'Luis', primerApellido: 'Prueba' };
  const base = { idParroquia: 1, fechaSacramento: '2026-01-01' };

  // Arma datos sintéticos con la misma identidad en toda la cadena.
  const dto = (tipo: Tipo): CreateSacramentoNormalizadoDto => ({
    ...base,
    tipo,
    ...(tipo === Tipo.Bautismo ? { bautismo: { bautizado: persona } } :
      tipo === Tipo.Matrimonio ? { matrimonio: { contrayente1: persona, contrayente2: conyuge, libro: '1' } } :
        { [tipo]: { persona } }),
  });

  beforeAll(async () => {
    if (!url || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname))
      throw new Error('Las pruebas requieren PostgreSQL local.');
    admin = await new DataSource({ type: 'postgres', url, ssl: false }).initialize();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    db = await new DataSource({
      type: 'postgres', url, ssl: false, schema,
      extra: { options: `-c search_path=${schema},public` },
      entities: [PersonaSacramento, SacramentoRegistro, BautismoRegistro, BautismoAbuelo,
        ComunionRegistro, ConfirmacionRegistro, MatrimonioRegistro],
    }).initialize();
    const runner = db.createQueryRunner();
    try {
      await runner.connect();
      await new CreateRegistroSacramentosNormalizado1788000000005().up(runner);
    } finally {
      await runner.release();
    }
    service = new BusquedaNormalizadaService(db);
  }, 60000);

  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.destroy();
    }
  });

  beforeEach(async () => {
    await db.query('TRUNCATE persona, parroquia, presbitero, sacramento RESTART IDENTITY CASCADE');
    await db.query("INSERT INTO parroquia (nombre) VALUES ('Filial de prueba')");
  });

  it('rechaza Comunión sin Bautismo y revierte la persona creada durante el intento', async () => {
    await expect(service.crear(dto(Tipo.Comunion))).rejects.toMatchObject({ status: 400 });
    expect(await db.getRepository(PersonaSacramento).count()).toBe(0);
    expect(await db.getRepository(SacramentoRegistro).count()).toBe(0);
  });

  it('rechaza Confirmación sin Comunión aunque exista Bautismo', async () => {
    await service.crear(dto(Tipo.Bautismo));
    await expect(service.crear(dto(Tipo.Confirmacion))).rejects.toThrow(/comunión/);
    expect(await db.getRepository(SacramentoRegistro).count()).toBe(1);
  });

  it('rechaza Matrimonio sin Comunión', async () => {
    await service.crear(dto(Tipo.Bautismo));
    await expect(service.crear(dto(Tipo.Matrimonio))).rejects.toThrow(/comunión/);
    expect(await db.getRepository(PersonaSacramento).count()).toBe(1); // tampoco deja al cónyuge del intento fallido
  });

  it('rechaza Matrimonio sin Confirmación y revierte cambios en nombres y personas', async () => {
    await service.crear(dto(Tipo.Bautismo));
    await service.crear(dto(Tipo.Comunion));
    const matrimonio = dto(Tipo.Matrimonio);
    matrimonio.matrimonio!.contrayente1 = { ...persona, nombre: 'Cambio no permitido' };
    await expect(service.crear(matrimonio)).rejects.toThrow(/confirmación/);
    expect(await db.getRepository(SacramentoRegistro).count()).toBe(2);
    expect(await db.getRepository(PersonaSacramento).count()).toBe(1);
    expect(await db.getRepository(PersonaSacramento).findOneBy({ id: 1 })).toMatchObject({ nombre: 'Ana' });
  });

  it('no usa los requisitos guardados para otra persona', async () => {
    await service.crear(dto(Tipo.Bautismo));
    await service.crear(dto(Tipo.Comunion));
    await service.crear(dto(Tipo.Confirmacion));
    const otra = { cedula: '3-4567-8901', nombre: 'Eva', primerApellido: 'Prueba' };
    await service.crear({ ...base, tipo: Tipo.Bautismo, bautismo: { bautizado: otra } });
    await service.crear({ ...base, tipo: Tipo.Comunion, comunion: { persona: otra } });
    await expect(service.crear({
      ...dto(Tipo.Matrimonio),
      matrimonio: { contrayente1: otra, contrayente2: conyuge },
    })).rejects.toThrow(/confirmación/);
  });

  it('permite crear y editar Matrimonio cuando la cadena está completa', async () => {
    await service.crear(dto(Tipo.Bautismo));
    await service.crear(dto(Tipo.Comunion));
    await service.crear(dto(Tipo.Confirmacion));
    const matrimonio = await service.crear(dto(Tipo.Matrimonio));
    const actualizado = await service.actualizar(matrimonio.id, { fechaSacramento: '2026-02-01' });
    expect(actualizado).toMatchObject({ tipo: Tipo.Matrimonio, fechaSacramento: '2026-02-01' });
    expect(await db.getRepository(SacramentoRegistro).count()).toBe(4);
  });

  // Reproduce datos antiguos inválidos sin saltarse la validación en el servicio de la aplicación.
  const matrimonioHistorico = async () => {
    await service.crear(dto(Tipo.Bautismo));
    await service.crear(dto(Tipo.Comunion));
    const titular = await db.getRepository(PersonaSacramento).findOneByOrFail({ cedula: persona.cedula });
    const segundo = await db.getRepository(PersonaSacramento).save(conyuge);
    const acta = await db.getRepository(SacramentoRegistro).save({ ...base, tipo: Tipo.Matrimonio });
    await db.getRepository(MatrimonioRegistro).insert({
      idSacramento: acta.id, idContrayente1: titular.id, idContrayente2: segundo.id, libro: '1',
    });
    return acta;
  };

  it('bloquea un PUT solo de fecha sobre Matrimonio histórico sin Confirmación', async () => {
    const acta = await matrimonioHistorico();
    await expect(service.actualizar(acta.id, { fechaSacramento: '2026-02-01' })).rejects.toThrow(/confirmación/);
    expect(await db.getRepository(SacramentoRegistro).findOneBy({ id: acta.id }))
      .toMatchObject({ fechaSacramento: base.fechaSacramento });
    expect(await db.getRepository(MatrimonioRegistro).count()).toBe(1); // el acta histórica se conserva
  });

  it('revierte también el detalle y las personas si se intenta editar un Matrimonio inválido', async () => {
    const acta = await matrimonioHistorico();
    await expect(service.actualizar(acta.id, {
      fechaSacramento: '2026-02-01',
      matrimonio: {
        contrayente1: { ...persona, nombre: 'Cambio no permitido' },
        contrayente2: { cedula: '4-5678-9012', nombre: 'Otra', primerApellido: 'Persona' },
        libro: '9',
      },
    })).rejects.toThrow(/confirmación/);
    expect(await db.getRepository(PersonaSacramento).count()).toBe(2);
    expect(await db.getRepository(PersonaSacramento).findOneBy({ cedula: persona.cedula })).toMatchObject({ nombre: 'Ana' });
    expect(await db.getRepository(MatrimonioRegistro).findOneBy({ idSacramento: acta.id })).toMatchObject({ libro: '1' });
  });

  it('permite completar la Confirmación faltante y luego editar el Matrimonio histórico', async () => {
    const acta = await matrimonioHistorico();
    await service.crear(dto(Tipo.Confirmacion));
    await expect(service.actualizar(acta.id, { fechaSacramento: '2026-02-01' }))
      .resolves.toMatchObject({ id: acta.id, fechaSacramento: '2026-02-01' });
  });

  it('guarda las cuatro actas del lote en orden aunque lleguen desde la última pestaña', async () => {
    const registros = await service.crearLote([
      { ...dto(Tipo.Matrimonio), fechaSacramento: '2026-04-01' },
      { ...dto(Tipo.Confirmacion), fechaSacramento: '2026-03-01' },
      { ...dto(Tipo.Comunion), fechaSacramento: '2026-02-01' },
      dto(Tipo.Bautismo),
    ]);
    expect(registros.map((registro) => registro.tipo)).toEqual([
      Tipo.Bautismo, Tipo.Comunion, Tipo.Confirmacion, Tipo.Matrimonio,
    ]);
    expect(registros.map((registro) => registro.fechaSacramento)).toEqual([
      '2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01',
    ]);
    expect(await db.getRepository(SacramentoRegistro).count()).toBe(4);
    expect(await db.getRepository(PersonaSacramento).count()).toBe(2);
  });

  it('permite enviar solo Bautismo y Comunión juntos', async () => {
    await expect(service.crearLote([dto(Tipo.Bautismo), dto(Tipo.Comunion)]))
      .resolves.toHaveLength(2);
    expect(await db.getRepository(SacramentoRegistro).count()).toBe(2);
  });

  it('completa un Bautismo persistido con Comunión, Confirmación y Matrimonio del mismo envío', async () => {
    await service.crear(dto(Tipo.Bautismo));
    await expect(service.crearLote([dto(Tipo.Comunion), dto(Tipo.Confirmacion), dto(Tipo.Matrimonio)]))
      .resolves.toHaveLength(3);
    expect(await db.getRepository(SacramentoRegistro).count()).toBe(4);
  });

  it('revierte el Bautismo del lote si se intenta saltar directo a Matrimonio', async () => {
    await expect(service.crearLote([dto(Tipo.Bautismo), dto(Tipo.Matrimonio)]))
      .rejects.toThrow(/comunión/);
    expect(await db.getRepository(SacramentoRegistro).count()).toBe(0);
    expect(await db.getRepository(PersonaSacramento).count()).toBe(0);
  });

  it('no deja la Comunión parcialmente guardada si falta Confirmación para Matrimonio', async () => {
    await service.crear(dto(Tipo.Bautismo));
    await expect(service.crearLote([dto(Tipo.Comunion), dto(Tipo.Matrimonio)]))
      .rejects.toThrow(/confirmación/);
    expect(await db.getRepository(SacramentoRegistro).count()).toBe(1);
    expect(await db.getRepository(ComunionRegistro).count()).toBe(0);
    expect(await db.getRepository(PersonaSacramento).count()).toBe(1);
  });

  it('rechaza lotes con actas de personas distintas y no guarda ninguna', async () => {
    await expect(service.crearLote([
      dto(Tipo.Bautismo), { ...dto(Tipo.Comunion), comunion: { persona: conyuge } },
    ])).rejects.toThrow(/misma persona/);
    expect(await db.getRepository(SacramentoRegistro).count()).toBe(0);
    expect(await db.getRepository(PersonaSacramento).count()).toBe(0);
  });

  it('rechaza tipos repetidos antes de guardar el lote', async () => {
    await expect(service.crearLote([dto(Tipo.Bautismo), dto(Tipo.Bautismo)]))
      .rejects.toThrow(/sin repetir/);
    expect(await db.getRepository(SacramentoRegistro).count()).toBe(0);
  });

  it('revierte el lote completo si una acta posterior falla por integridad de la base', async () => {
    await expect(service.crearLote([
      dto(Tipo.Bautismo), { ...dto(Tipo.Comunion), idParroquia: 99999 },
    ])).rejects.toBeDefined();
    expect(await db.getRepository(SacramentoRegistro).count()).toBe(0);
    expect(await db.getRepository(PersonaSacramento).count()).toBe(0);
  });
});
