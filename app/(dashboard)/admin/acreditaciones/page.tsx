'use client';

import { useState, useEffect, useCallback } from 'react';
import { api } from '@/lib/api';
import { TopBar } from '@/components/layout/Navigation';
import type { ApiResponse, PaginatedData, Periodo, Socio } from '@/lib/types';

function formatMoney(n: number) { return '$' + Math.round(n).toLocaleString('es-AR'); }
function formatDateTime(date: string) {
  return new Date(date).toLocaleString('es-AR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface AcreditacionRow {
  id: number;
  monto: number;
  estado: string;
  created_at: string;
  socio?: {
    id: number;
    nombre: string;
    apellido: string;
    legajo: string;
    deposito_automatico?: boolean;
  };
  periodo?: {
    id: number;
    nombre: string;
  };
  acreditado_por?: {
    id: number;
    name: string;
  } | number;
}

export default function AdminAcreditaciones() {
  const [activeTab, setActiveTab] = useState<'acreditar' | 'historial'>('acreditar');

  // Form & Selection state
  const [monto, setMonto] = useState('');
  const [procesando, setProcesando] = useState(false);
  const [descontarCuotas, setDescontarCuotas] = useState(true);
  const [pisarSaldo, setPisarSaldo] = useState(false);

  // Historial state
  const [historial, setHistorial] = useState<AcreditacionRow[]>([]);
  const [histLoading, setHistLoading] = useState(false);
  const [histSearch, setHistSearch] = useState('');
  const [histPeriodoId, setHistPeriodoId] = useState('');
  const [histDeposito, setHistDeposito] = useState('');
  const [histPage, setHistPage] = useState(1);
  const [histLastPage, setHistLastPage] = useState(1);
  const [histTotalCount, setHistTotalCount] = useState(0);
  const [histTotalMonto, setHistTotalMonto] = useState(0);
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  
  // Socios list state
  const [socios, setSocios] = useState<Socio[]>([]);
  const [search, setSearch] = useState('');
  const [loadingSocios, setLoadingSocios] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  // Derived state
  const sociosAutomaticos = socios.filter(s => s.deposito_automatico);
  const sociosRevision = socios.filter(s => !s.deposito_automatico);

  const [visibleAuto, setVisibleAuto] = useState(50);
  const [visibleRev, setVisibleRev] = useState(50);

  // Guia Modal state
  const [showGuiaModal, setShowGuiaModal] = useState(false);
  const [guiaData, setGuiaData] = useState<any[]>([]);
  const [guiaUltimoPeriodo, setGuiaUltimoPeriodo] = useState<string | null>(null);
  const [guiaPeriodoActual, setGuiaPeriodoActual] = useState<string | null>(null);
  const [guiaSearch, setGuiaSearch] = useState('');
  const [guiaSelectedIds, setGuiaSelectedIds] = useState<Set<number>>(new Set());
  const [loadingGuia, setLoadingGuia] = useState(false);
  const [procesandoGuia, setProcesandoGuia] = useState(false);

  const cargarGuia = () => {
    setLoadingGuia(true);
    api.get<ApiResponse<any[]> & { ultimo_periodo_nombre?: string | null; periodo_actual_nombre?: string | null }>('/admin/acreditaciones/revision-mes-anterior')
      .then(res => {
        setGuiaData(res.data || []);
        setGuiaUltimoPeriodo(res.ultimo_periodo_nombre || null);
        setGuiaPeriodoActual(res.periodo_actual_nombre || null);
      })
      .catch(err => alert('Error al cargar guía: ' + err.message))
      .finally(() => setLoadingGuia(false));
  };

  const handleOpenGuia = () => {
    setShowGuiaModal(true);
    setGuiaSearch('');
    setGuiaSelectedIds(new Set());
    cargarGuia();
  };

  const toggleGuiaSocio = (socioId: number) => {
    setGuiaSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(socioId)) next.delete(socioId);
      else next.add(socioId);
      return next;
    });
  };

  const acreditarDesdeGuia = async (items: any[]) => {
    const validos = items.filter(d => Number(d.monto_total) > 0 && d.socio_id);
    if (validos.length === 0) return;

    const modoSaldo = pisarSaldo ? 'PISAR el saldo (reemplazar)' : 'SUMAR al saldo actual';
    const modoCuotas = descontarCuotas ? 'SÍ descontar cuotas del período' : 'NO descontar cuotas';
    const resumenTexto = validos.length === 1
      ? `¿Confirmás acreditar ${formatMoney(validos[0].monto_total)} a ${validos[0].nombre} ${validos[0].apellido}?\n\n• Modo: ${modoSaldo}\n• Cuotas: ${modoCuotas}`
      : `¿Confirmás acreditar el mismo último monto a ${validos.length} socio(s) seleccionados?\n\n• Modo: ${modoSaldo}\n• Cuotas: ${modoCuotas}`;

    if (!confirm(resumenTexto)) return;

    setProcesandoGuia(true);
    try {
      // Agrupar socios por monto para usar el mismo endpoint acreditacionMasiva sin duplicar lógica
      const porMonto = new Map<number, number[]>();
      validos.forEach(d => {
        const m = Number(d.monto_total);
        if (!porMonto.has(m)) porMonto.set(m, []);
        porMonto.get(m)!.push(d.socio_id);
      });

      let totalSocios = 0;
      let totalCuotas = 0;
      for (const [m, ids] of porMonto.entries()) {
        const res = await api.post<{ success: boolean; data: { socios_acreditados: number; monto: number; cuotas_cobradas: number } }>('/admin/acreditaciones/masiva', {
          monto: m,
          socio_ids: ids,
          descontar_cuotas: descontarCuotas,
          pisar_saldo: pisarSaldo,
        });
        totalSocios += res.data.socios_acreditados;
        totalCuotas += res.data.cuotas_cobradas;
      }

      alert(`✅ Acreditación completada para ${totalSocios} socio(s). Se cobraron ${totalCuotas} cuotas pendientes automáticamente.`);
      setGuiaSelectedIds(new Set());
      fetchSocios();
      cargarGuia();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Error al acreditar desde la guía');
    } finally {
      setProcesandoGuia(false);
    }
  };

  // Fetch Socios (Unpaginated for easy selection)
  const fetchSocios = useCallback(() => {
    setLoadingSocios(true);
    api.get<ApiResponse<Socio[]>>(`/admin/socios?unpaginated=true${search ? `&search=${search}` : ''}`)
      .then((res) => { 
        // Solo mostramos socios activos para acreditar
        const activeSocios = res.data.filter(s => s.estado === 'activo' && (!s.user || s.user.estado === 'activo'));
        setSocios(activeSocios); 
        
        // Auto-select automáticos
        if (!search) {
          const defaultSelected = new Set<number>();
          activeSocios.forEach(s => {
            if (s.deposito_automatico) defaultSelected.add(s.id);
          });
          setSelectedIds(defaultSelected);
        }
      })
      .finally(() => setLoadingSocios(false));
  }, [search]);

  // Debounced search for Socios
  useEffect(() => {
    const timer = setTimeout(() => {
      fetchSocios();
    }, 400);
    return () => clearTimeout(timer);
  }, [search, fetchSocios]);

  // Fetch Periodos for Historial filter
  useEffect(() => {
    api.get<ApiResponse<Periodo[]>>('/admin/periodos')
      .then((res) => setPeriodos(res.data || []))
      .catch(() => {});
  }, []);

  const fetchHistorial = useCallback((p: number) => {
    setHistLoading(true);
    const params = new URLSearchParams({ page: String(p) });
    if (histSearch.trim()) params.append('search', histSearch.trim());
    if (histPeriodoId) params.append('periodo_id', histPeriodoId);
    if (histDeposito) params.append('deposito', histDeposito);

    api.get<ApiResponse<PaginatedData<AcreditacionRow>> & { total_monto?: number }>(`/admin/acreditaciones?${params.toString()}`)
      .then((res) => {
        setHistorial(res.data.data || []);
        setHistPage(res.data.current_page);
        setHistLastPage(res.data.last_page);
        setHistTotalCount(res.data.total || 0);
        setHistTotalMonto(Number(res.total_monto ?? 0));
      })
      .catch(() => {})
      .finally(() => setHistLoading(false));
  }, [histSearch, histPeriodoId, histDeposito]);

  useEffect(() => {
    if (activeTab !== 'historial') return;
    const timer = setTimeout(() => {
      fetchHistorial(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [activeTab, fetchHistorial]);

  // Selection handlers
  const toggleSocio = (id: number) => {
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) newSet.delete(id);
    else newSet.add(id);
    setSelectedIds(newSet);
  };

  const handleScrollAuto = (e: React.UIEvent<HTMLDivElement>) => {
    const bottom = e.currentTarget.scrollHeight - e.currentTarget.scrollTop <= e.currentTarget.clientHeight + 100;
    if (bottom && visibleAuto < sociosAutomaticos.length) {
      setVisibleAuto(prev => prev + 50);
    }
  };

  const handleScrollRev = (e: React.UIEvent<HTMLDivElement>) => {
    const bottom = e.currentTarget.scrollHeight - e.currentTarget.scrollTop <= e.currentTarget.clientHeight + 100;
    if (bottom && visibleRev < sociosRevision.length) {
      setVisibleRev(prev => prev + 50);
    }
  };

  const toggleAllAutomaticos = () => {
    const allAutoIds = sociosAutomaticos.map(s => s.id);
    const areAllSelected = allAutoIds.every(id => selectedIds.has(id));
    
    setSelectedIds(newSet => {
      const temp = new Set(newSet);
      if (areAllSelected) {
        allAutoIds.forEach(id => temp.delete(id));
      } else {
        allAutoIds.forEach(id => temp.add(id));
      }
      return temp;
    });
  };

  const toggleAllRevision = () => {
    const allRevIds = sociosRevision.map(s => s.id);
    const areAllSelected = allRevIds.every(id => selectedIds.has(id));
    
    setSelectedIds(newSet => {
      const temp = new Set(newSet);
      if (areAllSelected) {
        allRevIds.forEach(id => temp.delete(id));
      } else {
        allRevIds.forEach(id => temp.add(id));
      }
      return temp;
    });
  };

  const allAutoSelectedInView = sociosAutomaticos.length > 0 && sociosAutomaticos.every(s => selectedIds.has(s.id));
  const allRevSelectedInView = sociosRevision.length > 0 && sociosRevision.every(s => selectedIds.has(s.id));

  // Submit
  const handleAcreditar = async () => {
    const m = parseFloat(monto);
    if (!m || m <= 0) return;
    if (selectedIds.size === 0) return;

    if (!confirm(`¿Estás seguro de ${pisarSaldo ? 'PISAR el saldo y dejar en' : 'acreditar'} ${formatMoney(m)} a los ${selectedIds.size} socios seleccionados? Esta acción no se puede deshacer.`)) return;

    setProcesando(true);
    try {
      const res = await api.post<{ success: boolean; data: { socios_acreditados: number; monto: number; cuotas_cobradas: number } }>('/admin/acreditaciones/masiva', { 
        monto: m,
        socio_ids: Array.from(selectedIds),
        descontar_cuotas: descontarCuotas,
        pisar_saldo: pisarSaldo
      });
      alert(`✅ ${pisarSaldo ? 'Saldo pisado' : 'Acreditación'} exitosa. Se ${pisarSaldo ? 'fijó' : 'acreditó'} ${formatMoney(res.data.monto)} a ${res.data.socios_acreditados} socios. Se cobraron ${res.data.cuotas_cobradas} cuotas pendientes automáticamente.`);
      setMonto('');
      fetchSocios();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Error al acreditar');
    } finally {
      setProcesando(false);
    }
  };

  return (
    <>
      <TopBar title="Acreditaciones" subtitle="Asignación e historial de depósitos" />
      <div className="p-4 md:p-6 space-y-6">

        {/* Pestañas */}
        <div className="inline-flex bg-slate-100 p-1.5 rounded-2xl border border-slate-200 gap-1">
          <button
            onClick={() => setActiveTab('acreditar')}
            className={`px-5 py-2.5 rounded-xl text-sm font-bold transition-all ${
              activeTab === 'acreditar'
                ? 'bg-white text-emerald-700 shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            💰 Acreditar saldo
          </button>
          <button
            onClick={() => setActiveTab('historial')}
            className={`px-5 py-2.5 rounded-xl text-sm font-bold transition-all ${
              activeTab === 'historial'
                ? 'bg-white text-emerald-700 shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            📜 Historial de depósitos
          </button>
        </div>

        {activeTab === 'acreditar' ? (
        <>
        {/* Panel Superior: Selección de Monto y Botón */}
        <div className="bg-gradient-to-br from-emerald-600 to-teal-500 rounded-3xl p-6 md:p-8 text-white shadow-xl shadow-emerald-500/20 sticky top-4 z-10">
          <div className="max-w-4xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6">
            <div>
              <h2 className="text-xl font-black mb-1">Acreditación de saldo</h2>
              <p className="text-emerald-100 text-sm">
                Seleccioná los socios de las listas y asigná el monto a acreditar.
              </p>
              <button 
                onClick={handleOpenGuia}
                className="mt-3 px-4 py-2 bg-emerald-500/30 hover:bg-emerald-500/50 text-emerald-50 rounded-xl text-sm font-bold border border-emerald-400/30 transition-colors flex items-center gap-2"
              >
                📋 Ver guía mes anterior
              </button>
            </div>
            
            <div className="flex flex-col sm:flex-row gap-4 items-center w-full md:w-auto">
              <div className="relative w-full sm:w-48">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-emerald-800 font-bold text-xl">$</span>
                <input 
                  type="number" 
                  value={monto} 
                  onChange={(e) => setMonto(e.target.value)} 
                  placeholder="Monto" 
                  className="w-full pl-10 pr-4 py-3.5 rounded-2xl bg-white text-emerald-900 text-xl font-black outline-none focus:ring-4 focus:ring-emerald-300 transition-all placeholder-emerald-300/50"
                />
              </div>
              <button 
                onClick={handleAcreditar} 
                disabled={procesando || !monto || parseFloat(monto) <= 0 || selectedIds.size === 0}
                className="w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-slate-900 text-white font-bold hover:bg-slate-800 disabled:opacity-50 transition-all shadow-lg shadow-slate-900/20 whitespace-nowrap flex items-center justify-center gap-2"
              >
                {procesando ? 'Procesando...' : `Acreditar a ${selectedIds.size} socio(s)`}
              </button>
            </div>
          </div>
          <div className="mt-4 flex flex-col md:flex-row items-center justify-end max-w-4xl mx-auto gap-3">
            <label className="flex items-center gap-2.5 cursor-pointer bg-white/10 px-4 py-2.5 rounded-xl text-sm font-medium text-emerald-50 hover:bg-white/20 transition-colors border border-white/10 w-full md:w-auto">
              <input 
                type="checkbox" 
                checked={descontarCuotas} 
                onChange={(e) => setDescontarCuotas(e.target.checked)}
                className="w-5 h-5 rounded border-white/20 text-slate-900 focus:ring-white/50 bg-white/10"
              />
              <span>Descontar cuotas del período automáticamente</span>
            </label>
            <label className={`flex items-center gap-2.5 cursor-pointer px-4 py-2.5 rounded-xl text-sm font-medium transition-colors border w-full md:w-auto ${
              pisarSaldo 
                ? 'bg-amber-400/30 border-amber-300/50 text-amber-100 hover:bg-amber-400/40' 
                : 'bg-white/10 border-white/10 text-emerald-50 hover:bg-white/20'
            }`}>
              <input 
                type="checkbox" 
                checked={pisarSaldo} 
                onChange={(e) => setPisarSaldo(e.target.checked)}
                className="w-5 h-5 rounded border-white/20 text-slate-900 focus:ring-white/50 bg-white/10"
              />
              <span>⚠️ Pisar saldo (reemplazar, no sumar)</span>
            </label>
          </div>
        </div>

        <div className="mb-4">
          <input 
            type="text" 
            value={search} 
            onChange={(e) => setSearch(e.target.value)} 
            placeholder="Buscar por nombre o legajo en ambas listas..." 
            className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-all shadow-sm" 
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          
          {/* Columna Izquierda: Socios Automáticos */}
          <div className="bg-white rounded-3xl border border-emerald-200 shadow-sm overflow-hidden flex flex-col h-[600px]">
            <div className="p-5 border-b border-emerald-100 bg-emerald-50">
              <h3 className="text-base font-bold text-emerald-800 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                Depósito Automático
              </h3>
              <p className="text-xs text-emerald-600 mt-1">Estos socios reciben el depósito completo mensualmente.</p>
            </div>
            
            <div className="flex-1 overflow-y-auto" onScroll={handleScrollAuto}>
              {loadingSocios ? (
                <div className="p-12 flex justify-center"><div className="w-8 h-8 border-4 border-emerald-500/30 border-t-emerald-500 rounded-full animate-spin" /></div>
              ) : sociosAutomaticos.length === 0 ? (
                <div className="p-12 text-center"><p className="text-slate-400 text-sm">No se encontraron socios.</p></div>
              ) : (
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10 shadow-sm">
                    <tr>
                      <th className="px-4 py-3 text-left w-12">
                        <input 
                          type="checkbox" 
                          checked={allAutoSelectedInView}
                          onChange={toggleAllAutomaticos}
                          className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          title="Seleccionar todos"
                        />
                      </th>
                      <th className="text-left px-2 py-3 font-bold text-slate-500 text-xs uppercase">Socio</th>
                      <th className="text-right px-4 py-3 font-bold text-slate-500 text-xs uppercase">Saldo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {sociosAutomaticos.slice(0, visibleAuto).map((s) => (
                      <tr key={s.id} onClick={() => toggleSocio(s.id)} className={`transition-colors cursor-pointer ${selectedIds.has(s.id) ? 'bg-emerald-50/50' : 'hover:bg-slate-50'}`}>
                        <td className="px-4 py-3">
                          <input 
                            type="checkbox" 
                            checked={selectedIds.has(s.id)}
                            readOnly
                            className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 pointer-events-none"
                          />
                        </td>
                        <td className="px-2 py-3">
                          <p className="font-semibold text-slate-800">{s.nombre} {s.apellido}</p>
                          <p className="font-mono text-slate-500 text-[10px]">{s.legajo}</p>
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-emerald-600">{formatMoney(s.saldo_disponible)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            
            <div className="p-4 border-t border-slate-100 bg-slate-50 text-xs font-bold text-slate-500 text-center">
              {sociosAutomaticos.length} socio(s)
            </div>
          </div>

          {/* Columna Derecha: Socios en Revisión */}
          <div className="bg-white rounded-3xl border border-amber-200 shadow-sm overflow-hidden flex flex-col h-[600px]">
            <div className="p-5 border-b border-amber-100 bg-amber-50">
              <h3 className="text-base font-bold text-amber-800 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                En Revisión
              </h3>
              <p className="text-xs text-amber-600 mt-1">Socios que requieren revisar el monto a depositar.</p>
            </div>
            
            <div className="flex-1 overflow-y-auto" onScroll={handleScrollRev}>
              {loadingSocios ? (
                <div className="p-12 flex justify-center"><div className="w-8 h-8 border-4 border-amber-500/30 border-t-amber-500 rounded-full animate-spin" /></div>
              ) : sociosRevision.length === 0 ? (
                <div className="p-12 text-center"><p className="text-slate-400 text-sm">No se encontraron socios.</p></div>
              ) : (
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10 shadow-sm">
                    <tr>
                      <th className="px-4 py-3 text-left w-12">
                        <input 
                          type="checkbox" 
                          checked={allRevSelectedInView}
                          onChange={toggleAllRevision}
                          className="w-4 h-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                          title="Seleccionar todos"
                        />
                      </th>
                      <th className="text-left px-2 py-3 font-bold text-slate-500 text-xs uppercase">Socio</th>
                      <th className="text-right px-4 py-3 font-bold text-slate-500 text-xs uppercase">Saldo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {sociosRevision.slice(0, visibleRev).map((s) => (
                      <tr key={s.id} onClick={() => toggleSocio(s.id)} className={`transition-colors cursor-pointer ${selectedIds.has(s.id) ? 'bg-amber-50/50' : 'hover:bg-slate-50'}`}>
                        <td className="px-4 py-3">
                          <input 
                            type="checkbox" 
                            checked={selectedIds.has(s.id)}
                            readOnly
                            className="w-4 h-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500 pointer-events-none"
                          />
                        </td>
                        <td className="px-2 py-3">
                          <p className="font-semibold text-slate-800">{s.nombre} {s.apellido}</p>
                          <p className="font-mono text-slate-500 text-[10px]">{s.legajo}</p>
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-emerald-600">{formatMoney(s.saldo_disponible)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            
            <div className="p-4 border-t border-slate-100 bg-slate-50 text-xs font-bold text-slate-500 text-center">
              {sociosRevision.length} socio(s)
            </div>
          </div>

        </div>
        </>
        ) : (
        <div className="space-y-5">
          {/* Filtros del Historial */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Buscar socio</label>
                <input
                  type="text"
                  value={histSearch}
                  onChange={(e) => setHistSearch(e.target.value)}
                  placeholder="Legajo, nombre o apellido..."
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Período / Mes</label>
                <select
                  value={histPeriodoId}
                  onChange={(e) => setHistPeriodoId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm outline-none focus:border-emerald-500 capitalize"
                >
                  <option value="">Todos los períodos</option>
                  {periodos.map((p) => (
                    <option key={p.id} value={p.id}>{p.nombre}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Tipo de socio</label>
                <select
                  value={histDeposito}
                  onChange={(e) => setHistDeposito(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm outline-none focus:border-emerald-500"
                >
                  <option value="">Todos</option>
                  <option value="automatico">Automático</option>
                  <option value="revision">En Revisión</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-3">
                <div className="bg-emerald-50 border border-emerald-200 px-4 py-2 rounded-2xl">
                  <span className="text-xs font-bold text-emerald-700 uppercase mr-2">Total acreditado:</span>
                  <span className="text-base font-black text-emerald-700">{formatMoney(histTotalMonto)}</span>
                </div>
                <div className="bg-slate-100 px-4 py-2 rounded-2xl text-xs font-bold text-slate-600">
                  {histTotalCount} depósito(s)
                </div>
              </div>
              {(histSearch || histPeriodoId || histDeposito) && (
                <button
                  onClick={() => { setHistSearch(''); setHistPeriodoId(''); setHistDeposito(''); }}
                  className="text-xs font-bold text-slate-500 hover:text-slate-700 underline"
                >
                  Limpiar filtros
                </button>
              )}
            </div>
          </div>

          {/* Tabla / Cards del Historial */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            {histLoading ? (
              <div className="p-12 flex justify-center">
                <div className="w-8 h-8 border-4 border-emerald-500/30 border-t-emerald-500 rounded-full animate-spin" />
              </div>
            ) : historial.length === 0 ? (
              <div className="p-12 text-center text-slate-400 text-sm">
                No se encontraron depósitos con los filtros seleccionados.
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500 font-bold">
                        <th className="text-left px-4 py-3">Fecha</th>
                        <th className="text-left px-4 py-3">Legajo</th>
                        <th className="text-left px-4 py-3">Socio</th>
                        <th className="text-left px-4 py-3">Período</th>
                        <th className="text-right px-4 py-3">Monto</th>
                        <th className="text-left px-4 py-3">Acreditado por</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {historial.map((a) => (
                        <tr key={a.id} className="hover:bg-slate-50 transition-colors">
                          <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{formatDateTime(a.created_at)}</td>
                          <td className="px-4 py-3 font-mono font-bold text-slate-600">{a.socio?.legajo || '-'}</td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-800">
                              {a.socio ? `${a.socio.nombre} ${a.socio.apellido}` : 'Socio eliminado'}
                            </div>
                            {a.socio && (
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                a.socio.deposito_automatico
                                  ? 'bg-emerald-50 text-emerald-600 border-emerald-200'
                                  : 'bg-amber-50 text-amber-600 border-amber-200'
                              }`}>
                                {a.socio.deposito_automatico ? 'Automático' : 'Revisión'}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-600 capitalize">{a.periodo?.nombre || '-'}</td>
                          <td className="px-4 py-3 text-right font-black text-emerald-600 whitespace-nowrap">
                            +{formatMoney(Number(a.monto))}
                          </td>
                          <td className="px-4 py-3 text-slate-500 text-xs">
                            {typeof a.acreditado_por === 'object' && a.acreditado_por ? a.acreditado_por.name : '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile cards */}
                <div className="md:hidden divide-y divide-slate-100">
                  {historial.map((a) => (
                    <div key={a.id} className="p-4 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-slate-800 text-sm">
                            {a.socio ? `${a.socio.nombre} ${a.socio.apellido}` : 'Socio eliminado'}
                          </p>
                          <p className="text-xs font-mono text-slate-500">Legajo {a.socio?.legajo || '-'}</p>
                        </div>
                        <p className="text-base font-black text-emerald-600">+{formatMoney(Number(a.monto))}</p>
                      </div>
                      <div className="flex items-center justify-between text-xs text-slate-400">
                        <span className="capitalize">{a.periodo?.nombre || '-'}</span>
                        <span>{formatDateTime(a.created_at)}</span>
                      </div>
                    </div>
                  ))}
                </div>

                {histLastPage > 1 && (
                  <div className="p-4 border-t border-slate-100 flex items-center justify-between bg-slate-50/50">
                    <span className="text-xs font-semibold text-slate-500">Página {histPage} de {histLastPage}</span>
                    <div className="flex gap-2">
                      <button
                        disabled={histPage <= 1}
                        onClick={() => fetchHistorial(histPage - 1)}
                        className="px-4 py-2 rounded-xl text-sm font-medium bg-white border border-slate-200 text-slate-600 disabled:opacity-40 hover:bg-slate-50"
                      >
                        Anterior
                      </button>
                      <button
                        disabled={histPage >= histLastPage}
                        onClick={() => fetchHistorial(histPage + 1)}
                        className="px-4 py-2 rounded-xl text-sm font-medium bg-white border border-slate-200 text-slate-600 disabled:opacity-40 hover:bg-slate-50"
                      >
                        Siguiente
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        )}
      </div>

      {showGuiaModal && (() => {
        const q = guiaSearch.trim().toLowerCase();
        const filtrados = guiaData.filter(d =>
          !q ||
          String(d.legajo || '').toLowerCase().includes(q) ||
          `${d.nombre} ${d.apellido}`.toLowerCase().includes(q)
        );
        const seleccionables = filtrados.filter(d => Number(d.monto_total) > 0);
        const allSelected = seleccionables.length > 0 && seleccionables.every(d => guiaSelectedIds.has(d.socio_id));
        const seleccionados = guiaData.filter(d => guiaSelectedIds.has(d.socio_id) && Number(d.monto_total) > 0);

        return (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => !procesandoGuia && setShowGuiaModal(false)}>
          <div className="bg-white rounded-3xl p-6 w-full max-w-4xl shadow-2xl flex flex-col h-[85vh]" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-start gap-4 mb-4">
              <div>
                <h3 className="text-lg font-black text-slate-800">📋 Guía de depósitos (Socios en Revisión)</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Período anterior: <strong className="text-emerald-700 capitalize">{guiaUltimoPeriodo || '-'}</strong>
                  {guiaPeriodoActual && <> · Período actual: <strong className="text-blue-700 capitalize">{guiaPeriodoActual}</strong></>}
                </p>
              </div>
              <button onClick={() => setShowGuiaModal(false)} className="text-slate-400 hover:text-slate-600 font-bold p-1 text-xl">×</button>
            </div>

            {/* Opciones de acreditación visibles dentro del modal */}
            <div className="flex flex-col sm:flex-row gap-2 mb-3">
              <input
                type="text"
                value={guiaSearch}
                onChange={e => setGuiaSearch(e.target.value)}
                placeholder="Buscar por legajo o nombre..."
                className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm outline-none focus:border-emerald-500"
              />
              <label className="flex items-center gap-2 cursor-pointer px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700">
                <input
                  type="checkbox"
                  checked={descontarCuotas}
                  onChange={e => setDescontarCuotas(e.target.checked)}
                  className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                />
                <span>Descontar cuotas</span>
              </label>
              <label className={`flex items-center gap-2 cursor-pointer px-3 py-2 rounded-xl border text-xs font-bold ${
                pisarSaldo ? 'bg-amber-50 border-amber-300 text-amber-800' : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}>
                <input
                  type="checkbox"
                  checked={pisarSaldo}
                  onChange={e => setPisarSaldo(e.target.checked)}
                  className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500"
                />
                <span>⚠️ Pisar saldo</span>
              </label>
            </div>

            <div className="flex-1 overflow-y-auto bg-slate-50 rounded-2xl border border-slate-200">
              {loadingGuia ? (
                <div className="p-12 flex justify-center"><div className="w-8 h-8 border-4 border-emerald-500/30 border-t-emerald-500 rounded-full animate-spin" /></div>
              ) : filtrados.length === 0 ? (
                <div className="p-12 text-center text-slate-500 text-sm">No se encontraron socios en revisión.</div>
              ) : (
                <table className="w-full text-sm text-left">
                  <thead className="sticky top-0 bg-white border-b border-slate-200 shadow-sm z-10">
                    <tr>
                      <th className="px-3 py-3 w-10 text-center">
                        <input
                          type="checkbox"
                          checked={allSelected}
                          onChange={() => {
                            if (allSelected) {
                              setGuiaSelectedIds(prev => {
                                const next = new Set(prev);
                                seleccionables.forEach(d => next.delete(d.socio_id));
                                return next;
                              });
                            } else {
                              setGuiaSelectedIds(prev => {
                                const next = new Set(prev);
                                seleccionables.forEach(d => next.add(d.socio_id));
                                return next;
                              });
                            }
                          }}
                          className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          title="Seleccionar todos con depósito previo"
                        />
                      </th>
                      <th className="px-3 py-3 font-bold text-slate-500 text-xs uppercase">Legajo</th>
                      <th className="px-3 py-3 font-bold text-slate-500 text-xs uppercase">Socio / Saldo actual</th>
                      <th className="px-3 py-3 font-bold text-slate-500 text-xs uppercase text-right capitalize">{guiaUltimoPeriodo || 'Mes anterior'}</th>
                      <th className="px-3 py-3 font-bold text-blue-600 text-xs uppercase text-right capitalize">{guiaPeriodoActual || 'Mes actual'}</th>
                      <th className="px-3 py-3 font-bold text-slate-500 text-xs uppercase text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtrados.map((d) => {
                      const tieneAnterior = Number(d.monto_total) > 0;
                      const tieneActual = Number(d.monto_actual) > 0;
                      const isSelected = guiaSelectedIds.has(d.socio_id);
                      return (
                      <tr key={d.socio_id} className={`transition-colors ${!tieneAnterior && !tieneActual ? 'opacity-60 bg-slate-50' : isSelected ? 'bg-emerald-50/70' : 'bg-white hover:bg-slate-50'}`}>
                        <td className="px-3 py-3 text-center">
                          <input
                            type="checkbox"
                            disabled={!tieneAnterior}
                            checked={isSelected}
                            onChange={() => toggleGuiaSocio(d.socio_id)}
                            className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 disabled:opacity-30"
                          />
                        </td>
                        <td className="px-3 py-3 font-mono text-slate-500 text-xs font-bold">{d.legajo}</td>
                        <td className="px-3 py-3">
                          <div className="font-bold text-slate-800">{d.nombre} {d.apellido}</div>
                          <div className="text-[11px] text-slate-500">Saldo actual: <strong className="text-slate-700">{formatMoney(Number(d.saldo_disponible || 0))}</strong></div>
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          {tieneAnterior ? (
                            <div>
                              <div className="font-black text-emerald-600">{formatMoney(Number(d.monto_total))}</div>
                              <div className="text-[10px] font-bold text-slate-500">
                                {d.cantidad_anterior} {d.cantidad_anterior === 1 ? 'depósito' : 'depósitos'}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[10px] bg-slate-200 text-slate-500 px-2 py-0.5 rounded-full uppercase font-bold">$0</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          {tieneActual ? (
                            <div>
                              <div className="font-black text-blue-600">{formatMoney(Number(d.monto_actual))}</div>
                              <div className="text-[10px] font-bold text-blue-500">
                                {d.cantidad_actual} {d.cantidad_actual === 1 ? 'depósito' : 'depósitos'}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-300 font-bold">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right">
                          {tieneAnterior && (
                            <button
                              onClick={() => acreditarDesdeGuia([d])}
                              disabled={procesandoGuia}
                              className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold transition-colors disabled:opacity-40 whitespace-nowrap"
                            >
                              💰 Repetir {formatMoney(Number(d.monto_total))}
                            </button>
                          )}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs font-semibold text-slate-500">
                {seleccionados.length > 0
                  ? `${seleccionados.length} socio(s) seleccionado(s) — Total a acreditar: ${formatMoney(seleccionados.reduce((acc, d) => acc + Number(d.monto_total), 0))}`
                  : `${filtrados.length} socio(s) en revisión`}
              </div>
              <div className="flex gap-2">
                {seleccionados.length > 0 && (
                  <button
                    onClick={() => acreditarDesdeGuia(seleccionados)}
                    disabled={procesandoGuia}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-sm disabled:opacity-50 transition-colors"
                  >
                    {procesandoGuia ? 'Acreditando...' : `💰 Acreditar último monto a ${seleccionados.length} socio(s)`}
                  </button>
                )}
                <button
                  onClick={() => setShowGuiaModal(false)}
                  disabled={procesandoGuia}
                  className="px-6 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-sm font-bold hover:bg-slate-200 transition-colors"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
        );
      })()}
    </>
  );
}
