import { useCallback, useEffect, useState } from "react";
import { AnalyticsCanvas, type CanvasTab } from "./components/AnalyticsCanvas";
import { ChatPane } from "./components/ChatPane";
import { IconRail, type ActiveDrawer } from "./components/IconRail";
import {
  fetchConversationHistory,
  fetchConversations,
  fetchSchema,
  runQuery,
} from "./lib/api";
import type {
  ChatTurn,
  ConversationSummary,
  SchemaResponse,
} from "./types/api";

function nowLabel(): string {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function App() {
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>(null);

  // Schema explorer state
  const [schema, setSchema] = useState<SchemaResponse | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [schemaError, setSchemaError] = useState<string | null>(null);

  // Conversation history state
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [conversationsLoading, setConversationsLoading] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);

  // Active chat & analytics canvas state
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<CanvasTab>("chart");
  const [isRunning, setIsRunning] = useState(false);

  const loadSchema = useCallback(async () => {
    setSchemaLoading(true);
    setSchemaError(null);
    try {
      const data = await fetchSchema();
      setSchema(data);
    } catch (err) {
      setSchemaError(
        err instanceof Error ? err.message : "Failed to load schema."
      );
    } finally {
      setSchemaLoading(false);
    }
  }, []);

  const loadConversations = useCallback(async () => {
    setConversationsLoading(true);
    try {
      const list = await fetchConversations(25);
      setConversations(list);
    } catch {
      // Keep rail quiet if backend is starting up
    } finally {
      setConversationsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSchema();
    void loadConversations();
  }, [loadSchema, loadConversations]);

  const handleToggleDrawer = (drawer: Exclude<ActiveDrawer, null>) => {
    setActiveDrawer((prev) => {
      const next = prev === drawer ? null : drawer;
      if (next === "schema" && !schema) void loadSchema();
      if (next === "history") void loadConversations();
      return next;
    });
  };

  const handleNewChat = () => {
    setConversationId(null);
    setTurns([]);
    setActiveTurnId(null);
    setActiveTab("chart");
  };

  const handleSelectConversation = async (selectedId: string) => {
    setConversationId(selectedId);
    setActiveTab("sql");
    try {
      const history = await fetchConversationHistory(selectedId, 20);
      const mapped: ChatTurn[] = history.map((item, idx) => ({
        id: `${selectedId}-${idx}`,
        question: item.question,
        timestamp: "saved",
        fromHistory: true,
        response: {
          status: "success",
          request_id: null,
          conversation_id: selectedId,
          question: item.question,
          attempts: 1,
          reasoning: "Loaded from saved conversation history.",
          validated_sql: item.sql,
          tables_referenced: [],
          columns: [],
          rows: [],
          row_count: 0,
          execution_ms: null,
          error: null,
          suggested_chart: "table",
          latency_ms: null,
          tokens: 0,
          error_type: null,
        },
      }));
      setTurns(mapped);
      setActiveTurnId(mapped.length > 0 ? mapped[mapped.length - 1].id : null);
    } catch {
      setTurns([]);
      setActiveTurnId(null);
    }
  };

  const handleSend = async (question: string) => {
    const turnId = crypto.randomUUID();
    const pendingTurn: ChatTurn = {
      id: turnId,
      question,
      timestamp: nowLabel(),
      loading: true,
    };

    setTurns((prev) => [...prev, pendingTurn]);
    setActiveTurnId(turnId);
    setIsRunning(true);

    try {
      const response = await runQuery(question, conversationId);
      if (response.conversation_id) {
        setConversationId(response.conversation_id);
      }

      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId ? { ...t, loading: false, response } : t
        )
      );

      if (response.status !== "success") {
        setActiveTab("sql");
      } else if (response.suggested_chart === "table") {
        setActiveTab("table");
      } else {
        setActiveTab("chart");
      }

      void loadConversations();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not reach QueryMesh API.";
      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? {
                ...t,
                loading: false,
                response: {
                  status: "failed",
                  request_id: null,
                  conversation_id: conversationId,
                  question,
                  attempts: 0,
                  reasoning: message,
                  validated_sql: null,
                  tables_referenced: [],
                  columns: [],
                  rows: [],
                  row_count: 0,
                  execution_ms: null,
                  error: message,
                  suggested_chart: "table",
                  latency_ms: null,
                  tokens: 0,
                  error_type: "network_error",
                },
              }
            : t
        )
      );
      setActiveTab("sql");
    } finally {
      setIsRunning(false);
    }
  };

  const handleSelectTurn = (turnId: string) => {
    setActiveTurnId(turnId);
    const chosen = turns.find((t) => t.id === turnId);
    if (!chosen?.response) return;
    if (chosen.fromHistory || chosen.response.status !== "success") {
      setActiveTab("sql");
    } else if (chosen.response.suggested_chart === "table") {
      setActiveTab("table");
    } else {
      setActiveTab("chart");
    }
  };

  const activeTurn = turns.find((t) => t.id === activeTurnId) ?? null;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#080c0a] text-[#e6efe9]">
      <IconRail
        activeDrawer={activeDrawer}
        onToggleDrawer={handleToggleDrawer}
        onCloseDrawer={() => setActiveDrawer(null)}
        onNewChat={handleNewChat}
        schema={schema}
        schemaLoading={schemaLoading}
        schemaError={schemaError}
        onRefreshSchema={() => void loadSchema()}
        conversations={conversations}
        conversationsLoading={conversationsLoading}
        activeConversationId={conversationId}
        onSelectConversation={(id) => void handleSelectConversation(id)}
        onRefreshConversations={() => void loadConversations()}
      />

      <main className="flex min-w-0 flex-1">
        <ChatPane
          turns={turns}
          activeTurnId={activeTurnId}
          isRunning={isRunning}
          onSend={(q) => void handleSend(q)}
          onSelectTurn={handleSelectTurn}
          onRerunQuestion={(q) => void handleSend(q)}
        />
        <AnalyticsCanvas
          activeTurn={activeTurn}
          activeTab={activeTab}
          onChangeTab={setActiveTab}
        />
      </main>
    </div>
  );
}
