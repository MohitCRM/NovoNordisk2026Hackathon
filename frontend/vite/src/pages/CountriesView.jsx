import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, MapPin, ChevronRight } from 'lucide-react';
import axiosClient from '../utils/axiosclient';

export default function CountriesView() {
  const { region } = useParams();
  const [countries, setCountries] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    axiosClient.get(`/series/hierarchy/regions/${region}/countries`)
      .then(res => {
        if (res.data.success) {
          setCountries(res.data.data);
        }
        setLoading(false);
      })
      .catch(err => {
        console.error("Failed to fetch countries", err);
        setLoading(false);
      });
  }, [region]);

  if (loading) return <div className="p-10 text-[#848d97]">Loading countries...</div>;

  return (
    <div className="p-10 max-w-5xl mx-auto">
      <Link to="/" className="text-[#848d97] hover:text-white flex items-center gap-2 mb-8 text-sm transition">
        <ArrowLeft size={16} /> Back to Regions
      </Link>
      
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-white mb-2">{region}</h1>
        <p className="text-[#848d97]">Select a country to view available series.</p>
      </div>
      
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {countries.map(country => (
          <Link 
            key={country} 
            to={`/country/${country}`}
            className="bg-[#161b22] border border-[#30363d] rounded-lg p-5 hover:border-[#848d97] transition flex items-center justify-between group"
          >
            <div className="flex items-center gap-4">
              <MapPin className="text-[#d29922]" size={20} />
              <span className="text-md font-bold text-white">{country}</span>
            </div>
            <ChevronRight className="text-[#30363d] group-hover:text-[#848d97] transition" />
          </Link>
        ))}
        {countries.length === 0 && <div className="text-[#848d97]">No countries found.</div>}
      </div>
    </div>
  );
}
