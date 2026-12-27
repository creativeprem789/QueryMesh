import type {
  ConversationSummary,
  HistoryTurn,
  QueryResponse,
  SchemaResponse,
} from "../types/api";

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, "") ||
  "http://127.0.0.1:8000";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(body || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export function fetchSchema(): Promise<SchemaResponse> {
  return request<SchemaResponse>("/schema");
}

export function fetchConversations(limit = 20): Promise<ConversationSummary[]> {
  return request<ConversationSummary[]>(`/conversations?limit=${limit}`);
}

export function fetchConversationHistory(
  conversationId: string,
  limit = 20
): Promise<HistoryTurn[]> {
  return request<HistoryTurn[]>(
    `/conversations/${encodeURIComponent(conversationId)}/history?limit=${limit}`
  );
}

export function runQuery(
  question: string,
  conversationId: string | null
): Promise<QueryResponse> {
  return request<QueryResponse>("/query", {
    method: "POST",
    body: JSON.stringify({
      question,
      conversation_id: conversationId,
    }),
  });
}

export function extractSqlLimit(sql: string | null | undefined): string {
  if (!sql) return "LIMIT 500";
  const matches = [...sql.matchAll(/\bLIMIT\s+(\d+)\b/gi)];
  if (matches.length === 0) return "LIMIT 500";
  return `LIMIT ${matches[matches.length - 1][1]}`;
}

export function exportRowsToCsv(
  columns: string[],
  rows: Record<string, unknown>[],
  filename = "querymesh-results.csv"
): void {
  if (!columns.length || !rows.length) return;
  const escape = (val: unknown): string => {
    if (val === null || val === undefined) return "";
    const str = typeof val === "object" ? JSON.stringify(val) : String(val);
    return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };

  const csvLines = [
    columns.map(escape).join(","),
    ...rows.map((row) => columns.map((col) => escape(row[col])).join(",")),
  ];

  const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}