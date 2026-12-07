export default function MetricStrip({ items }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="rounded-lg border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">{item.label}</p>
            <item.icon className="h-3.5 w-3.5 text-muted-foreground" />
          </div>
          <p className="mt-2 font-display text-[26px] font-semibold leading-none text-foreground">{item.value}</p>
          <p className="mt-1.5 text-[11px] text-muted-foreground">{item.hint}</p>
        </div>
      ))}
    </div>
  );
}