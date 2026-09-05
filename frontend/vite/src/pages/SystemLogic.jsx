import React from 'react';
import { ArrowRight, Box, Cpu, Database, Server, Settings, Zap, AlertCircle } from 'lucide-react';

export default function SystemLogic() {
  return (
    <div className="p-8 max-w-7xl mx-auto pb-20">
      <div className="mb-10">
        <div className="text-xs font-bold tracking-widest text-[var(--color-text-secondary)] uppercase mb-2">
          Documentation
        </div>
        <h1 className="text-5xl font-extrabold tracking-tight text-[var(--color-text-primary)] mb-4">
          Engine Logic & Math
        </h1>
        <p className="text-[var(--color-text-secondary)] text-lg max-w-3xl">
          A complete guide to the internal intelligence powering the FlightOps Supply Chain AI. Understand how forecasts are generated, how alerts are triggered, and how recommendations are mathematically sized.
        </p>
      </div>

      {/* 1. System Architecture */}
      <section className="mb-12">
        <h2 className="text-2xl font-bold text-[var(--color-text-primary)] mb-6 border-b border-[var(--color-border-flightops)] pb-2">
          1. System Architecture
        </h2>
        <div className="flex flex-col md:flex-row gap-4 items-center justify-between bg-[var(--color-card-flightops)] p-8 rounded-2xl border border-[var(--color-border-flightops)] shadow-sm">
          
          <div className="flex-1 flex flex-col items-center text-center">
            <div className="w-16 h-16 rounded-full bg-[#1e3b29] text-[#4ade80] flex items-center justify-center mb-3">
              <Database size={32} />
            </div>
            <h3 className="font-bold text-white mb-1">MongoDB</h3>
            <p className="text-sm text-[var(--color-text-secondary)]">Stores master series, historical actuals, and processed alerts.</p>
          </div>
          
          <ArrowRight className="text-[var(--color-text-secondary)] hidden md:block" size={24} />

          <div className="flex-1 flex flex-col items-center text-center">
            <div className="w-16 h-16 rounded-full bg-[#1b3459] text-[#93c5fd] flex items-center justify-center mb-3">
              <Cpu size={32} />
            </div>
            <h3 className="font-bold text-white mb-1">Python ML Service</h3>
            <p className="text-sm text-[var(--color-text-secondary)]">Runs LightGBM Quantile Regression to generate 12-week Days On Hand (DOH) trajectories.</p>
          </div>

          <ArrowRight className="text-[var(--color-text-secondary)] hidden md:block" size={24} />

          <div className="flex-1 flex flex-col items-center text-center">
            <div className="w-16 h-16 rounded-full bg-[#5c420d] text-[#fcd34d] flex items-center justify-center mb-3">
              <Server size={32} />
            </div>
            <h3 className="font-bold text-white mb-1">Node.js Alert Engine</h3>
            <p className="text-sm text-[var(--color-text-secondary)]">Applies business rules to detect breaches, analyzes root causes, and sizes recommendations.</p>
          </div>

          <ArrowRight className="text-[var(--color-text-secondary)] hidden md:block" size={24} />

          <div className="flex-1 flex flex-col items-center text-center">
            <div className="w-16 h-16 rounded-full bg-[#161b22] border border-[#30363d] text-white flex items-center justify-center mb-3">
              <Zap size={32} />
            </div>
            <h3 className="font-bold text-white mb-1">React UI</h3>
            <p className="text-sm text-[var(--color-text-secondary)]">Visualizes the pipeline and presents actionable Decision Signals to the human operator.</p>
          </div>
        </div>
      </section>

      {/* 2. Recommendation Math Engine */}
      <section className="mb-12">
        <h2 className="text-2xl font-bold text-[var(--color-text-primary)] mb-6 border-b border-[var(--color-border-flightops)] pb-2">
          2. The Math Engine (Reorder Quantity)
        </h2>
        <div className="bg-[var(--color-card-flightops)] rounded-2xl p-8 shadow-sm border border-[var(--color-border-flightops)]">
          <p className="text-[var(--color-text-secondary)] mb-6">
            When a stockout risk or understock alert is triggered, the system calculates the exact volume of units needed to purchase by closing the gap between the projected Days on Hand (DOH) and the target Safety Stock.
          </p>
          
          <div className="mt-8 bg-black/50 border border-[var(--color-border-flightops)] rounded-xl p-6 text-center">
             <h3 className="font-bold text-[#4ade80] mb-3">Final Reorder Quantity</h3>
             <div className="font-mono text-2xl text-white mb-4">
               Quantity = (Safety Stock Days - Projected DOH) * Daily Demand
             </div>
             <ul className="text-sm text-[var(--color-text-secondary)] space-y-2 text-left max-w-2xl mx-auto">
               <li><strong className="text-gray-300">Safety Stock Days:</strong> The baseline inventory target (S) defined for the specific medicine series.</li>
               <li><strong className="text-gray-300">Projected DOH:</strong> The forecasted days of inventory remaining at the breach week.</li>
               <li><strong className="text-gray-300">Daily Demand:</strong> The average expected daily demand (Forecasted Weekly Demand / 7).</li>
             </ul>
             <p className="text-sm text-[var(--color-text-secondary)] mt-6 pt-4 border-t border-[var(--color-border-flightops)]">
               This ensures the reorder perfectly restores the inventory level back to the healthy target band specified by the safety stock policy.
             </p>
          </div>
        </div>
      </section>

      {/* 2. Forecast Confidence Ranges (Quantiles) */}
      <section className="mb-12">
        <h2 className="text-2xl font-bold text-[var(--color-text-primary)] mb-6 border-b border-[var(--color-border-flightops)] pb-2 flex items-center gap-2">
          <Zap className="text-[#93c5fd]" size={24} />
          Forecast Confidence Ranges (Quantiles)
        </h2>
        <div className="bg-[var(--color-card-flightops)] rounded-2xl p-8 shadow-sm border border-[var(--color-border-flightops)]">
          <p className="text-[var(--color-text-secondary)] mb-6">
            Supply chains are chaotic, and point-forecasts are never 100% accurate. To account for uncertainty, our ML engine outputs a statistical range of possibilities using Quantile Regression.
          </p>
          
          <div className="space-y-4">
            <div className="flex items-start gap-4 p-4 bg-[#0d1117] border border-[#30363d] rounded-lg">
              <div className="w-12 h-12 flex-shrink-0 bg-[#1b3459] rounded flex items-center justify-center font-bold text-[#93c5fd]">50th</div>
              <div>
                <h4 className="font-bold text-white text-lg">Point Forecast (Median)</h4>
                <p className="text-sm text-[var(--color-text-secondary)] mt-1">The most likely scenario. It predicts the exact center of probability (half the time reality will be higher, half the time lower).</p>
              </div>
            </div>
            
            <div className="flex flex-col md:flex-row gap-4">
              <div className="flex-1 p-4 bg-[#0d1117] border border-[#30363d] rounded-lg">
                <div className="flex items-center gap-3 mb-2">
                  <span className="px-2 py-1 bg-[#5c420d] text-[#fcd34d] font-bold text-xs rounded">10th Quantile</span>
                  <h4 className="font-bold text-white text-sm">Lower Bound</h4>
                </div>
                <p className="text-xs text-[var(--color-text-secondary)]">The pessimistic extreme. The model asserts that there is a 90% chance the actual value will be <strong>higher</strong> than this number.</p>
              </div>

              <div className="flex-1 p-4 bg-[#0d1117] border border-[#30363d] rounded-lg">
                <div className="flex items-center gap-3 mb-2">
                  <span className="px-2 py-1 bg-[#1e3b29] text-[#4ade80] font-bold text-xs rounded">90th Quantile</span>
                  <h4 className="font-bold text-white text-sm">Upper Bound</h4>
                </div>
                <p className="text-xs text-[var(--color-text-secondary)]">The optimistic extreme. The model asserts that there is a 90% chance the actual value will be <strong>lower</strong> than this number.</p>
              </div>
            </div>
            
            <p className="text-sm text-[var(--color-text-secondary)] mt-4 p-4 border-l-2 border-[#3b82f6] bg-[#3b82f6]/10 rounded-r-lg">
              <strong>The 80% Confidence Interval:</strong> The shaded area on the UI graphs represents the gap between the 10th and 90th quantiles. We are mathematically 80% confident that reality will land somewhere within this shaded band.
            </p>
          </div>
        </div>
      </section>
      {/* 2.5 Anomaly Detection Math */}
      <section className="mb-12">
        <h2 className="text-2xl font-bold text-[var(--color-text-primary)] mb-6 border-b border-[var(--color-border-flightops)] pb-2 flex items-center gap-2">
          <AlertCircle className="text-[#fcd34d]" size={24} />
          Anomaly Detection Math
        </h2>
        <div className="bg-[var(--color-card-flightops)] rounded-2xl p-8 shadow-sm border border-[var(--color-border-flightops)]">
          <p className="text-[var(--color-text-secondary)] mb-6">
            To prevent false positives from normal seasonal variation, the engine employs statistical thresholding rather than flat numbers to identify underlying anomalies (like Demand Spikes or Demand Drops).
          </p>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-[#0d1117] border border-[#30363d] rounded-xl p-5">
              <h4 className="font-bold text-white mb-2 font-mono">1. Rolling Mean (μ)</h4>
              <p className="text-sm text-[var(--color-text-secondary)]">
                The arithmetic average of the <em>actual</em> weekly values across a historical lookback window (typically 11 weeks). This establishes the baseline expectation.
              </p>
            </div>
            
            <div className="bg-[#0d1117] border border-[#30363d] rounded-xl p-5">
              <h4 className="font-bold text-white mb-2 font-mono">2. Standard Deviation (σ)</h4>
              <p className="text-sm text-[var(--color-text-secondary)]">
                Measures the variance or volatility of historical data. Higher volatility means larger standard deviations, giving the baseline "breathing room" for normal fluctuations.
              </p>
            </div>

            <div className="bg-[#0d1117] border border-[#30363d] rounded-xl p-5">
              <h4 className="font-bold text-white mb-2 font-mono">3. Z-Score Multiplier</h4>
              <p className="text-sm text-[var(--color-text-secondary)]">
                A fixed constant (e.g., 2.0). It dictates how many standard deviations away from the mean a value must be to be considered an anomaly. A multiplier of 2.0 roughly encompasses 95% of normal variance.
              </p>
            </div>
            
            <div className="bg-[#0d1117] border border-[#30363d] rounded-xl p-5">
              <h4 className="font-bold text-[#4ade80] mb-2 font-mono">4. Final Threshold</h4>
              <p className="text-sm text-[var(--color-text-secondary)] mb-2">
                <code className="bg-black text-[#4ade80] px-2 py-1 rounded">Threshold = Mean ± (Z_Score * Std_Dev)</code>
              </p>
              <p className="text-xs text-[var(--color-text-secondary)]">
                If the actual incoming value crosses this statistical threshold, it triggers an anomaly label (e.g., <strong>demand_spike</strong>) with mathematically-backed high confidence.
              </p>
            </div>
          </div>
        </div>
      </section>
      {/* 3. Root Cause Matrix */}
      <section className="mb-12">
        <h2 className="text-2xl font-bold text-[var(--color-text-primary)] mb-6 border-b border-[var(--color-border-flightops)] pb-2">
          3. Root Cause Matrix
        </h2>
        <div className="overflow-x-auto bg-[var(--color-card-flightops)] rounded-2xl border border-[var(--color-border-flightops)]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#161b22] border-b border-[var(--color-border-flightops)] text-xs uppercase tracking-widest text-[var(--color-text-secondary)]">
                <th className="p-4 font-bold">Root Cause Label</th>
                <th className="p-4 font-bold">Trigger Condition (Math Rule)</th>
                <th className="p-4 font-bold">Explanation</th>
              </tr>
            </thead>
            <tbody className="text-sm text-[var(--color-text-primary)] divide-y divide-[var(--color-border-flightops)]">
              <tr className="hover:bg-white/5 transition-colors">
                <td className="p-4 font-mono font-bold text-[#93c5fd]">external_demand_shock</td>
                <td className="p-4 text-[var(--color-text-secondary)]">{'Breadth > 25%'} of regional series alerting</td>
                <td className="p-4">A systemic macroeconomic or supply chain shock affecting the whole region.</td>
              </tr>
              <tr className="hover:bg-white/5 transition-colors">
                <td className="p-4 font-mono font-bold text-[#4ade80]">demand_spike</td>
                <td className="p-4 text-[var(--color-text-secondary)]">Demand {'>'} μ + 2σ</td>
                <td className="p-4">A sudden, statistically significant surge in patient demand.</td>
              </tr>
              <tr className="hover:bg-white/5 transition-colors">
                <td className="p-4 font-mono font-bold text-[#4ade80]">demand_drop</td>
                <td className="p-4 text-[var(--color-text-secondary)]">Demand {'<'} μ - 2σ</td>
                <td className="p-4">A sudden, statistically significant drop in patient demand.</td>
              </tr>
              <tr className="hover:bg-white/5 transition-colors">
                <td className="p-4 font-mono font-bold text-[#fcd34d]">supply_shortfall</td>
                <td className="p-4 text-[var(--color-text-secondary)]">Total Supply {'<'} Expected Supply * 0.85</td>
                <td className="p-4">Arrived supply was {'>15%'} lower than what was promised by vendors.</td>
              </tr>
              <tr className="hover:bg-white/5 transition-colors">
                <td className="p-4 font-mono font-bold text-[#fca5a5]">po_stuck</td>
                <td className="p-4 text-[var(--color-text-secondary)]">Unconfirmed POs unchanged for 2 weeks</td>
                <td className="p-4">Orders are stuck in administrative or vendor processing.</td>
              </tr>
              <tr className="hover:bg-white/5 transition-colors">
                <td className="p-4 font-mono font-bold text-[#fca5a5]">pipeline_stuck</td>
                <td className="p-4 text-[var(--color-text-secondary)]">In-transit unchanged for 2 weeks</td>
                <td className="p-4">Physical inventory is stuck in customs or transit bottlenecks.</td>
              </tr>
              <tr className="hover:bg-white/5 transition-colors">
                <td className="p-4 font-mono font-bold text-[#fb923c]">chronic_undersupply</td>
                <td className="p-4 text-[var(--color-text-secondary)]">Inventory dropped for 6 consecutive weeks</td>
                <td className="p-4">A slow structural gap where supply simply trails demand week after week.</td>
              </tr>
            </tbody>
          </table>
        </div>
        
        <div className="mt-6 bg-[#121d17] border border-[#1e3b29] rounded-xl p-6">
          <h3 className="font-bold text-[#4ade80] mb-3">Understanding the Evidence Pill</h3>
          <p className="text-sm text-[var(--color-text-secondary)] mb-4">
            In the UI, you will see a monospaced "Evidence Pill" beneath the root cause explanation (e.g. <code>inventory_movement_negative_weeks 6 vs 6</code>). This is a direct mathematical comparison mapping to the rules above.
          </p>
          <div className="flex items-center gap-4 bg-black/50 p-4 rounded-lg">
             <div className="font-mono text-sm text-[var(--color-text-secondary)]">
               <span className="text-white">field_name</span> <span className="text-[#4ade80]">actual_value</span> vs <span className="text-white">threshold</span>
             </div>
          </div>
          <p className="text-sm text-[var(--color-text-secondary)] mt-4">
            If the actual value breaches the threshold, the root cause is assigned. In the case of <code>6 vs 6</code>, it means the inventory shrank for exactly 6 weeks, perfectly matching the 6-week threshold required to trigger the "chronic_undersupply" logic.
          </p>
        </div>
      </section>

      {/* 4. Forecasting & Uncertainty */}
      <section>
        <h2 className="text-2xl font-bold text-[var(--color-text-primary)] mb-6 border-b border-[var(--color-border-flightops)] pb-2">
          4. Forecasting & Quantile Regression
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="bg-[var(--color-card-flightops)] p-8 rounded-2xl border border-[var(--color-border-flightops)]">
             <h3 className="font-bold text-white mb-3 text-lg flex items-center gap-2"><Settings size={20} /> Accumulating Uncertainty</h3>
             <p className="text-[var(--color-text-secondary)] text-sm mb-4 leading-relaxed">
               In the trajectory chart, the shaded "confidence range" grows wider over time due to compound error. The Python ML Service uses <strong>LightGBM Quantile Regression</strong> to output three distinct lines:
             </p>
             <ul className="text-sm text-[var(--color-text-secondary)] space-y-2 list-disc list-inside">
               <li><strong className="text-white">p50 (Point Forecast):</strong> The solid white line. The most likely expected outcome.</li>
               <li><strong className="text-white">p90 (Upper Bound):</strong> The top of the shaded area. There is only a 10% chance demand will exceed this.</li>
               <li><strong className="text-white">p10 (Lower Bound):</strong> The bottom of the shaded area. There is only a 10% chance demand will drop below this.</li>
             </ul>
          </div>
          
          <div className="bg-[var(--color-card-flightops)] p-8 rounded-2xl border border-[var(--color-border-flightops)]">
             <h3 className="font-bold text-white mb-3 text-lg flex items-center gap-2"><AlertCircle size={20} /> Severity Matrix</h3>
             <ul className="text-sm text-[var(--color-text-secondary)] space-y-3">
               <li><strong className="text-[#fca5a5]">Critical:</strong> The <i>best-case</i> confidence bound crosses the policy threshold. A breach is statistically certain.</li>
               <li><strong className="text-[#fcd34d]">Firm:</strong> The <i>expected point forecast</i> crosses the policy threshold. A breach is highly likely.</li>
               <li><strong className="text-[#93c5fd]">Soft:</strong> Only the <i>worst-case</i> confidence bound crosses the threshold. A breach is possible under adverse conditions.</li>
             </ul>
          </div>
        </div>
      </section>

    </div>
  );
}
