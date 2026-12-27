export type SuggestedChart = "metric" | "bar" | "line" | "pie" | "table";

export interface ColumnInfo {
  name: string;
  data_type: string;
  nullable: boolean;
  is_primary_key: boolean;
}

export interface ForeignKeyInfo {
  column: string;
  referred_table: string;
  referred_column: string;
}

export interface TableSchema {
  name: string;
  columns: ColumnInfo[];
  foreign_keys: ForeignKeyInfo[];
}

export interface SchemaResponse {
  schema_name: string;
  tables: Record<string, TableSchema>;
  formatted_context: string;
}

export interface ConversationSummary {
  conversation_id: string;
  created_at: string | null;
  updated_at: string | null;
  title: string;
}

export interface HistoryTurn {
  question: string;
  sql: string;
}

export interface QueryResponse {
  status: "success" | "refused" | "failed";
  request_id: string | null;
  conversation_id: string | null;
  question: string;
  attempts: number;
  reasoning: string;
  validated_sql: string | null;
  tables_referenced: string[];
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  execution_ms: number | null;
  error: string | null;
  suggested_chart: SuggestedChart;
  latency_ms: number | null;
  tokens: number;
  error_type: string | null;
}

export interface ChatTurn {
  id: string;
  question: string;
  timestamp: string;
  loading?: boolean;
  fromHistory?: boolean;
  response?: QueryResponse;
}