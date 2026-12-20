import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Sparkles, Terminal } from "lucide-react";

const CAPABILITIES = [
  "Python",
  "FastAPI",
  "Flask",
  "Django",
  "React",
  "Node.js",
  "Express",
  "Java",
  "Spring Boot",
  "C# / .NET",
  "PHP",
  "Laravel",
  "Flutter",
  "React Native",
  "Go",
  "Rust",
  "HTML / CSS / JS",
  "PostgreSQL",
];

export default function HeroBanner() {
  return (
    <section className="relative overflow-hidden rounded-xl border border-border bg-card">
      <div className="pointer-events-none absolute inset-0 dot-matrix opacity-40" />
      <div className="pointer-events-none absolute -left-24 -top-32 h-72 w-72 rounded-full bg-primary/20 blur-[90px]" />
      <div className="pointer-events-none absolute -bottom-40 right-10 h-72 w-72 rounded-full bg-violet/20 blur-[100px]" />

      <div className="relative grid gap-8 p-6 sm:p-8 lg:grid-cols-[1.15fr_0.85fr] lg:p-10">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background/60 px-2.5 py-1 font-mono text-[11px] text-muted-foreground">
            <Terminal className="h-3 w-3 text-primary" />
            multi-stack project engine · v0.1
          </span>

          <h1 className="mt-4 font-heading text-[clamp(1.75rem,3vw,2.5rem)] font-semibold leading-[1.1] tracking-tight text-foreground">
            Describe it. Pick <span className="text-primary">any stack</span>.
            <br />
            Ship a real project.
          </h1>

          <p className="mt-3 max-w-lg text-[13.5px] leading-6 text-muted-foreground">
            aibuilder.wajeeh-codes.com generates complete, multi-file software projects in the language and framework you choose —
            Python, Java, PHP, Flutter, plain HTML, or a stack you invent. Never locked to React.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <Link
              to="/new"
              className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[13px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              <Sparkles className="h-4 w-4" />
              Create Custom Project
            </Link>
            <Link
              to="/projects"
              className="inline-flex h-10 items-center gap-2 rounded-md border border-border px-4 text-[13px] text-foreground transition-colors hover:bg-secondary"
            >
              Browse projects
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <p className="mt-4 font-mono text-[11px] text-muted-foreground">
            you choose the stack — the engine follows it
          </p>
        </div>

        <div className="rounded-lg border border-border bg-background/70 p-4 backdrop-blur">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            supported stacks
          </p>
          <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1 scrollbar-slim sm:flex-wrap sm:overflow-visible">
            {CAPABILITIES.map((item) => (
              <span
                key={item}
                className="shrink-0 rounded border border-border bg-card px-1.5 py-1 font-mono text-[10.5px] text-muted-foreground"
              >
                [{item}]
              </span>
            ))}
          </div>
          <p className="mt-3 border-t border-border pt-3 font-mono text-[10.5px] leading-5 text-muted-foreground">
            + any custom stack you can describe in words.
          </p>
        </div>
      </div>
    </section>
  );
}