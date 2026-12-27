import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CornerDownLeft,
  FileCode2,
  Loader2,
  RotateCcw,
  ShieldAlert,
  User,
} from "lucide-react";
import type { ChatTurn } from "../types/api";

const DEMO_PROMPTS = [
  "Show the top 5 customers by total paid spend",
  "Monthly paid revenue trend across orders",
  "Revenue breakdown by product category",
  "DROP TABLE ecommerce.customers;",
];

interface ChatPaneProps {
  turns: ChatTurn[];
  activeTurnId: string | null;
  isRunning: boolean;
  onSend: (question: string) => void;
  onSelectTurn: (turnId: string) => void;
  onRerunQuestion: (question: string) => void;
}

export function ChatPane({
  turns,
  activeTurnId,
  isRunning,
  onSend,
  onSelectTurn,
  onRerunQuestion,
}: ChatPaneProps) {
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isRunning) return;
    setInput("");
    onSend(trimmed);
  };

  return (
    <section className="flex h-full w-1/2 min-w-0 flex-col border-r border-[#17241d] bg-[#0a0f0c]">
      {/* Minimal Header — no model name or clutter */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[#17241d] px-5">
        <div className="flex items-center gap-2.5">
          <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]" />
          <h1 className="text-sm font-semibold tracking-tight text-[#ecf5ef]">
            QueryMesh
          </h1>
        </div>
      </header>

      {/* Messages Stream */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {turns.length === 0 ? (
          <div className="flex h-full flex-col justify-center">
            <p className="text-sm font-medium text-[#d5e6db]">
              Ask a question about your database
            </p>
            <p className="mt-1 text-xs text-[#6f8578]">
              Natural-language questions compile to AST-verified, read-only PostgreSQL.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-2">
              {DEMO_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => onSend(prompt)}
                  disabled={isRunning}
                  className="flex items-center justify-between rounded-lg border border-[#18261e] bg-[#0e1612] px-3.5 py-2.5 text-left text-xs text-[#bdd2c5] transition hover:border-emerald-500/40 hover:bg-[#111d17] hover:text-[#edf7f0]"
                >
                  <span className="truncate">{prompt}</span>
                  <CornerDownLeft className="ml-2 h-3.5 w-3.5 shrink-0 text-emerald-500/60" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {turns.map((turn) => {
              const isSelected = turn.id === activeTurnId;
              const res = turn.response;
              const isBlocked = res?.status === "refused";
              const isFailed = res?.status === "failed";

              return (
                <div
                  key={turn.id}
                  className="space-y-3 border-b border-[#141f19] pb-4 last:border-b-0"
                >
                  {/* User Message */}
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#1e2f26] bg-[#101914] text-[#7c9486]">
                      <User className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#b8cdc0]">
                          User
                        </span>
                        <span className="font-mono text-[10px] text-[#556b5e]">
                          {turn.timestamp}
                        </span>
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-[#e6efe9]">
                        {turn.question}
                      </p>
                    </div>
                  </div>

                  {/* Assistant Card */}
                  <div
                    className={`rounded-xl border p-3.5 transition ${
                      isSelected
                        ? "border-emerald-500/35 bg-[#0e1914]"
                        : "border-transparent bg-transparent pl-0"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                          isBlocked || isFailed
                            ? "border-red-500/35 bg-red-500/10 text-red-400"
                            : "border-emerald-500/35 bg-emerald-500/10 text-emerald-400"
                        }`}
                      >
                        {isBlocked ? (
                          <ShieldAlert className="h-3.5 w-3.5" />
                        ) : isFailed ? (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        ) : (
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                          >
                            <polygon points="12 2 21 7 21 17 12 22 3 17 3 7" />
                            <circle cx="12" cy="12" r="2.5" fill="currentColor" />
                          </svg>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <span className="text-xs font-medium text-[#d5e6db]">
                          QueryMesh
                        </span>

                        {turn.loading && (
                          <div className="mt-2 flex items-center gap-2 text-xs text-[#7c9486]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                            Generating and validating SQL…
                          </div>
                        )}

                        {!turn.loading && res && (
                          <>
                            <p
                              className={`mt-1.5 text-sm leading-relaxed ${
                                isBlocked || isFailed
                                  ? "text-red-300/90"
                                  : "text-[#c8dbd0]"
                              }`}
                            >
                              {res.reasoning ||
                                res.error ||
                                (res.status === "success"
                                  ? `Returned ${res.row_count} row${res.row_count === 1 ? "" : "s"}.`
                                  : "Unable to complete query.")}
                            </p>

                            <div className="mt-3 flex flex-wrap items-center gap-2">
                              <button
                                onClick={() => onSelectTurn(turn.id)}
                                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                                  isSelected
                                    ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                                    : "border-[#22342a] bg-[#101914] text-[#9fb5a7] hover:border-emerald-500/40 hover:text-[#e6efe9]"
                                }`}
                              >
                                {isSelected ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                                ) : (
                                  <FileCode2 className="h-3.5 w-3.5" />
                                )}
                                <span>
                                  {turn.fromHistory
                                    ? "View saved SQL"
                                    : isBlocked || isFailed
                                    ? "Inspect guardrail"
                                    : `View SQL & rows (${res.row_count})`}
                                </span>
                              </button>

                              {turn.fromHistory && (
                                <button
                                  onClick={() => onRerunQuestion(turn.question)}
                                  disabled={isRunning}
                                  className="inline-flex items-center gap-1 rounded-md border border-[#1d2d24] px-2 py-1 text-xs text-[#7f9789] transition hover:border-emerald-500/40 hover:text-emerald-300"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  Re-run
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {/* Bottom Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t border-[#17241d] bg-[#090e0b] p-3.5"
      >
        <div className="flex items-center gap-2 rounded-lg border border-[#1d2e24] bg-[#0e1612] px-3 py-1.5 focus-within:border-emerald-500/50">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              turns.length > 0
                ? "Ask a follow-up question..."
                : "Ask a question about ecommerce data..."
            }
            disabled={isRunning}
            className="flex-1 bg-transparent py-1.5 text-sm text-[#eaf3ed] placeholder-[#597062] focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!input.trim() || isRunning}
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-600/20 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isRunning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <>
                <span>Run</span>
                <CornerDownLeft className="h-3 w-3" />
              </>
            )}
          </button>
        </div>
      </form>
    </section>
  );
}