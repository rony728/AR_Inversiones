// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }));
vi.mock('../lib/api', () => ({ api: apiMock, formatMoney: (value: unknown) => `L ${Number(value ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }));
vi.mock('../lib/offline-db', () => ({ cacheList: vi.fn(), getCachedList: vi.fn().mockResolvedValue([]), queueMutation: vi.fn() }));
import { distributionSharePreview, Finanzas } from './Finanzas';

const partners = ['Alex', 'Brian', 'Rony'].map((nombre, index) => ({ id: `partner-${index}`, nombre, custodias: [{ id: `fund-${index}`, actividad: 'PRODUCTOS', saldo_actual: '5000.00' }] }));
function setInput(input: HTMLInputElement, value: string) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); }
async function flush() { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); }

describe('vista previa de distribución de utilidad', () => {
  let container: HTMLDivElement; let root: ReturnType<typeof createRoot>;
  beforeEach(async () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
    apiMock.mockImplementation(async (path: string) => path === '/catalogo/socios' ? { data: partners } : path.startsWith('/finanzas/resumen') ? { data: [{ rubro: 'PRODUCTOS', ingresos: '5000', costos: '0', gastos: '0', perdidas: '0', distribuido: '0', gananciaOperativa: '5000', disponible: '5000' }, { rubro: 'PRESTAMOS', ingresos: '0', costos: '0', gastos: '0', perdidas: '0', distribuido: '0', gananciaOperativa: '0', disponible: '0' }] } : path === '/movimientos-financieros' ? { data: [] } : path === '/distribuciones' ? { data: { id: 'distribution-1' } } : path === '/reinversiones' ? { data: { id: 'reinvestment-1' } } : Promise.reject(new Error(`Ruta inesperada: ${path}`)));
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); await act(async () => root.render(<Finanzas />)); await flush();
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); apiMock.mockReset(); vi.restoreAllMocks(); });

  it('muestra los saldos de socios debajo del resumen, en solo lectura y orden Préstamos y Productos', () => {
    const section = container.querySelector('.finance-funds-overview')!;
    expect(section).toBeTruthy();
    expect(section.previousElementSibling?.classList.contains('finance-category-grid')).toBe(true);
    expect(section.nextElementSibling?.classList.contains('finance-layout')).toBe(true);
    expect(section.querySelectorAll('.finance-fund-card')).toHaveLength(3);
    const first = section.querySelector('.finance-fund-card')!;
    expect(first.textContent).toContain('Alex');
    const funds = [...first.querySelectorAll('.finance-fund-row')].map((row) => row.textContent);
    expect(funds[0]).toContain('Préstamos');
    expect(funds[1]).toContain('Productos');
    expect(section.querySelectorAll('button')).toHaveLength(0);
    expect(section.textContent).toContain('L 5,000.00');
  });

  it('muestra 3000 como L 1,000.00 y se actualiza inmediatamente', async () => {
    const input = container.querySelector('.distribution-form input[type="number"]') as HTMLInputElement; const output = container.querySelector('.distribution-share output') as HTMLOutputElement;
    expect(output.textContent).toBe('L 0.00'); expect(output instanceof HTMLInputElement).toBe(false);
    await act(async () => setInput(input, '3000')); expect(output.textContent).toBe('L 1,000.00');
    await act(async () => setInput(input, '600')); expect(output.textContent).toBe('L 200.00');
    await act(async () => setInput(input, '')); expect(output.textContent).toBe('L 0.00');
    await act(async () => setInput(input, '0')); expect(output.textContent).toBe('L 0.00');
  });

  it('usa centavos exactos como el backend y avisa si no son divisibles', async () => {
    expect(distributionSharePreview('100.02')).toEqual({ amount: 33.34, divisible: true }); expect(distributionSharePreview('100')).toEqual({ amount: 0, divisible: false });
    const input = container.querySelector('.distribution-form input[type="number"]') as HTMLInputElement; await act(async () => setInput(input, '100.02')); expect(container.querySelector('.distribution-share output')?.textContent).toBe('L 33.34');
    await act(async () => setInput(input, '100')); expect(container.querySelector('.distribution-share output')?.textContent).toBe('No divisible exactamente');
  });

  it('MEJ-008: presenta Reinvertido y reserva importes no divisibles entre tres sin repartir fondos', async () => {
    const form = container.querySelector('.distribution-form') as HTMLFormElement;
    const button = [...form.querySelectorAll('button')].find((b) => b.textContent === 'Reinvertir en el negocio')!;
    expect(button).toBeTruthy();
    expect(container.querySelectorAll('.finance-category-grid .net-result')).toHaveLength(2);
    expect(container.querySelector('.finance-category-grid')?.textContent).toContain('Reinvertido');
    await act(async () => button.click());
    const amount = form.querySelector('input[type="number"]') as HTMLInputElement;
    await act(async () => setInput(amount, '476.39'));
    expect(form.textContent).toContain('Disponible después de reinvertir');
    expect(form.textContent).toContain('L 4,523.61');
    expect(form.textContent).not.toContain('No divisible exactamente');
    expect(form.querySelector('.distribution-share output')?.textContent).toBe('L 4,523.61');
    expect(form.querySelectorAll('.distribution-summary')).toHaveLength(0);
    await act(async () => form.requestSubmit());
    expect(apiMock.mock.calls.some(([path]) => path === '/reinversiones')).toBe(false);
    expect(form.textContent).toContain('¿Confirmar la reserva de L 476.39');
    await act(async () => form.requestSubmit());
    await flush();
    const requests = apiMock.mock.calls.filter(([path]) => path === '/reinversiones');
    expect(requests).toHaveLength(1);
    const payload = JSON.parse(requests[0][1].body);
    expect(payload.rubro).toBe('PRODUCTOS');
    expect(payload.monto).toBe(476.39);
    expect(payload.claveIdempotencia).toMatch(/^[0-9a-f-]{36}$/);
    expect(container.textContent).toContain('Reinversión de utilidad registrada.');
    expect((form.querySelector('input[type="number"]') as HTMLInputElement).value).toBe('');
  });

  it('MEJ-008: no encola reinversiones sin conexión ni admite montos mayores al saldo', async () => {
    const form = container.querySelector('.distribution-form') as HTMLFormElement;
    await act(async () => [...form.querySelectorAll('button')].find((b) => b.textContent === 'Reinvertir en el negocio')!.click());
    const amount = form.querySelector('input[type="number"]') as HTMLInputElement;
    await act(async () => setInput(amount, '5000.01'));
    expect(form.querySelector('.distribution-share output')?.textContent).toBe('Revisa el monto');
    expect(form.querySelector<HTMLButtonElement>('button.primary')?.disabled).toBe(true);
    await act(async () => setInput(amount, '1.01'));
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    await act(async () => form.requestSubmit());
    expect(container.textContent).toContain('requieren conexión');
    expect(apiMock.mock.calls.some(([path]) => path === '/reinversiones')).toBe(false);
  });

  it('conserva el payload y comportamiento de confirmación existente', async () => {
    const form = container.querySelector('.distribution-form') as HTMLFormElement; const input = form.querySelector('input[type="number"]') as HTMLInputElement; await act(async () => setInput(input, '3000')); await act(async () => form.requestSubmit()); await flush();
    const request = apiMock.mock.calls.find(([path]) => path === '/distribuciones'); expect(request).toBeTruthy(); const payload = JSON.parse(request![1].body); expect(payload.utilidadTotal).toBe(3000); expect(payload.rubro).toBe('PRODUCTOS'); expect(payload.coberturas).toHaveLength(0); expect(container.textContent).toContain('Distribución registrada.'); expect(container.querySelector('.distribution-share output')?.textContent).toBe('L 0.00');
  });
});
