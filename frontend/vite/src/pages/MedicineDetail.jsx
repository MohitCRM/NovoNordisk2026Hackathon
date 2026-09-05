import React, { useState, useEffect } from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Flag, Box, AlertCircle, History, Play, Trash2, X } from 'lucide-react';
import { 
  ComposedChart, Line, Area, XAxis, YAxis, CartesianGrid, Tooltip, 
  ResponsiveContainer, ReferenceArea, ReferenceLine 
} from 'recharts';
import axiosClient from '../utils/axiosclient';

export default function MedicineDetail() {
  const { series_id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentForecastId = searchParams.get('forecast_id');

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [forecasts, setForecasts] = useState([]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [activeGraph, setActiveGraph] = useState('doh'); // 'doh', 'demand', 'supply'

  const getBandDefinition = (band, safetyStock = 24) => {
    const lo = Math.round(0.8 * safetyStock);
    const mid = Math.round(1.0 * safetyStock);
    const hi = Math.round(3.0 * safetyStock);
    switch(band) {
      case 'overstock': return `>= ${hi} days of inventory`;
      case 'healthy': return `${mid}-${hi - 1} days of inventory`;
      case 'understock': return `${lo}-${mid - 1} days of inventory`;
      case 'stockout_risk': return `< ${lo} days of inventory`;
      default: return '';
    }
  };

  const getSeverityDefinition = (severity) => {
    switch(severity) {
      case 'critical': return 'Best-case bound crossed threshold';
      case 'firm': return 'Expected forecast crossed threshold';
      case 'soft': return 'Worst-case bound crossed threshold';
      default: return '';
    }
  };

  const getBandStyles = (band) => {
    switch(band) {
      case 'stockout_risk': return 'bg-[var(--color-status-risk-bg)] text-[var(--color-status-risk)] border-[var(--color-status-risk)]';
      case 'overstock': return 'bg-[var(--color-status-overstock-bg)] text-[var(--color-status-overstock)] border-[var(--color-status-overstock)]';
      default: return 'bg-[var(--color-status-understock-bg)] text-[var(--color-status-understock)] border-[var(--color-status-understock)]';
    }
  };

  useEffect(() => {
    fetchDetail();
    fetchForecastHistory();
  }, [series_id, currentForecastId]);

  const fetchDetail = async () => {
    try {
      setLoading(true);
      const url = `/series/${series_id}/detail${currentForecastId ? `?forecast_id=${currentForecastId}` : ''}`;
      const res = await axiosClient.get(url);
      if (res.data.success) {
        setData(res.data.data);
      }
    } catch (error) {
      console.error("Failed to fetch medicine detail", error);
    } finally {
      setLoading(false);
    }
  };

  const fetchForecastHistory = async () => {
    try {
      const res = await axiosClient.get(`/series/${series_id}/forecasts`);
      if (res.data.success) {
        setForecasts(res.data.data);
      }
    } catch (error) {
      console.error("Failed to fetch forecast history", error);
    }
  };

  const handleGenerateForecast = async () => {
    try {
      setIsGenerating(true);
      const res = await axiosClient.post(`/series/${series_id}/run-pipeline`);
      if (res.data.success) {
        await fetchForecastHistory();
        await fetchDetail();
        setIsSidebarOpen(false);
      }
    } catch (error) {
      console.error("Pipeline failed", error);
      alert("Failed to generate forecast");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDeleteForecast = async (id) => {
    if (!confirm('Are you sure you want to delete this forecast?')) return;
    try {
      await axiosClient.delete(`/series/${series_id}/forecasts/${id}`);
      if (currentForecastId === id) {
        setSearchParams({});
      }
      await fetchForecastHistory();
    } catch (error) {
      console.error("Failed to delete forecast", error);
    }
  };

  if (loading && !data) {
    return <div className="p-10 text-[var(--color-text-secondary)]">Loading...</div>;
  }

  if (!data || !data.series) {
    return <div className="p-10 text-[var(--color-status-risk)]">Series not found</div>;
  }

  const { series, forecast, alert, anomalies, actuals } = data;

  let chartData = [];
  
  if (forecast && forecast.doh_trajectory) {
    chartData = forecast.doh_trajectory.map((t, index) => {
      const d = forecast.demand_forecast?.[index] || {};
      const s = forecast.supply_forecast?.[index] || {};
      return {
        week: t.week.substring(5, 10), // MM-DD
        doh_point: t.doh_point,
        range: [t.doh_lower, t.doh_upper],
        demand_point: d.point,
        demand_range: [d.lower, d.upper],
        supply_point: s.point,
        supply_range: [s.lower, s.upper],
      };
    });
  }

  let breachIndex = -1;
  if (alert && forecast && forecast.doh_trajectory) {
    breachIndex = alert.weeks_until_breach > 0 ? alert.weeks_until_breach - 1 : 0;
  }

  return (
    <div className="min-h-screen bg-[var(--color-bg-flightops)] text-[var(--color-text-primary)] p-6 md:p-12 font-sans selection:bg-[#30363d] relative overflow-hidden">
      
      {/* Sidebar Overlay */}
      {isSidebarOpen && (
        <div 
          className="fixed inset-0 bg-black/50 z-40" 
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Forecast History Sidebar */}
      <div className={`fixed top-0 right-0 h-full w-96 bg-[#161b22] border-l border-[#30363d] z-50 transform transition-transform duration-300 ease-in-out ${isSidebarOpen ? 'translate-x-0' : 'translate-x-full'} flex flex-col shadow-2xl`}>
        <div className="p-6 border-b border-[#30363d] flex justify-between items-center bg-[#0d1117]">
          <h2 className="text-xl font-bold text-white flex items-center gap-2"><History size={20}/> Forecast History</h2>
          <button onClick={() => setIsSidebarOpen(false)} className="text-gray-400 hover:text-white"><X size={24} /></button>
        </div>
        
        <div className="p-6 border-b border-[#30363d]">
          <button 
            onClick={handleGenerateForecast}
            disabled={isGenerating}
            className={`w-full py-3 px-4 rounded-lg font-bold flex items-center justify-center gap-2 transition ${isGenerating ? 'bg-[#30363d] text-gray-400 cursor-not-allowed' : 'bg-[#238636] hover:bg-[#2ea043] text-white'}`}
          >
            {isGenerating ? 'Generating Pipeline...' : <><Play size={18} /> Generate New Forecast</>}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {forecasts.map(f => {
            const isSelected = currentForecastId === f._id || (!currentForecastId && f._id === forecasts[0]?._id);
            return (
              <div key={f._id} className={`p-4 rounded-xl border ${isSelected ? 'bg-[#58a6ff]/10 border-[#58a6ff]/50' : 'bg-[#0d1117] border-[#30363d] hover:border-gray-500'} flex flex-col gap-2`}>
                <div className="flex justify-between items-start">
                  <div>
                    <div className="text-xs text-gray-400 font-mono mb-1">{f.generated_at_week}</div>
                    <div className="text-sm font-bold text-gray-200">{new Date(f.createdAt).toLocaleString()}</div>
                  </div>
                  {isSelected && <span className="bg-[#58a6ff] text-[#0d1117] text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider">Viewing</span>}
                </div>
                
                <div className="flex gap-2 mt-2 pt-3 border-t border-[#30363d]">
                  <button 
                    onClick={() => setSearchParams({ forecast_id: f._id })}
                    className="flex-1 bg-[#30363d] hover:bg-gray-600 text-white text-xs py-1.5 rounded font-medium transition"
                  >
                    View
                  </button>
                  <button 
                    onClick={() => handleDeleteForecast(f._id)}
                    className="px-3 bg-red-900/20 hover:bg-red-900/50 text-red-400 border border-red-900/50 rounded flex items-center justify-center transition"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            )
          })}
          {forecasts.length === 0 && (
            <div className="text-center text-gray-500 py-10">No forecasts found.</div>
          )}
        </div>
      </div>

      <div className="flex justify-between items-center mb-8">
        <Link to="/" className="inline-flex items-center gap-2 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] text-sm transition-colors font-medium tracking-wide uppercase">
          <ArrowLeft size={16} /> Back
        </Link>
        <button 
          onClick={() => setIsSidebarOpen(true)}
          className="inline-flex items-center gap-2 bg-[#30363d] hover:bg-gray-600 text-white px-4 py-2 rounded-lg text-sm transition font-bold"
        >
          <History size={16} /> History & Alerts
        </button>
      </div>
      
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
        <div>
          <div className="text-xs font-bold tracking-widest text-[var(--color-text-secondary)] uppercase mb-2">
            Medicine Detail / {series.current_week}
          </div>
          <h1 className="text-5xl font-extrabold tracking-tight text-[var(--color-text-primary)] mb-3">
            {series.product_name}
          </h1>
          <div className="text-[var(--color-text-secondary)] text-base">
            {series.brand} &middot; {series.mrp_method} &middot; safety stock {series.safety_stock_days} days
          </div>
        </div>
        <div className="flex items-center gap-3">
          {alert && (
            <div className={`px-4 py-1.5 rounded-full text-sm font-bold flex items-center gap-2 ${
              alert.severity === 'critical' || alert.band === 'stockout_risk' ? 'bg-[var(--color-status-risk-bg)] text-[var(--color-status-risk)]' : 
              alert.band === 'overstock' ? 'bg-[var(--color-status-overstock-bg)] text-[var(--color-status-overstock)]' : 'bg-[var(--color-status-understock-bg)] text-[var(--color-status-understock)]'
            }`}>
              <div className="w-2 h-2 rounded-full bg-current"></div>
              {alert.band.replace('_', ' ')}
            </div>
          )}
          <div className="px-4 py-1.5 rounded-full bg-[var(--color-card-flightops)] border border-[var(--color-border-flightops)] text-[var(--color-text-secondary)] font-mono text-sm font-bold">
            {series._id.substring(0,8).toUpperCase()}
          </div>
        </div>
      </div>

      {/* Corridor Chart */}
      <div className="bg-[var(--color-card-flightops)] border border-[var(--color-border-flightops)] rounded-2xl p-8 shadow-sm mb-8">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-end mb-6 gap-4">
          <div>
            <div className="text-xs font-bold tracking-widest text-[var(--color-text-secondary)] uppercase mb-2">
              Reference Corridor
            </div>
            <h2 className="text-2xl font-bold text-[var(--color-text-primary)] mb-1">
              {activeGraph === 'doh' ? 'Days on hand vs corridor bands' : activeGraph === 'demand' ? 'Demand Forecast' : 'Supply Forecast'}
            </h2>
            <p className="text-[var(--color-text-secondary)] text-sm">Solid line is the point forecast; shaded area is the confidence range.</p>
          </div>
          
          <div className="flex bg-[#0d1117] border border-[#30363d] rounded-lg p-1">
            <button 
              onClick={() => setActiveGraph('doh')}
              className={`px-4 py-1.5 rounded-md text-sm font-bold transition-colors ${activeGraph === 'doh' ? 'bg-[#30363d] text-white' : 'text-gray-400 hover:text-gray-200'}`}
            >
              Days on Hand
            </button>
            <button 
              onClick={() => setActiveGraph('demand')}
              className={`px-4 py-1.5 rounded-md text-sm font-bold transition-colors ${activeGraph === 'demand' ? 'bg-[#30363d] text-white' : 'text-gray-400 hover:text-gray-200'}`}
            >
              Demand
            </button>
            <button 
              onClick={() => setActiveGraph('supply')}
              className={`px-4 py-1.5 rounded-md text-sm font-bold transition-colors ${activeGraph === 'supply' ? 'bg-[#30363d] text-white' : 'text-gray-400 hover:text-gray-200'}`}
            >
              Supply
            </button>
          </div>
        </div>

        {/* Chart Legend Custom */}
        <div className="flex items-center gap-6 mb-6 text-sm text-[var(--color-text-primary)]">
          <div className="flex items-center gap-2"><div className="w-6 h-0.5 bg-[var(--color-text-primary)]"></div> {activeGraph.toUpperCase()} point forecast</div>
          <div className="flex items-center gap-2"><div className="w-6 h-3 bg-[var(--color-text-secondary)] opacity-30 rounded-sm"></div> confidence range</div>
          <div className="flex items-center gap-2"><div className="w-0.5 h-4 bg-[var(--color-status-risk)] border-l border-dashed border-[var(--color-status-risk)]"></div> breach point</div>
        </div>

        <div className="h-[400px] w-full relative">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border-flightops)" />
              <XAxis dataKey="week" axisLine={false} tickLine={false} tick={{fill: 'var(--color-text-secondary)', fontSize: 12}} dy={10} />
              <YAxis axisLine={false} tickLine={false} tick={{fill: 'var(--color-text-secondary)', fontSize: 12}} dx={-10} domain={activeGraph === 'doh' ? [0, Math.max(60, Math.round(3.5 * series.safety_stock_days))] : ['auto', 'auto']} />
              <Tooltip 
                contentStyle={{ borderRadius: '8px', border: '1px solid var(--color-border-flightops)', backgroundColor: 'var(--color-card-flightops)', color: 'var(--color-text-primary)', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.5)' }}
                formatter={(value, name) => {
                  if (name === "range" || name === "demand_range" || name === "supply_range") {
                    return [`${Math.round(value[0])} - ${Math.round(value[1])}`, 'Confidence Range'];
                  }
                  return [Math.round(value), activeGraph === 'doh' ? 'Days on Hand' : activeGraph === 'demand' ? 'Demand' : 'Supply'];
                }}
              />

              {activeGraph === 'doh' && (
                <>
                  {/* Background Bands */}
                  <ReferenceArea y1={Math.round(3.0 * series.safety_stock_days)} y2={Math.round(3.5 * series.safety_stock_days) + 20} fill="var(--color-status-overstock)" fillOpacity={0.1} />
                  <ReferenceArea y1={Math.round(1.0 * series.safety_stock_days)} y2={Math.round(3.0 * series.safety_stock_days)} fill="var(--color-status-healthy)" fillOpacity={0.1} />
                  <ReferenceArea y1={Math.round(0.8 * series.safety_stock_days)} y2={Math.round(1.0 * series.safety_stock_days)} fill="var(--color-status-understock)" fillOpacity={0.1} />
                  <ReferenceArea y1={0} y2={Math.round(0.8 * series.safety_stock_days)} fill="var(--color-status-risk)" fillOpacity={0.1} />

                  {/* Band Labels */}
                  <ReferenceLine y={Math.round(3.2 * series.safety_stock_days)} stroke="none" label={{ position: 'insideTopLeft', value: 'Overstock', fill: 'var(--color-status-overstock)', fontSize: 14, fontWeight: 'bold' }} />
                  <ReferenceLine y={Math.round(2.0 * series.safety_stock_days)} stroke="none" label={{ position: 'insideTopLeft', value: 'Healthy', fill: 'var(--color-status-healthy)', fontSize: 14, fontWeight: 'bold' }} />
                  <ReferenceLine y={Math.round(0.9 * series.safety_stock_days)} stroke="none" label={{ position: 'insideTopLeft', value: 'Understock', fill: 'var(--color-status-understock)', fontSize: 14, fontWeight: 'bold' }} />
                  <ReferenceLine y={Math.round(0.4 * series.safety_stock_days)} stroke="none" label={{ position: 'insideTopLeft', value: 'Stockout risk', fill: 'var(--color-status-risk)', fontSize: 14, fontWeight: 'bold' }} />
                </>
              )}

              {/* Today and Forecast lines */}
              <ReferenceLine x={series.current_week.substring(5, 10)} stroke="#10b981" strokeDasharray="5 5" label={{ position: 'top', value: 'TODAY', fill: '#10b981', fontSize: 12, fontWeight: 'bold' }} />
              <ReferenceLine x={chartData[0]?.week} stroke="#3b82f6" strokeDasharray="5 5" label={{ position: 'top', value: 'FORECAST START', fill: '#3b82f6', fontSize: 12, fontWeight: 'bold' }} />
              
              {/* Breach line */}
              {breachIndex >= 0 && chartData[breachIndex] && (
                <ReferenceLine x={chartData[breachIndex].week} stroke="var(--color-status-risk)" strokeDasharray="5 5" label={{ position: 'top', value: 'BREACH', fill: 'var(--color-status-risk)', fontSize: 12, fontWeight: 'bold' }} />
              )}

              {/* Confidence Area & Point Forecast */}
              <Area type="monotone" dataKey={activeGraph === 'doh' ? 'range' : activeGraph === 'demand' ? 'demand_range' : 'supply_range'} stroke="none" fill="var(--color-text-secondary)" fillOpacity={0.2} />
              <Line type="monotone" dataKey={activeGraph === 'doh' ? 'doh_point' : activeGraph === 'demand' ? 'demand_point' : 'supply_point'} stroke="var(--color-text-primary)" strokeWidth={3} dot={{ r: 4, fill: 'var(--color-text-primary)', strokeWidth: 2, stroke: 'var(--color-bg-flightops)' }} activeDot={{ r: 6 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        
        {/* Bottom Legends */}
        {activeGraph === 'doh' && (
          <div className="flex justify-between mt-6 pt-4 border-t border-[var(--color-border-flightops)] text-xs font-mono text-[var(--color-text-secondary)]">
            <div>overstock &ge;{Math.round(3.0 * series.safety_stock_days)}d</div>
            <div>healthy {Math.round(1.0 * series.safety_stock_days)}-{Math.round(3.0 * series.safety_stock_days) - 1}d</div>
            <div>understock {Math.round(0.8 * series.safety_stock_days)}-{Math.round(1.0 * series.safety_stock_days) - 1}d</div>
            <div>risk &lt;{Math.round(0.8 * series.safety_stock_days)}d</div>
          </div>
        )}
      </div>

      {/* Active Decision Signal */}
      {alert && (
        <div className="bg-[var(--color-card-flightops)] rounded-2xl p-8 shadow-sm border border-[var(--color-border-flightops)] mb-8">
          <div className="flex justify-between items-start mb-6">
            <div>
              <div className="text-xs font-bold tracking-widest text-[var(--color-text-secondary)] uppercase mb-4">
                Active Decision Signal
              </div>
              <div className="flex flex-wrap gap-2 mb-4">
                <span className={`px-3 py-1 border rounded-full text-xs font-bold capitalize ${getBandStyles(alert.band)}`}>
                  {alert.weeks_until_breach} weeks to breach
                </span>
                <span className="px-3 py-1 bg-[var(--color-bg-flightops)] text-[var(--color-text-secondary)] border border-[var(--color-border-flightops)] rounded-full text-xs font-bold capitalize">
                  {alert.direction === 'understocking' ? 'Inventory Trending Down 📉' : 'Inventory Trending Up 📈'}
                </span>
                <span className={`px-3 py-1 border rounded-full text-xs font-bold capitalize ${getBandStyles(alert.band)}`}>
                  Target: {alert.band.replace('_', ' ')}
                </span>
                <span className={`px-3 py-1 border rounded-full text-xs font-bold capitalize ${alert.severity === 'critical' ? 'bg-[var(--color-status-risk-bg)] text-[var(--color-status-risk)] border-[var(--color-status-risk)]' : 'bg-[var(--color-bg-flightops)] text-[var(--color-text-secondary)] border-[var(--color-border-flightops)]'}`}>
                  Severity: {alert.severity}
                </span>
              </div>
              <h2 className="text-xl text-[var(--color-text-primary)] max-w-3xl leading-relaxed">
                <span className="font-bold">{alert.root_cause.label.replace(/_/g, ' ')}. </span>
                {alert.root_cause.explanation}
              </h2>
            </div>
            <button className="flex items-center gap-2 px-4 py-2 bg-[var(--color-bg-flightops)] border border-[var(--color-border-flightops)] rounded-lg text-[var(--color-text-primary)] text-sm font-bold hover:bg-[#1a212c] transition-colors">
              <Flag size={16} /> Unflag alert
            </button>
          </div>


        </div>
      )}

      {/* Decision Chain */}
      {alert && (
        <div className="mb-10">
          <div className="text-xs font-bold tracking-widest text-[var(--color-text-secondary)] uppercase mb-4 pl-2">
            Decision Chain
          </div>
          <div className="flex flex-col md:flex-row gap-4 items-stretch overflow-x-auto pb-4">
            {/* Step 1 */}
            <div className="flex-1 min-w-[250px] bg-[var(--color-status-understock-bg)] border border-[#5c420d] rounded-xl p-5 relative flex flex-col">
              <div className="text-[var(--color-status-understock)] text-xs font-bold tracking-widest uppercase mb-2">01 &middot; Alert</div>
              <div className="text-lg font-bold text-[#fcd34d] mb-1 capitalize">{alert.band.replace('_', ' ')}</div>
              <div className="text-[#fbbf24] text-sm mb-4">{alert.direction === 'understocking' ? 'Inventory Trending Down 📉' : 'Inventory Trending Up 📈'} &middot; {alert.weeks_until_breach} weeks</div>
              
              <div className="text-[#fbbf24] text-xs opacity-80 mt-auto pt-3 border-t border-[#5c420d]/50">
                <span className="block font-bold mb-1">Target Definition:</span>
                {getBandDefinition(alert.band, data?.series?.safety_stock_days)}
                <span className="block font-bold mt-2 mb-1">Severity Definition ({alert.severity}):</span>
                {getSeverityDefinition(alert.severity)}
              </div>

              <div className="hidden md:block absolute top-1/2 -right-3 transform -translate-y-1/2 text-[var(--color-status-understock)] z-10 text-2xl bg-[var(--color-bg-flightops)] w-6 h-6 flex items-center justify-center rounded-full">
                &rsaquo;
              </div>
            </div>
            
            {/* Step 2 */}
            <div className="flex-1 min-w-[250px] bg-[var(--color-status-healthy-bg)] border border-[#103b1a] rounded-xl p-5 relative flex flex-col">
              <div className="text-[var(--color-status-healthy)] text-xs font-bold tracking-widest uppercase mb-2">02 &middot; Root Cause</div>
              <div className="text-lg font-bold text-[#4ade80] mb-1 capitalize">{alert.root_cause.label.replace(/_/g, ' ')}</div>
              <div className="text-[#86efac] text-sm mb-4">{alert.root_cause.confidence} confidence</div>
              
              <div className="text-[#86efac] text-xs opacity-80 mt-auto pt-3 border-t border-[#103b1a]/50 leading-relaxed">
                <span className="block font-bold mb-1">Trigger Condition:</span>
                {alert.root_cause.explanation}
                
                {alert.root_cause.evidence && alert.root_cause.evidence.mean !== undefined && (
                  <div className="mt-3 pt-2 border-t border-[#103b1a]/50 font-mono text-[10px] space-y-1">
                    <div className="flex justify-between">
                      <span>Rolling Mean (11w):</span>
                      <span>{alert.root_cause.evidence.mean.toFixed(1)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Standard Dev (σ):</span>
                      <span>{alert.root_cause.evidence.std.toFixed(1)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Z-Score Multiplier:</span>
                      <span>2.0</span>
                    </div>
                    <div className="flex justify-between border-t border-[#103b1a] pt-1">
                      <span>= Threshold:</span>
                      <span>{alert.root_cause.evidence.threshold.toFixed(1)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-[#4ade80] mt-1 pt-1 border-t border-[#103b1a] border-dashed">
                      <span>Actual Value:</span>
                      <span>{alert.root_cause.evidence.value.toFixed(1)}</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="hidden md:block absolute top-1/2 -right-3 transform -translate-y-1/2 text-[var(--color-status-healthy)] z-10 text-2xl bg-[var(--color-bg-flightops)] w-6 h-6 flex items-center justify-center rounded-full">
                &rsaquo;
              </div>
            </div>
            
            {/* Step 3 */}
            <div className="flex-1 min-w-[250px] bg-[var(--color-status-overstock-bg)] border border-[#1b3459] rounded-xl p-5 flex flex-col">
              <div className="text-[var(--color-status-overstock)] text-xs font-bold tracking-widest uppercase mb-2">03 &middot; Recommended</div>
              <div className="text-lg font-bold text-[#93c5fd] mb-1 capitalize">{alert.recommendation.action_type.replace('_', ' ')}</div>
              <div className="text-[#bfdbfe] text-sm mb-4">{alert.recommendation.quantity !== null ? `${alert.recommendation.quantity} units` : "Review required"}</div>
              
              <div className="text-[#bfdbfe] text-xs opacity-80 mt-auto pt-3 border-t border-[#1b3459]/50">
                <span className="block font-bold mb-2">Mathematical Breakdown:</span>
                {alert.recommendation.math_breakdown ? (
                  <div className="space-y-1 font-mono text-[10px]">
                    <div className="flex justify-between text-[#93c5fd]">
                      <span>Projected Inventory:</span>
                      <span>{Math.round(alert.recommendation.math_breakdown.projected_inventory)} units</span>
                    </div>
                    <div className="flex justify-between text-[#93c5fd]">
                      <span>&divide; Daily Demand:</span>
                      <span>{alert.recommendation.math_breakdown.daily_demand.toFixed(1)} units/day</span>
                    </div>
                    <div className="flex justify-between border-t border-[#1b3459] pt-1">
                      <span>= Projected DOH:</span>
                      <span>{alert.recommendation.math_breakdown.projected_doh.toFixed(1)} days</span>
                    </div>
                    <div className="flex justify-between mt-2 pt-2 border-t border-[#1b3459] border-dashed">
                      <span>Target Safety Stock:</span>
                      <span>{alert.recommendation.math_breakdown.safety_stock} days</span>
                    </div>
                    <div className="flex justify-between">
                      <span>- Projected DOH:</span>
                      <span>{alert.recommendation.math_breakdown.projected_doh.toFixed(1)} days</span>
                    </div>
                    <div className="flex justify-between border-t border-[#1b3459] pt-1">
                      <span>= DOH Gap:</span>
                      <span>{alert.recommendation.math_breakdown.gap_days.toFixed(1)} days</span>
                    </div>
                    <div className="flex justify-between">
                      <span>&times; Daily Demand:</span>
                      <span>{alert.recommendation.math_breakdown.daily_demand.toFixed(1)} units/day</span>
                    </div>
                    <div className="flex justify-between border-t border-[#1b3459] pt-1 font-bold text-[#60a5fa] text-xs">
                      <span>= Recommend:</span>
                      <span>{alert.recommendation.quantity} units</span>
                    </div>
                  </div>
                ) : (
                  <div>(Safety Stock - DOH) * Daily Demand</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
