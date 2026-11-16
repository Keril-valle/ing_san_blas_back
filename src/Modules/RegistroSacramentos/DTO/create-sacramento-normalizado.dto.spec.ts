import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateSacramentoNormalizadoDto, CreateSacramentosLoteDto } from './create-sacramento-normalizado.dto';

const base = {
  tipo: 'bautismo',
  idParroquia: 1,
  fechaSacramento: '2026-01-01',
};

const erroresDe = async (propiedad: string, datos: Record<string, unknown>) => {
  const dto = plainToInstance(CreateSacramentoNormalizadoDto, { ...base, ...datos });
  const errores = await validate(dto);
  return errores.filter((error) => error.property === propiedad);
};

describe('CreateSacramentoNormalizadoDto: texto libre seguro', () => {
  it('acepta observaciones y lugares con acentos y puntuación básica', async () => {
    await expect(
      erroresDe('observaciones', {
        observaciones: 'Nota: bautizo en San José, Costa Rica (parroquia central).',
      }),
    ).resolves.toHaveLength(0);

    await expect(
      erroresDe('bautismo', {
        bautismo: {
          bautizado: { nombre: 'Ana' },
          lugarNacimiento: 'San José, Alajuela - Costa Rica',
        },
      }),
    ).resolves.toHaveLength(0);
  });

  it('rechaza comillas, punto y coma, ángulos y comentarios SQL', async () => {
    await expect(
      erroresDe('observaciones', {
        observaciones: "Robert'); DROP TABLE personas;--",
      }),
    ).resolves.not.toHaveLength(0);

    await expect(
      erroresDe('bautismo', {
        bautismo: {
          bautizado: { nombre: 'Ana' },
          lugarNacimiento: '<script>alert(1)</script>',
        },
      }),
    ).resolves.not.toHaveLength(0);
  });
});

describe('CreateSacramentosLoteDto', () => {
  const bautismo = { ...base, bautismo: { bautizado: { nombre: 'Ana' } } };

  it('acepta varias actas con validación anidada', async () => {
    const dto = plainToInstance(CreateSacramentosLoteDto, { sacramentos: [
      bautismo, { ...base, tipo: 'comunion', comunion: { persona: { nombre: 'Ana' } } },
    ] });
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it.each([[], Array.from({ length: 5 }, () => bautismo), null, 'bautismo'])(
    'rechaza una lista ausente, vacía o demasiado larga: %j', async (sacramentos) => {
      const dto = plainToInstance(CreateSacramentosLoteDto, { sacramentos });
      await expect(validate(dto)).resolves.not.toHaveLength(0);
    },
  );

  it('no permite saltarse las validaciones de las actas individuales con el endpoint de lote', async () => {
    const dto = plainToInstance(CreateSacramentosLoteDto, { sacramentos: [
      bautismo, { ...base, tipo: 'invalido', fechaSacramento: 'ayer', bautismo: { bautizado: { nombre: '' } } },
    ] });
    const errores = await validate(dto);
    expect(JSON.stringify(errores)).toContain('isEnum');
    expect(JSON.stringify(errores)).toContain('isDateString');
    expect(JSON.stringify(errores)).toContain('isNotEmpty');
  });
});
