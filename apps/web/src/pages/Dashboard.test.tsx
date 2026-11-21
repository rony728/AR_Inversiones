// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }));
vi.mock('../lib/api', () => ({
  api: apiMock,
  formatMoney: (value: unknown) => `L ${Number(value ?? 0).toFixed(2)}`,
}));

import { Dashboard } from './Dashboard';

const dashboardData = {
  periodo: { desde: '2026-09-01', hasta: '2026-09-30' },
  indicadores: {
    ventas: 100,
    gananciaProductos: 25,
    gananciaPrestamos: 0,
    gastosProductos: 0,
    gastosPrestamos: 0,
    intereses: 0,
    capitalPrestadoActual: 0,
    prestamosVencidos: 0,
    fondosTotales: 100,
    valorInventario: 50,
  },
  resultado: {
    PRODUCTOS: { ingresos: 100, gastos: 0, gananciaOperativa: 25 },
    PRESTAMOS: { ingresos: 0, gastos: 0, gananciaOperativa: 0, perdidas: 0 },
  },
  actividad: [{
    id: 'sale-1',
    tipo: 'VENTA',
    fecha: '2026-09-22',
    monto: '100',
    descripcion: 'Venta confirmada',
    socio: 'Brian',
    productos: 'Samsung A15, Cargador',
  }],
};

describe('actividad reciente del Dashboard', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    apiMock.mockResolvedValue({ data: dashboardData });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    apiMock.mockReset();
  });

  it('muestra cliente y permite revertir únicamente el pago seleccionado con motivo obligatorio', async () => {
    const paymentId = '11111111-1111-4111-8111-111111111111';
    const loanId = '22222222-2222-4222-8222-222222222222';
    let reversed = false;
    const payment = {
      id: paymentId, prestamo_id: loanId, tipo: 'PAGO_PRESTAMO', fecha: '2026-11-21',
      monto: '300', descripcion: 'Pago de préstamo · Cliente: Santos Kevin Martínez · interés L 300.00 · capital L 0.00 · extra L 0.00',
      socio: 'Brian', productos: null,
    };
    apiMock.mockImplementation(async (path: string, options?: RequestInit) => {
      if (path.startsWith('/dashboard?')) return { data: { ...dashboardData, actividad: reversed ? [] : [payment] } };
      if (path === `/prestamos/${loanId}/pagos/${paymentId}/revertir` && options?.method === 'POST') {
        expect(JSON.parse(String(options.body))).toEqual({ motivo: 'Pago de prueba' });
        reversed = true; return { data: {} };
      }
      throw new Error(`Ruta inesperada: ${path}`);
    });
    await act(async () => root.render(<MemoryRouter><Dashboard /></MemoryRouter>));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(container.querySelector('.recent-activity')?.textContent).toContain('Cliente: Santos Kevin Martínez');
    const button = container.querySelector('.activity-reverse-button') as HTMLButtonElement;
    expect(button).toBeTruthy();
    await act(async () => button.click());
    const dialog = document.body.querySelector('[aria-label="Revertir pago de préstamo"]')!;
    expect(dialog.textContent).toContain('L 300.00');
    const submit = dialog.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    const textarea = dialog.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, 'Pago de prueba');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(submit.disabled).toBe(false);
    await act(async () => (dialog.querySelector('form') as HTMLFormElement).requestSubmit());
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(apiMock.mock.calls.some(([path, options]) => path === `/prestamos/${loanId}/pagos/${paymentId}/revertir` && options?.method === 'POST')).toBe(true);
    expect(container.querySelector('.recent-activity')?.textContent).toContain('Sin operaciones en este período');
    expect(document.body.querySelector('[aria-label="Revertir pago de préstamo"]')).toBeNull();
  });

  it('muestra los productos reales y el socio de una venta', async () => {
    await act(async () => root.render(<MemoryRouter><Dashboard /></MemoryRouter>));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    const activity = container.querySelector('.recent-activity')?.textContent;
    expect(activity).toContain('Venta · Samsung A15, Cargador');
    expect(activity).toContain('Venta confirmada · Socio: Brian');
  });
});
