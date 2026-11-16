import { BusquedaNormalizadaController } from './busqueda-normalizada.controller';
import { BusquedaNormalizadaService } from './busqueda-normalizada.service';

describe('BusquedaNormalizadaController', () => {
  it('delega el envío conjunto en una única operación del servicio', async () => {
    const crearLote = jest.fn().mockResolvedValue([{ id: 1 }, { id: 2 }]);
    const controller = new BusquedaNormalizadaController({
      crearLote,
    } as unknown as BusquedaNormalizadaService);
    const sacramentos = [{ tipo: 'bautismo' }, { tipo: 'comunion' }];
    await expect(controller.crearLote({ sacramentos } as never)).resolves.toHaveLength(2);
    expect(crearLote).toHaveBeenCalledTimes(1);
    expect(crearLote).toHaveBeenCalledWith(sacramentos);
  });

  it('delegates the search filters to the normalized service', async () => {
    const filters = { page: 1, pageSize: 20 };
    const result = {
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    };
    const buscar = jest.fn().mockResolvedValue(result);
    const controller = new BusquedaNormalizadaController({
      buscar,
    } as unknown as BusquedaNormalizadaService);

    await expect(controller.buscar(filters)).resolves.toEqual(result);
    expect(buscar).toHaveBeenCalledWith(filters);
  });

  it('delegates create, update, detail and delete operations', async () => {
    const service = {
      buscar: jest.fn(),
      crear: jest.fn().mockResolvedValue({ id: 1 }),
      obtener: jest.fn().mockResolvedValue({ id: 1 }),
      actualizar: jest.fn().mockResolvedValue({ id: 1 }),
      eliminar: jest.fn().mockResolvedValue(undefined),
      listarParroquias: jest.fn().mockResolvedValue([{ id: 1 }]),
      listarPresbiteros: jest.fn().mockResolvedValue([{ id: 2 }]),
      obtenerSacramentosPorSacramento: jest.fn().mockResolvedValue({ persona: {} }),
    } as unknown as BusquedaNormalizadaService;
    const controller = new BusquedaNormalizadaController(service);
    const createDto = { tipo: 'bautismo' };
    const updateDto = { observaciones: 'actualizado' };

    await expect(controller.crear(createDto as never)).resolves.toEqual({
      id: 1,
    });
    await expect(controller.obtener(1)).resolves.toEqual({ id: 1 });
    await expect(controller.actualizar(1, updateDto as never)).resolves.toEqual(
      { id: 1 },
    );
    await expect(controller.eliminar(1)).resolves.toBeUndefined();
    await expect(controller.listarParroquias()).resolves.toEqual([{ id: 1 }]);
    await expect(controller.listarPresbiteros()).resolves.toEqual([{ id: 2 }]);
    await expect(controller.obtenerSacramentosPersona(10)).resolves.toEqual({
      persona: {},
    });
    expect(service.crear).toHaveBeenCalledWith(createDto);
    expect(service.obtener).toHaveBeenCalledWith(1);
    expect(service.actualizar).toHaveBeenCalledWith(1, updateDto);
    expect(service.eliminar).toHaveBeenCalledWith(1);
    expect(service.obtenerSacramentosPorSacramento).toHaveBeenCalledWith(10);
  });
});
