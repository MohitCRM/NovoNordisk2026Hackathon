import React from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, Database } from 'lucide-react';
import WeeklyActualsSheet from './WeeklyActualsSheet';

export default function SeriesDataView() {
  const { series_id } = useParams();

  return (
    <div className="flex flex-col h-full bg-[var(--color-bg-flightops)] text-[var(--color-text-primary)]">
      {/* Header */}
      <div className="p-6 md:p-10 border-b border-[#30363d] bg-[#161b22] sticky top-0 z-10 flex flex-col gap-4">
        <Link to={-1} className="text-[#848d97] hover:text-white flex items-center gap-2 text-sm transition self-start">
          <ArrowLeft size={16} /> Back
        </Link>
        
        <div>
          <div className="text-[var(--color-text-secondary)] text-xs font-mono uppercase tracking-widest mb-2 flex items-center gap-2">
            <Database size={14} /> Data Manager
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Weekly Actuals</h1>
          <p className="text-[#848d97] text-sm">View and append historical telemetry data for series: <span className="text-white font-mono">{series_id}</span></p>
        </div>
      </div>

      {/* Embedded Spreadsheet */}
      <div className="flex-1 overflow-auto">
        <WeeklyActualsSheet seriesIdProp={series_id} />
      </div>
    </div>
  );
}
