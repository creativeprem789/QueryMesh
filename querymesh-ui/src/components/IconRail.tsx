import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Database,
  History,
  KeyRound,
  Link2,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import type { ConversationSummary, SchemaResponse } from "../types/api";

export type ActiveDrawer = "schema" | "history" | null;

interface IconRailProps {
  activeDrawer: ActiveDrawer;
  onToggleDrawer: (drawer: Exclude<ActiveDrawer, null>) => void;
  onCloseDrawer: () => void;
  onNewChat: () => void;
  schema: SchemaResponse | null;
  schemaLoading: boolean;
  schemaError: string | null;
  onRefreshSchema: () => void;
  conversations: ConversationSummary[];
  conversationsLoading: boolean;
  activeConversationId: string | null;
  onSelectConversation: (conversationId: string) => void;
  onRefreshConversations: () => void;
}

export function IconRail({
  activeDrawer,
  onToggleDrawer,
  onCloseDrawer,
  onNewChat,
  schema,
  schemaLoading,
  schemaError,
  onRefreshSchema,
  conversations,
  conversationsLoading,
  activeConversationId,
  onSelectConversation,
  onRefreshConversations,
}: IconRailProps) {
  const [expandedTables, setExpandedTables] = useState<Record<string, boolean>>({});

  const toggleTable = (name: string) => {
    setExpandedTables((prev) => ({ ...prev, [name]: !(prev[name] ?? true) }));
  };

  return (
    <div className="relative flex h-full shrink-0 select-none">
      {/* Slim Left Icon Rail */}
      <aside className="flex w-13 flex-col items-center justify-between border-r border-[#17241d] bg-[#070b09] py-3">
        <div className="flex flex-col items-center gap-2">
          {/* Minimal Brand Mark */}
          <button
            onClick={onNewChat}
            title="New conversation"
            className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 transition hover:bg-emerald-500/20"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
              <polygon points="12 2 21 7 21 17 12 22 3 17 3 7" />
              <circle cx="12" cy="12" r="2.5" fill="currentColor" />
              <line x1="12" y1="2" x2="12" y2="9.5" />
              <line x1="21" y1="17" x2="14.2" y2="13.2" />
              <line x1="3" y1="17" x2="9.8" y2="13.2" />
            </svg>
          </button>

          <button
            onClick={() => onToggleDrawer("schema")}
            title="Live Schema Explorer"
            className={`relative flex h-9 w-9 items-center justify-center rounded-lg transition ${
              activeDrawer === "schema"
                ? "bg-emerald-500/15 text-emerald-400"
                : "text-[#6f8578] hover:bg-[#101914] hover:text-[#cce0d3]"
            }`}
          >
            {activeDrawer === "schema" && (
              <span className="absolute -left-2 h-5 w-0.5 rounded-r bg-emerald-400" />
            )}
            <Database className="h-4 w-4" />
          </button>

          <button
            onClick={() => onToggleDrawer("history")}
            title="Conversation History"
            className={`relative flex h-9 w-9 items-center justify-center rounded-lg transition ${
              activeDrawer === "history"
                ? "bg-emerald-500/15 text-emerald-400"
                : "text-[#6f8578] hover:bg-[#101914] hover:text-[#cce0d3]"
            }`}
          >
            {activeDrawer === "history" && (
              <span className="absolute -left-2 h-5 w-0.5 rounded-r bg-emerald-400" />
            )}
            <History className="h-4 w-4" />
          </button>
        </div>

        <button
          onClick={onNewChat}
          title="New chat"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-[#6f8578] transition hover:bg-[#101914] hover:text-emerald-400"
        >
          <Plus className="h-4 w-4" />
        </button>
      </aside>

      {/* Collapsible Drawer Panel */}
      {activeDrawer && (
        <div className="absolute top-0 left-13 z-30 flex h-full w-72 flex-col border-r border-[#1a2921] bg-[#0b110e]/98 shadow-2xl backdrop-blur-sm">
          <div className="flex h-12 items-center justify-between border-b border-[#17241d] px-3.5">
            <div className="flex items-center gap-2 text-xs font-medium tracking-wide text-[#d4e5da] uppercase">
              {activeDrawer === "schema" ? (
                <>
                  <Database className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Schema · {schema?.schema_name ?? "ecommerce"}</span>
                </>
              ) : (
                <>
                  <History className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Conversations</span>
                </>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={
                  activeDrawer === "schema" ? onRefreshSchema : onRefreshConversations
                }
                title="Refresh"
                className="rounded p-1 text-[#6f8578] transition hover:bg-[#132019] hover:text-[#d4e5da]"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    (activeDrawer === "schema" && schemaLoading) ||
                    (activeDrawer === "history" && conversationsLoading)
                      ? "animate-spin text-emerald-400"
                      : ""
                  }`}
                />
              </button>
              <button
                onClick={onCloseDrawer}
                title="Close"
                className="rounded p-1 text-[#6f8578] transition hover:bg-[#132019] hover:text-[#d4e5da]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3">
            {activeDrawer === "schema" && (
              <>
                {schemaError && (
                  <p className="rounded-md border border-red-500/30 bg-red-950/30 p-2.5 text-xs text-red-300">
                    {schemaError}
                  </p>
                )}
                {!schemaError && !schema && schemaLoading && (
                  <p className="text-xs text-[#6f8578]">Introspecting schema…</p>
                )}
                {schema && (
                  <div className="space-y-2">
                    {Object.values(schema.tables).map((table) => {
                      const isOpen = expandedTables[table.name] ?? true;
                      const fkMap = new Map(
                        table.foreign_keys.map((fk) => [
                          fk.column,
                          `${fk.referred_table}.${fk.referred_column}`,
                        ])
                      );

                      return (
                        <div
                          key={table.name}
                          className="rounded-md border border-[#17241d] bg-[#0d1511]"
                        >
                          <button
                            onClick={() => toggleTable(table.name)}
                            className="flex w-full items-center justify-between px-2.5 py-2 text-left text-xs font-medium text-[#d9ebe0] hover:bg-[#121e18]"
                          >
                            <span className="flex items-center gap-1.5 font-mono">
                              {isOpen ? (
                                <ChevronDown className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 text-[#6f8578]" />
                              )}
                              {table.name}
                            </span>
                            <span className="text-[10px] text-[#5e7567]">
                              {table.columns.length} cols
                            </span>
                          </button>

                          {isOpen && (
                            <ul className="border-t border-[#15221b] px-2.5 py-1.5 font-mono text-[11px]">
                              {table.columns.map((col) => {
                                const fkTarget = fkMap.get(col.name);
                                return (
                                  <li
                                    key={col.name}
                                    className="flex items-center justify-between gap-2 py-1 text-[#9fb5a7]"
                                  >
                                    <span className="flex min-w-0 items-center gap-1.5 truncate">
                                      {col.is_primary_key ? (
                                        <KeyRound className="h-3 w-3 shrink-0 text-emerald-400" />
                                      ) : fkTarget ? (
                                        <Link2 className="h-3 w-3 shrink-0 text-emerald-300/70" />
                                      ) : (
                                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#2a3f34]" />
                                      )}
                                      <span className="truncate text-[#cfe0d5]">
                                        {col.name}
                                      </span>
                                    </span>
                                    <span
                                      className="shrink-0 text-[10px] text-[#5f7869]"
                                      title={fkTarget ? `FK → ${fkTarget}` : col.data_type}
                                    >
                                      {col.data_type.toLowerCase()}
                                    </span>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {activeDrawer === "history" && (
              <div className="space-y-1.5">
                <button
                  onClick={() => {
                    onNewChat();
                    onCloseDrawer();
                  }}
                  className="mb-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Conversation
                </button>

                {conversationsLoading && conversations.length === 0 && (
                  <p className="text-xs text-[#6f8578]">Loading history…</p>
                )}

                {!conversationsLoading && conversations.length === 0 && (
                  <p className="py-6 text-center text-xs text-[#607569]">
                    No conversations yet.
                  </p>
                )}

                {conversations.map((conv) => {
                  const isActive = conv.conversation_id === activeConversationId;
                  return (
                    <button
                      key={conv.conversation_id}
                      onClick={() => {
                        onSelectConversation(conv.conversation_id);
                        onCloseDrawer();
                      }}
                      className={`w-full rounded-md border px-2.5 py-2 text-left transition ${
                        isActive
                          ? "border-emerald-500/40 bg-emerald-500/10 text-[#e6efe9]"
                          : "border-transparent bg-[#0d1511] text-[#9fb5a7] hover:border-[#1c2e24] hover:text-[#e6efe9]"
                      }`}
                    >
                      <p className="truncate text-xs font-medium">
                        {conv.title || "Untitled conversation"}
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] text-[#5e7567]">
                        {conv.updated_at
                          ? new Date(conv.updated_at).toLocaleString([], {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : conv.conversation_id.slice(0, 8)}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}