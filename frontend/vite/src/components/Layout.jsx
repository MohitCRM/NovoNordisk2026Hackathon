import React from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { LayoutDashboard, Database, Activity, BookOpen } from 'lucide-react';

export default function Layout() {
  return (
    <div className="flex h-screen bg-[#0d1117] text-[#c9d1d9] font-sans overflow-hidden">
      
      {/* Sidebar */}
      <div className="w-64 bg-[#161b22] border-r border-[#30363d] flex flex-col">
        <div className="p-6 flex items-center gap-3 border-b border-[#30363d]">
          <Activity className="text-[#58a6ff]" size={24} />
          <span className="font-bold text-lg tracking-tight text-white">Flight Ops</span>
        </div>
        
        <nav className="flex-1 p-4 flex flex-col gap-2">
          <NavLink 
            to="/"
            className={({ isActive }) => 
              `flex items-center gap-3 px-4 py-3 rounded-lg text-sm font-medium transition ${
                isActive ? 'bg-[#58a6ff]/10 text-[#58a6ff] border border-[#58a6ff]/20' : 'text-[#848d97] hover:bg-[#30363d]/50 hover:text-white'
              }`
            }
          >
            <LayoutDashboard size={18} />
            Dashboard
          </NavLink>
          
          <NavLink 
            to="/system-logic"
            className={({ isActive }) => 
              `flex items-center gap-3 px-4 py-3 rounded-lg text-sm font-medium transition ${
                isActive ? 'bg-[#58a6ff]/10 text-[#58a6ff] border border-[#58a6ff]/20' : 'text-[#848d97] hover:bg-[#30363d]/50 hover:text-white'
              }`
            }
          >
            <BookOpen size={18} />
            Engine Logic & Math
          </NavLink>
        </nav>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto bg-[var(--color-bg-flightops)]">
        <Outlet />
      </div>
      
    </div>
  );
}
