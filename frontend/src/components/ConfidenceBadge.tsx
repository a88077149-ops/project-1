import React from 'react';

interface ConfidenceBadgeProps {
  score: number;
  band?: string;
}

export const ConfidenceBadge: React.FC<ConfidenceBadgeProps> = ({ score, band }) => {
  let colorClass = 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  let label = band || 'Low-priority match';

  if (score >= 90) {
    colorClass = 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-300/60';
    label = band || 'Very strong potential match';
  } else if (score >= 75) {
    colorClass = 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300 border border-blue-300/60';
    label = band || 'Strong potential match';
  } else if (score >= 50) {
    colorClass = 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-300/60';
    label = band || 'Possible match';
  }

  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${colorClass}`}>
      <span>{score.toFixed(1)}%</span>
      <span className="opacity-75">• {label}</span>
    </span>
  );
};
