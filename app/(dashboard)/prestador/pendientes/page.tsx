'use client';

import { useState, useEffect, useCallback } from 'react';
import { api } from '@/lib/api';
import { TopBar } from '@/components/layout/Navigation';
import type { ApiResponse, PaginatedData, Socio } from '@/lib/types';

function formatMoney(n: number) { return '$' + Math.round(n).toLocaleString('es-AR'); }

type Periodo = { id: number; nombre: string };
type CuotaPendiente = {
  id: number;
  nro_cuota: number;
  monto: number;
  estado: string;
  transaccion: {
    socio: Socio;
  };
  periodo: Periodo;
};

export default function PrestadorCuotasPendientes() {
  const [cuotas, setCuotas] = useState<CuotaPendiente[]>([]);
  const [page, setPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [procesando, setProcesando] = useState(false);
  const [resultado, setResultado] = useState<{ message: string; cobradas: number; fallidas: number } | null>(null);

  // Modal de cobro individual / parcial
  const [cobroModal, setCobroModal] = useState<{ cuota: CuotaPendiente; monto: string } | null>(null);
  const [cobrandoIndividual, setCobrandoIndividual] = useState(false);

  const fetchCuotas = useCallback((p: number) => {
    setLoading(true);
    api.get<ApiResponse<PaginatedData<CuotaPendiente>>>(`/prestador/cuotas/pendientes?page=${p}${search ? `&search=${search}` : ''}`)
      .then(res => {
        setCuotas(res.data.data);
        setPage(res.data.current_page);
        setLastPage(res.data.last_page);
      })
      .finally(() => setLoading(false));
  }, [search]);

  useEffect(() => {
    const t = setTimeout(() => fetchCuotas(1), 400);
    return () => clearTimeout(t);
  }, [search, fetchCuotas]);

  const toggleSelect = (id: number) => {
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) newSet.delete(id);
    else newSet.add(id);
    setSelectedIds(newSet);
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === cuotas.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(cuotas.map(c => c.id)));
    }
  };

  const handleCobroMasivo = async () => {
    if (selectedIds.size === 0) return;
    setProcesando(true);
    setResultado(null);
    try {
      const res = await api.post<ApiResponse<{ message: string; cobradas: number; fallidas: number }>>('/prestador/cuotas/cobrar-masivo', {
        cuota_ids: Array.from(selectedIds)
      });
      setResultado({
        message: res.message || (res.data as any)?.message || 'Cobro procesado.',
        cobradas: (res.data as any)?.cobradas ?? 0,
        fallidas: (res.data as any)?.fallidas ?? 0,
      });
      setSelectedIds(new Set());
      fetchCuotas(page); // refetch current page
    } catch (err: any) {
      alert(err?.message || 'Error al procesar el cobro masivo.');
    } finally {
      setProcesando(false);
    }
  };

  const abrirModalCobro = (cuota: CuotaPendiente) => {
    const saldo = Math.max(0, parseFloat(cuota.transaccion.socio.saldo_disponible as any) || 0);
    const montoCuota = parseFloat(cuota.monto as any) || 0;
    const sugerido = saldo > 0 ? Math.min(montoCuota, saldo) : montoCuota;
    setCobroModal({ cuota, monto: String(Math.round(sugerido * 100) / 100) });
  };

  const confirmarCobroIndividual = async () => {
    if (!cobroModal) return;
    const montoNum = parseFloat(cobroModal.monto);
    const montoCuota = parseFloat(cobroModal.cuota.monto as any);
    if (!montoNum || montoNum <= 0 || montoNum > montoCuota) return;

    setCobrandoIndividual(true);
    setResultado(null);
    try {
      const res = await api.post<ApiResponse<any>>(`/prestador/cuotas/${cobroModal.cuota.id}/cobrar`, {
        monto: montoNum,
      });
      setResultado({
        message: res.message || 'Cuota cobrada exitosamente.',
        cobradas: 1,
        fallidas: 0,
      });
      setCobroModal(null);
      setSelectedIds(prev => {
        const next = new Set(prev);
        next.delete(cobroModal.cuota.id);
        return next;
      });
      fetchCuotas(page);
    } catch (err: any) {
      alert(err?.message || 'Error al cobrar la cuota.');
    } finally {
      setCobrandoIndividual(false);
    }
  };

  const totalSeleccionado = cuotas
    .filter(c => selectedIds.has(c.id))
    .reduce((sum, c) => sum + parseFloat(c.monto as any), 0);

  return (
    <>
      <TopBar title="Cuotas pendientes" subtitle="Cobro manual" />
      <div className="p-4 md:p-6 space-y-6">

        {resultado && (
          <div className={`rounded-2xl p-4 border ${resultado.fallidas > 0 ? 'bg-amber-50 border-amber-200' : 'bg-emerald-50 border-emerald-200'}`}>
            <p className={`text-sm font-medium ${resultado.fallidas > 0 ? 'text-amber-800' : 'text-emerald-800'}`}>
              {resultado.message}
            </p>
            <button onClick={() => setResultado(null)} className="text-xs underline mt-2 text-slate-500 hover:text-slate-700">Ocultar</button>
          </div>
        )}

        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4 bg-slate-50/50">
            <div className="flex items-center gap-3">
              <input
                type="text"
                value={search}
                onChange={e => { setSearch(e.target.value); setSelectedIds(new Set()); }}
                placeholder="Buscar por legajo o nombre..."
                className="w-full md:w-72 px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:border-emerald-500"
              />
            </div>
            
            <div className="flex items-center gap-3">
              {selectedIds.size > 0 && (
                <div className="text-sm font-semibold text-slate-600 hidden md:block">
                  {selectedIds.size} seleccionadas ({formatMoney(totalSeleccionado)})
                </div>
              )}
              <button
                onClick={handleCobroMasivo}
                disabled={selectedIds.size === 0 || procesando}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap flex items-center gap-2"
              >
                {procesando ? 'Procesando...' : `Intentar cobro (${selectedIds.size})`}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[800px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100 text-xs uppercase tracking-wider text-slate-500 font-bold">
                  <th className="p-4 w-12 text-center">
                    <input 
                      type="checkbox" 
                      checked={cuotas.length > 0 && selectedIds.size === cuotas.length}
                      onChange={toggleSelectAll}
                      className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                  </th>
                  <th className="p-4">Socio</th>
                  <th className="p-4">Legajo</th>
                  <th className="p-4">Período</th>
                  <th className="p-4">Cuota</th>
                  <th className="p-4 text-right">Monto</th>
                  <th className="p-4 text-center">Viabilidad</th>
                  <th className="p-4 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={8} className="p-8 text-center"><div className="inline-block w-8 h-8 border-4 border-emerald-500/30 border-t-emerald-500 rounded-full animate-spin" /></td></tr>
                ) : cuotas.length === 0 ? (
                  <tr><td colSpan={8} className="p-8 text-center text-slate-400">No se encontraron cuotas pendientes</td></tr>
                ) : (
                  cuotas.map(c => {
                    const socio = c.transaccion.socio;
                    const saldo = parseFloat(socio.saldo_disponible as any);
                    const monto = parseFloat(c.monto as any);
                    const tieneSaldo = saldo >= monto;
                    const tieneParcial = !tieneSaldo && saldo > 0;
                    
                    return (
                      <tr key={c.id} className={`transition-colors ${selectedIds.has(c.id) ? 'bg-emerald-50/50' : 'hover:bg-slate-50'}`}>
                        <td className="p-4 text-center">
                          <input 
                            type="checkbox"
                            checked={selectedIds.has(c.id)}
                            onChange={() => toggleSelect(c.id)}
                            className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          />
                        </td>
                        <td className="p-4">
                          <div className="font-semibold text-slate-800 text-sm">{socio.nombre} {socio.apellido}</div>
                          <div className="text-[11px] text-slate-400">Saldo: {formatMoney(saldo)}</div>
                        </td>
                        <td className="p-4 text-sm text-slate-600 font-medium">{socio.legajo}</td>
                        <td className="p-4 text-sm text-slate-600">{c.periodo.nombre}</td>
                        <td className="p-4">
                          <span className="bg-slate-100 text-slate-600 px-2 py-1 rounded-lg text-xs font-bold">
                            Nro {c.nro_cuota}
                          </span>
                        </td>
                        <td className="p-4 text-right font-black text-slate-800">{formatMoney(monto)}</td>
                        <td className="p-4 text-center">
                          {tieneSaldo ? (
                            <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 px-2 py-1 rounded-lg text-xs font-bold">
                              <span className="w-2 h-2 rounded-full bg-emerald-500"></span> Con saldo
                            </span>
                          ) : tieneParcial ? (
                            <span className="inline-flex items-center gap-1 bg-blue-50 text-blue-700 px-2 py-1 rounded-lg text-xs font-bold">
                              <span className="w-2 h-2 rounded-full bg-blue-500"></span> Saldo parcial
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-700 px-2 py-1 rounded-lg text-xs font-bold">
                              <span className="w-2 h-2 rounded-full bg-amber-500"></span> Sin saldo
                            </span>
                          )}
                        </td>
                        <td className="p-4 text-right">
                          <button
                            onClick={() => abrirModalCobro(c)}
                            disabled={saldo <= 0}
                            className="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                          >
                            ✏️ Elegir monto
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {lastPage > 1 && (
            <div className="p-4 border-t border-slate-100 flex justify-between items-center bg-slate-50/50">
              <span className="text-sm text-slate-500">Página {page} de {lastPage}</span>
              <div className="flex gap-2">
                <button disabled={page <= 1} onClick={() => fetchCuotas(page - 1)} className="px-4 py-2 rounded-xl text-sm font-medium bg-white border border-slate-200 text-slate-600 disabled:opacity-40 hover:bg-slate-50">Anterior</button>
                <button disabled={page >= lastPage} onClick={() => fetchCuotas(page + 1)} className="px-4 py-2 rounded-xl text-sm font-medium bg-white border border-slate-200 text-slate-600 disabled:opacity-40 hover:bg-slate-50">Siguiente</button>
              </div>
            </div>
          )}
        </div>

      </div>

      {/* Modal Cobro Individual / Parcial */}
      {cobroModal && (() => {
        const socio = cobroModal.cuota.transaccion.socio;
        const saldo = Math.max(0, parseFloat(socio.saldo_disponible as any) || 0);
        const montoCuota = parseFloat(cobroModal.cuota.monto as any) || 0;
        const montoIngresado = parseFloat(cobroModal.monto) || 0;
        const remanente = Math.max(0, Math.round((montoCuota - montoIngresado) * 100) / 100);
        const superaCuota = montoIngresado > montoCuota;
        const superaSaldo = montoIngresado > saldo;
        const invalido = montoIngresado <= 0 || superaCuota || superaSaldo;

        return (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => !cobrandoIndividual && setCobroModal(null)}>
            <div className="bg-white rounded-3xl p-6 w-full max-w-md shadow-2xl" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-lg font-black text-slate-800">Elegir monto a cobrar (Cuota Nro {cobroModal.cuota.nro_cuota})</h3>
                  <p className="text-xs text-slate-500">{socio.nombre} {socio.apellido} (Legajo {socio.legajo})</p>
                </div>
                <button onClick={() => setCobroModal(null)} className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 font-bold">×</button>
              </div>

              <div className="grid grid-cols-2 gap-3 mb-4">
                <div className="bg-slate-50 rounded-2xl p-3 border border-slate-100">
                  <p className="text-[11px] font-bold text-slate-400 uppercase">Cuota pendiente</p>
                  <p className="text-lg font-black text-slate-800">{formatMoney(montoCuota)}</p>
                </div>
                <div className="bg-emerald-50 rounded-2xl p-3 border border-emerald-100">
                  <p className="text-[11px] font-bold text-emerald-600 uppercase">Saldo del socio</p>
                  <p className="text-lg font-black text-emerald-700">{formatMoney(saldo)}</p>
                </div>
              </div>

              <div className="mb-3">
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Monto a cobrar ahora</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xl font-bold text-slate-400">$</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={montoCuota}
                    value={cobroModal.monto}
                    onChange={e => setCobroModal({ ...cobroModal, monto: e.target.value })}
                    className="w-full pl-9 pr-4 py-3.5 rounded-xl border border-slate-200 bg-slate-50 text-2xl font-black text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>
                <div className="flex gap-2 mt-2">
                  {saldo > 0 && saldo < montoCuota && (
                    <button
                      type="button"
                      onClick={() => setCobroModal({ ...cobroModal, monto: String(saldo) })}
                      className="text-xs font-bold px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100"
                    >
                      Usar saldo ({formatMoney(saldo)})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCobroModal({ ...cobroModal, monto: String(montoCuota) })}
                    className="text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200"
                  >
                    Total cuota ({formatMoney(montoCuota)})
                  </button>
                </div>
              </div>

              {superaCuota && (
                <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl p-3 mb-4">
                  ⚠️ El monto no puede ser mayor al pendiente de la cuota ({formatMoney(montoCuota)}).
                </p>
              )}

              {!superaCuota && superaSaldo && (
                <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl p-3 mb-4">
                  ⚠️ El socio solo tiene {formatMoney(saldo)} disponibles.
                </p>
              )}

              {!invalido && remanente > 0 && (
                <div className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4">
                  💡 <strong>Pago parcial:</strong> se cobrarán <strong>{formatMoney(montoIngresado)}</strong> ahora y quedarán <strong>{formatMoney(remanente)}</strong> pendientes en una cuota remanente.
                </div>
              )}

              <div className="flex gap-3 mt-5">
                <button
                  onClick={() => setCobroModal(null)}
                  disabled={cobrandoIndividual}
                  className="flex-1 py-3 rounded-xl border border-slate-200 text-sm font-bold text-slate-600 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  onClick={confirmarCobroIndividual}
                  disabled={invalido || cobrandoIndividual}
                  className="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {cobrandoIndividual ? 'Cobrando...' : `Confirmar ${montoIngresado > 0 ? formatMoney(montoIngresado) : ''}`}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
}
