import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { EstadoSolicitud } from '../../Common/Enums/EstadoSolicitud';
import { SolicSacramentoService } from './solic-sacramento.service';
import { SolicSacramento } from './Entities/solic-sacramento.entity';
import { HistorialRechazos } from './Entities/historial-rechazos.entity';
import { SolicSacramentoFileStorageService } from './solic-sacramento-file-storage.service';

describe('aprobación sacramental con bloqueo', () => {
  const findOne = jest.fn();
  const save = jest.fn((solicitud: SolicSacramento) =>
    Promise.resolve(solicitud),
  );
  const transaction = jest.fn(
    (
      operacion: (manager: {
        findOne: typeof findOne;
        save: typeof save;
      }) => Promise<SolicSacramento>,
    ) => operacion({ findOne, save }),
  );
  const service = new SolicSacramentoService(
    { manager: { transaction } } as unknown as Repository<SolicSacramento>,
    {} as Repository<HistorialRechazos>,
    {} as SolicSacramentoFileStorageService,
  );

  beforeEach(() => jest.clearAllMocks());

  it('bloquea y actualiza la misma fila dentro de la transacción', async () => {
    findOne.mockResolvedValue({ id: 7, Estado: 'Pendiente' });
    await expect(
      service.CambiarEstadoSolicitud(7, EstadoSolicitud.APROBADA),
    ).resolves.toMatchObject({ id: 7, Estado: 'Aprobado' });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(findOne).toHaveBeenCalledWith(SolicSacramento, {
      where: { id: 7 },
      lock: { mode: 'pessimistic_write' },
    });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('no sobrescribe una solicitud que ya fue rechazada', async () => {
    findOne.mockResolvedValue({ id: 7, Estado: 'Rechazado' });
    await expect(
      service.CambiarEstadoSolicitud(7, EstadoSolicitud.APROBADA),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(save).not.toHaveBeenCalled();
  });

  it('no guarda nada si la solicitud ya no existe', async () => {
    findOne.mockResolvedValue(null);
    await expect(
      service.CambiarEstadoSolicitud(7, EstadoSolicitud.APROBADA),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(save).not.toHaveBeenCalled();
  });
});
