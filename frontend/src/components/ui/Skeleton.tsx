import React from "react";

export const Skeleton: React.FC<{ className?: string }> = ({
  className = "h-4 w-full",
}) => (
  <div
    className={`animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800 ${className}`}
  />
);

export const CardSkeleton: React.FC = () => (
  <div className="hk-card p-5 space-y-3">
    <Skeleton className="h-3 w-24" />
    <Skeleton className="h-7 w-16" />
    <Skeleton className="h-3 w-32" />
  </div>
);
