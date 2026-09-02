import React from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export default function MedicineDetail() {
  const { series_id } = useParams();

  return (
    <div className="p-10 text-[var(--color-text-primary)]">
      <Link to="/" className="text-[#848d97] hover:text-white flex items-center gap-2 mb-8 text-sm transition">
        <ArrowLeft size={16} /> Back to Dashboard
      </Link>
      
      <h1 className="text-3xl font-bold tracking-tight mb-2">Series Details: {series_id}</h1>
      <p className="text-[#848d97]">Select an action or view data here (Placeholder for future development).</p>
    </div>
  );
}
