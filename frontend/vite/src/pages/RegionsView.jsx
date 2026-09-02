import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Map, ChevronRight } from 'lucide-react';
import axiosClient from '../utils/axiosclient';

export default function RegionsView() {
  const [regions, setRegions] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    axiosClient.get('/series/hierarchy/regions')
      .then(res => {
        if (res.data.success) {
          setRegions(res.data.data);
        }
        setLoading(false);
      })
      .catch(err => {
        console.error("Failed to fetch regions", err);
        setLoading(false);
      });
  }, []);

  if (loading) return <div className="p-10 text-[#848d97]">Loading regions...</div>;

  return (
    <div className="p-10 max-w-5xl mx-auto">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Global Regions</h1>
        <p className="text-[#848d97]">Select a region to view its countries and monitor supply chain health.</p>
      </div>
      
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {regions.map(region => (
          <Link 
            key={region} 
            to={`/region/${region}`}
            className="bg-[#161b22] border border-[#30363d] rounded-xl p-6 shadow-xl hover:border-[#848d97] transition flex items-center justify-between group"
          >
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-lg bg-[#30363d]/50 flex items-center justify-center text-[#58a6ff]">
                <Map size={24} />
              </div>
              <div>
                <h2 className="text-lg font-bold text-white group-hover:text-[#58a6ff] transition">{region}</h2>
                <p className="text-xs text-[#848d97]">View Countries</p>
              </div>
            </div>
            <ChevronRight className="text-[#30363d] group-hover:text-[#848d97] transition" />
          </Link>
        ))}
        {regions.length === 0 && <div className="col-span-3 text-[#848d97]">No regions found in database.</div>}
      </div>
    </div>
  );
}
