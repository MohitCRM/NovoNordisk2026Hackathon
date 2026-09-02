import React, { useState, useEffect } from 'react';
import { Save, Plus, Loader2, Trash2, Edit2, X } from 'lucide-react';
import axiosClient from '../utils/axiosclient';

export default function WeeklyActualsSheet({ seriesIdProp }) {
  const [actuals, setActuals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [addingNew, setAddingNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editRow, setEditRow] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // New row state
  const [newRow, setNewRow] = useState({
    week_start: '',
    demand_for_week: 0,
    total_supply: 0,
    inventory: 0,
    inventory_movement: 0,
    confirmed_orders: 0,
    packed_orders: 0,
    ready_for_ship_orders: 0,
    in_transit_orders: 0,
    unconfirmed_orders: 0
  });

  useEffect(() => {
    if (seriesIdProp) {
      setLoading(true);
      fetchActuals();
    }
  }, [seriesIdProp]);

  const fetchActuals = async () => {
    try {
      const res = await axiosClient.get(`/series/${seriesIdProp}/actuals`);
      if (res.data.success) {
        setActuals(res.data.data);
      }
    } catch (error) {
      console.error("Failed to fetch actuals", error);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteActual = async (actualId) => {
    if (!window.confirm("Are you sure you want to delete this data point?")) return;
    try {
      const res = await axiosClient.delete(`/series/${seriesIdProp}/actuals/${actualId}`);
      if (res.data.success) {
        setActuals(prev => prev.filter(a => a._id !== actualId));
      }
    } catch (error) {
      console.error("Failed to delete actual", error);
      alert("Failed to delete data. Check console.");
    }
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setNewRow(prev => ({
      ...prev,
      [name]: name === 'week_start' ? value : Number(value)
    }));
  };

  const handleSave = async () => {
    if (!newRow.week_start) {
      alert("Please enter a week start date.");
      return;
    }
    setSaving(true);
    try {
      const res = await axiosClient.post(`/series/${seriesIdProp}/actuals`, newRow);
      if (res.data.success) {
        // Prepend new row and reset
        setActuals([res.data.data, ...actuals]);
        setAddingNew(false);
        setNewRow({
          week_start: '',
          demand_for_week: 0,
          total_supply: 0,
          inventory: 0,
          inventory_movement: 0,
          confirmed_orders: 0,
          packed_orders: 0,
          ready_for_ship_orders: 0,
          in_transit_orders: 0,
          unconfirmed_orders: 0
        });
      }
    } catch (error) {
      console.error("Failed to save new actual", error);
      alert("Failed to save data. Check console.");
    } finally {
      setSaving(false);
    }
  };

  const handleEditClick = (row) => {
    setEditingId(row._id);
    setEditRow({ ...row });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditRow(null);
  };

  const handleEditInputChange = (e) => {
    const { name, value } = e.target;
    setEditRow(prev => ({
      ...prev,
      [name]: Number(value)
    }));
  };

  const handleEditSave = async () => {
    setSavingEdit(true);
    try {
      const res = await axiosClient.put(`/series/${seriesIdProp}/actuals/${editingId}`, editRow);
      if (res.data.success) {
        setActuals(prev => prev.map(a => a._id === editingId ? res.data.data : a));
        setEditingId(null);
        setEditRow(null);
      }
    } catch (error) {
      console.error("Failed to save edit", error);
      alert("Failed to update data. Check console.");
    } finally {
      setSavingEdit(false);
    }
  };

  if (loading) return <div className="p-10 text-[var(--color-text-secondary)]">Loading spreadsheet data...</div>;

  return (
    <div className="p-6 md:p-10 max-w-7xl mx-auto">
      
      <div className="flex justify-end mb-6">
        {!addingNew ? (
          <button 
            onClick={() => setAddingNew(true)}
            className="flex items-center gap-2 px-4 py-2 bg-[#238636] hover:bg-[#2ea043] text-white text-sm font-bold rounded-lg transition shadow-lg shadow-[#238636]/20"
          >
            <Plus size={16} /> Add Week Data
          </button>
        ) : (
          <button 
            onClick={() => setAddingNew(false)}
            className="px-4 py-2 bg-transparent border border-[#30363d] text-white hover:bg-[#30363d] text-sm font-bold rounded-lg transition"
          >
            Cancel
          </button>
        )}
      </div>

      <div className="bg-[#161b22] border border-[#30363d] rounded-xl shadow-xl overflow-hidden overflow-x-auto">
        <table className="w-full text-left text-sm whitespace-nowrap">
          <thead className="bg-[#0d1117] text-xs uppercase tracking-wider text-[#848d97]">
            <tr>
              <th className="px-6 py-4 border-b border-[#30363d]">Week Start</th>
              <th className="px-4 py-4 border-b border-[#30363d] text-right">Demand</th>
              <th className="px-4 py-4 border-b border-[#30363d] text-right">Supply</th>
              <th className="px-4 py-4 border-b border-[#30363d] text-right">Inventory</th>
              <th className="px-4 py-4 border-b border-[#30363d] text-right">Confirmed</th>
              <th className="px-4 py-4 border-b border-[#30363d] text-right">Packed</th>
              <th className="px-4 py-4 border-b border-[#30363d] text-right">Ready</th>
              <th className="px-4 py-4 border-b border-[#30363d] text-right">In-Transit</th>
              <th className="px-4 py-4 border-b border-[#30363d] text-right">Unconfirmed</th>
              <th className="px-4 py-4 border-b border-[#30363d] text-center">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#30363d]">
            
            {addingNew && (
              <tr className="bg-[#1f2937]/50">
                <td className="px-6 py-3">
                  <input type="date" name="week_start" value={newRow.week_start} onChange={handleInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-32 focus:border-[#58a6ff] outline-none" />
                </td>
                <td className="px-2 py-3">
                  <input type="number" name="demand_for_week" value={newRow.demand_for_week} onChange={handleInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-full text-right focus:border-[#58a6ff] outline-none" />
                </td>
                <td className="px-2 py-3">
                  <input type="number" name="total_supply" value={newRow.total_supply} onChange={handleInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-full text-right focus:border-[#58a6ff] outline-none" />
                </td>
                <td className="px-2 py-3">
                  <input type="number" name="inventory" value={newRow.inventory} onChange={handleInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-full text-right focus:border-[#58a6ff] outline-none" />
                </td>
                <td className="px-2 py-3">
                  <input type="number" name="confirmed_orders" value={newRow.confirmed_orders} onChange={handleInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-full text-right focus:border-[#58a6ff] outline-none" />
                </td>
                <td className="px-2 py-3">
                  <input type="number" name="packed_orders" value={newRow.packed_orders} onChange={handleInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-full text-right focus:border-[#58a6ff] outline-none" />
                </td>
                <td className="px-2 py-3">
                  <input type="number" name="ready_for_ship_orders" value={newRow.ready_for_ship_orders} onChange={handleInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-full text-right focus:border-[#58a6ff] outline-none" />
                </td>
                <td className="px-2 py-3">
                  <input type="number" name="in_transit_orders" value={newRow.in_transit_orders} onChange={handleInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-full text-right focus:border-[#58a6ff] outline-none" />
                </td>
                <td className="px-2 py-3">
                  <input type="number" name="unconfirmed_orders" value={newRow.unconfirmed_orders} onChange={handleInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-full text-right focus:border-[#58a6ff] outline-none" />
                </td>
                <td className="px-4 py-3">
                  <button onClick={handleSave} disabled={saving} className="flex items-center gap-1 bg-[#238636] hover:bg-[#2ea043] text-white px-3 py-1 rounded text-xs font-bold transition disabled:opacity-50">
                    {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save
                  </button>
                </td>
              </tr>
            )}

            {actuals.map((row) => {
              if (editingId === row._id) {
                return (
                  <tr key={row._id} className="bg-[#1f2937]/50">
                    <td className="px-6 py-3 font-mono text-xs">{new Date(row.week_start).toLocaleDateString()}</td>
                    <td className="px-2 py-3"><input type="number" name="demand_for_week" value={editRow.demand_for_week} onChange={handleEditInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-full text-right focus:border-[#58a6ff] outline-none" /></td>
                    <td className="px-2 py-3"><input type="number" name="total_supply" value={editRow.total_supply} onChange={handleEditInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-full text-right focus:border-[#58a6ff] outline-none" /></td>
                    <td className="px-2 py-3"><input type="number" name="inventory" value={editRow.inventory} onChange={handleEditInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-full text-right focus:border-[#58a6ff] outline-none" /></td>
                    <td className="px-2 py-3"><input type="number" name="confirmed_orders" value={editRow.confirmed_orders} onChange={handleEditInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-full text-right focus:border-[#58a6ff] outline-none" /></td>
                    <td className="px-2 py-3"><input type="number" name="packed_orders" value={editRow.packed_orders} onChange={handleEditInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-full text-right focus:border-[#58a6ff] outline-none" /></td>
                    <td className="px-2 py-3"><input type="number" name="ready_for_ship_orders" value={editRow.ready_for_ship_orders} onChange={handleEditInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-full text-right focus:border-[#58a6ff] outline-none" /></td>
                    <td className="px-2 py-3"><input type="number" name="in_transit_orders" value={editRow.in_transit_orders} onChange={handleEditInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-full text-right focus:border-[#58a6ff] outline-none" /></td>
                    <td className="px-2 py-3"><input type="number" name="unconfirmed_orders" value={editRow.unconfirmed_orders} onChange={handleEditInputChange} className="bg-[#0d1117] border border-[#30363d] rounded px-2 py-1 text-white text-xs w-full text-right focus:border-[#58a6ff] outline-none" /></td>
                    <td className="px-4 py-3 text-center flex items-center justify-center gap-2">
                      <button onClick={handleEditSave} disabled={savingEdit} className="text-[#2ea043] hover:text-[#3fb950] transition disabled:opacity-50" title="Save changes">
                        {savingEdit ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                      </button>
                      <button onClick={cancelEdit} className="text-[#848d97] hover:text-white transition" title="Cancel">
                        <X size={16} />
                      </button>
                    </td>
                  </tr>
                );
              }
              return (
                <tr key={row._id} className="hover:bg-[#30363d]/20 transition text-[#c9d1d9] group">
                  <td className="px-6 py-4 font-mono text-xs">{new Date(row.week_start).toLocaleDateString()}</td>
                  <td className="px-4 py-4 text-right font-mono text-xs">{row.demand_for_week}</td>
                  <td className="px-4 py-4 text-right font-mono text-xs">{row.total_supply}</td>
                  <td className="px-4 py-4 text-right font-mono text-xs">{row.inventory}</td>
                  <td className="px-4 py-4 text-right font-mono text-xs">{row.confirmed_orders}</td>
                  <td className="px-4 py-4 text-right font-mono text-xs">{row.packed_orders}</td>
                  <td className="px-4 py-4 text-right font-mono text-xs">{row.ready_for_ship_orders}</td>
                  <td className="px-4 py-4 text-right font-mono text-xs">{row.in_transit_orders}</td>
                  <td className="px-4 py-4 text-right font-mono text-xs">{row.unconfirmed_orders}</td>
                  <td className="px-4 py-4 text-center">
                    <div className="flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100 transition">
                      <button 
                        onClick={() => handleEditClick(row)}
                        className="text-[#848d97] hover:text-white transition"
                        title="Edit row"
                      >
                        <Edit2 size={16} />
                      </button>
                      <button 
                        onClick={() => handleDeleteActual(row._id)}
                        className="text-[#848d97] hover:text-[#f85149] transition"
                        title="Delete row"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            
            {actuals.length === 0 && !addingNew && (
              <tr>
                <td colSpan="10" className="px-6 py-8 text-center text-[#848d97] italic">No historical data found.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
