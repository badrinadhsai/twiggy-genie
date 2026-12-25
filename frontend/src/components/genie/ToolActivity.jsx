import { Ban, CheckCircle2, CircleDashed, LoaderCircle, Radio } from "lucide-react";
import { cn } from "../../utils/cn";
import { Badge } from "../ui/Badge";
import { summarizeToolInput, summarizeToolOutput, toolLabel } from "../../services/genieStream";

const STATUS_META = {
  "input-streaming": { label: "Running", icon: LoaderCircle, iconClass: "animate-spin text-coral" },
  "input-available": { label: "Running", icon: LoaderCircle, iconClass: "animate-spin text-coral" },
  "output-available": { label: "Done", icon: CheckCircle2, iconClass: "text-moss" },
  "output-error": { label: "Failed", icon: Ban, iconClass: "text-coral-deep" },
  pending: { label: "Queued", icon: CircleDashed, iconClass: "text-ink-mute/50" },
};

function StepRow({ part, index }) {
  const meta = STATUS_META[part.state] ?? STATUS_META.pending;
  const Icon = meta.icon;
  const inputSummary = summarizeToolInput(part.input);
  const outputSummary =
    part.state === "output-available" ? summarizeToolOutput(part.toolName, part.output) : "";
  const detail =
    part.state === "output-error" ? part.errorText : outputSummary || inputSummary || "";

  return (
    <li
      data-testid={`tool-trace-${part.toolName}`}
      className={cn(
        "flex gap-2.5 rounded-xl border p-3 transition-colors duration-300",
        (part.state === "input-streaming" || part.state === "input-available") &&
          "border-coral/30 bg-coral/[0.05]",
        part.state === "output-error" && "border-coral/25 bg-coral-soft/40",
        part.state === "output-available" && "border-moss/15 bg-ivory/60",
        part.state === "pending" && "border-ink/[0.06] bg-ivory/40",
      )}
    >
      <Icon size={15} strokeWidth={2.2} aria-hidden="true" className={cn("mt-0.5 shrink-0", meta.iconClass)} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-semibold leading-snug text-ink">
            <span className="mr-1.5 text-[0.625rem] font-bold tabular-nums text-ink-mute">
              {String(index + 1).padStart(2, "0")}
            </span>
            {toolLabel(part.toolName)}
          </p>
          <span className="shrink-0 text-[0.5625rem] font-bold uppercase tracking-[0.14em] text-ink-mute">
            {meta.label}
          </span>
        </div>
        <p className="mt-1 break-words font-mono text-[0.625rem] leading-relaxed text-coral-deep/90">
          {part.toolName}
        </p>
        {inputSummary && (
          <p className="mt-1 break-words font-mono text-[0.625rem] leading-relaxed text-ink-mute">
            {inputSummary}
          </p>
        )}
        {detail && (
          <p
            className={cn(
              "mt-1 break-words text-[0.6875rem] leading-relaxed",
              part.state === "output-error" ? "text-coral-deep" : "text-ink-soft",
            )}
          >
            {detail}
          </p>
        )}
      </div>
    </li>
  );
}

/**
 * Right-rail panel showing the real MCP tool calls made by the latest Genie
 * turn. Every row comes from a tool event streamed by the backend — nothing
 * here is simulated or timed locally.
 */
export function ToolActivity({ toolParts = [] }) {
  const hasActive = toolParts.some(
    (part) => part.state === "input-streaming" || part.state === "input-available",
  );

  return (
    <section
      aria-label="Tool activity"
      className="rounded-[1.75rem] border border-ink/[0.07] bg-cream p-5 shadow-card"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow text-coral">Tool activity</p>
        <Badge tone={hasActive ? "coral-soft" : "sage"}>
          <span className="inline-flex items-center gap-1">
            <Radio size={10} aria-hidden="true" />
            Live MCP
          </span>
        </Badge>
      </div>

      {toolParts.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-dashed border-ink/12 bg-ivory/50 px-4 py-5 text-center">
          <p className="text-sm font-semibold text-ink">No tool calls yet</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-mute">
            When Genie needs restaurants, menus, the cart or an order, its real MCP tool calls
            appear here as they run.
          </p>
        </div>
      ) : (
        <>
          <p className="mt-3 text-[0.8125rem] leading-relaxed text-ink-soft">
            Executed by the backend through the authenticated MCP server for this turn.
          </p>
          <ol className="mt-4 space-y-2.5" aria-label="MCP tool calls">
            {toolParts.map((part, index) => (
              <StepRow key={part.toolCallId ?? `${part.toolName}-${index}`} part={part} index={index} />
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
