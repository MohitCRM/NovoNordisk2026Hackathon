import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, Box, Search } from 'lucide-react';
import axiosClient from '../utils/axiosclient';

export default function SeriesListView() {
  const { country } = useParams();
  const [seriesList, setSeriesList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => {
    axiosClient.get(`/series/hierarchy/countries/${country}/series`)
      .then(res => {
        if (res.data.success) {
          setSeriesList(res.data.data);
        }
        setLoading(false);
      })
      .catch(err => {
        console.error("Failed to fetch series", err);
        setLoading(false);
      });
  }, [country]);

  if (loading) return <div className="p-10 text-[#848d97]">Loading series...</div>;

  const filtered = seriesList.filter(s => 
    (s.product_name || '').toLowerCase().includes(search.toLowerCase()) || 
    (s.series_id || '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="p-10 max-w-5xl mx-auto">
      <Link to={-1} className="text-[#848d97] hover:text-white flex items-center gap-2 mb-8 text-sm transition">
        <ArrowLeft size={16} /> Back
      </Link>
      
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end mb-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-white mb-2">{country} Series</h1>
          <p className="text-[#848d97]">Select a series to view its dashboard.</p>
        </div>
        <div className="mt-4 md:mt-0 relative w-full md:w-64">
          <Search size={16} className="absolute left-3 top-1/2 transform -translate-y-1/2 text-[#848d97]" />
          <input 
            type="text" 
            placeholder="Search series" 
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-[#161b22] border border-[#30363d] rounded-lg pl-10 pr-4 py-2 text-sm text-white focus:outline-none focus:border-[#58a6ff] transition"
          />
        </div>
      </div>
      
      <div className="bg-[#161b22] border border-[#30363d] rounded-xl overflow-hidden shadow-xl">
        <div className="grid grid-cols-12 gap-4 px-6 py-4 border-b border-[#30363d] text-xs font-bold text-[#848d97] tracking-wider bg-[#0d1117]/50">
          <div className="col-span-5">SERIES / PRODUCT</div>
          <div className="col-span-3">BRAND</div>
          <div className="col-span-3">MRP METHOD</div>
          <div className="col-span-1 text-right">ACTION</div>
        </div>

        <div className="divide-y divide-[#30363d]">
          {filtered.map(s => (
            <div key={s.series_id} className="grid grid-cols-12 gap-4 px-6 py-4 items-center hover:bg-[#30363d]/20 transition group">
              <div className="col-span-5">
                <div className="font-bold text-white mb-1">{s.product_name}</div>
                <div className="text-xs text-[#848d97] font-mono">{s.series_id}</div>
              </div>
              <div className="col-span-3 text-sm text-[#c9d1d9]">{s.brand}</div>
              <div className="col-span-3 text-sm text-[#c9d1d9]">{s.mrp_method}</div>
              <div className="col-span-1 text-right flex gap-2 justify-end">
                <Link 
                  to={`/series/${s.series_id}/data`}
                  className="inline-block px-3 py-1.5 border border-[#30363d] rounded text-xs font-medium text-white hover:bg-[#58a6ff]/20 hover:text-[#58a6ff] hover:border-[#58a6ff]/50 transition"
                >
                  Data
                </Link>
                <Link 
                  to={`/series/${s.series_id}`}
                  className="inline-block px-3 py-1.5 border border-[#30363d] rounded text-xs font-medium text-white hover:bg-[#30363d] transition"
                >
                  View
                </Link>
              </div>
            </div>
          ))}
          {filtered.length === 0 && <div className="p-8 text-center text-[#848d97]">No series found.</div>}
        </div>
      </div>
    </div>
  );
}
