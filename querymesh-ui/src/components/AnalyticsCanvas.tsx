import { useMemo, useState } from "react";
import {
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    Legend,
    Line,
    LineChart,
    Pie,
    PieChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";
import {
    BarChart3,
    Check,
    Copy,
    Download,
    Lock,
    ShieldAlert,
    Table2,
} from "lucide-react";
import { exportRowsToCsv, extractSqlLimit } from "../lib/api";
import type { ChatTurn } from "../types/api";

export type CanvasTab = "chart" | "table" | "sql";

const GREEN_PALETTE = [
    "#10b981", // emerald-500
    "#34d399", // emerald-400
    "#6ee7b7", // emerald-300
    "#a7f3d0", // emerald-200
    "#059669", // emerald-600
    "#d1fae5", // emerald-100
];

const SQL_KEYWORDS = new Set([
    "SELECT", "FROM", "WHERE", "JOIN", "INNER", "LEFT", "RIGHT", "FULL", "OUTER",
    "CROSS", "ON", "AS", "WITH", "GROUP", "BY", "ORDER", "ASC", "DESC", "LIMIT",
    "OFFSET", "HAVING", "DISTINCT", "UNION", "INTERSECT", "EXCEPT", "ALL", "AND",
    "OR", "NOT", "IN", "IS", "NULL", "TRUE", "FALSE", "CASE", "WHEN", "THEN",
    "ELSE", "END", "BETWEEN", "LIKE", "ILIKE", "EXISTS", "CAST", "EXTRACT",
    "COUNT", "SUM", "AVG", "MIN", "MAX", "COALESCE", "NULLIF", "ROUND", "OVER",
    "PARTITION", "ROW_NUMBER", "RANK", "DENSE_RANK", "DATE_TRUNC", "INTERVAL",
]);

function formatSql(sql: string): string {
    return sql
        .trim()
        .split(/('(?:''|[^'])*')/g)
        .map((segment, idx) => {
            // Leave single-quoted string literals untouched
            if (idx % 2 === 1) return segment;
            return segment
                .replace(
                    /\s+(FROM|INNER JOIN|LEFT OUTER JOIN|RIGHT OUTER JOIN|FULL OUTER JOIN|LEFT JOIN|RIGHT JOIN|FULL JOIN|CROSS JOIN|JOIN|WHERE|GROUP BY|HAVING|ORDER BY|LIMIT|OFFSET|UNION ALL|UNION)\b/gi,
                    "\n$1"
                )
                .replace(/\s+(AND|OR)\b/gi, "\n  $1");
        })
        .join("");
}

function highlightSql(sql: string) {
    const tokenRegex =
        /(--[^\n]*|'[^']*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
    const parts: Array<{ text: string; className: string }> = [];
    let lastIndex = 0;

    for (const match of sql.matchAll(tokenRegex)) {
        const idx = match.index ?? 0;
        if (idx > lastIndex) {
            parts.push({ text: sql.slice(lastIndex, idx), className: "text-[#8ca396]" });
        }
        const token = match[0];
        let className = "text-[#d6e7dc]";
        if (token.startsWith("--")) {
            className = "text-[#587062] italic";
        } else if (token.startsWith("'")) {
            className = "text-emerald-200";
        } else if (/^\d/.test(token)) {
            className = "text-emerald-300";
        } else if (SQL_KEYWORDS.has(token.toUpperCase())) {
            className = "text-emerald-400 font-semibold";
        }
        parts.push({ text: token, className });
        lastIndex = idx + token.length;
    }

    if (lastIndex < sql.length) {
        parts.push({ text: sql.slice(lastIndex), className: "text-[#8ca396]" });
    }
    return parts;
}

function toNumeric(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "") {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) return parsed;
    }
    return null;
}

function formatAxisNumber(val: number): string {
    const abs = Math.abs(val);
    if (abs >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
    if (abs >= 1_000) return `${(val / 1_000).toFixed(1)}k`;
    return String(val);
}

function formatCell(val: unknown): string {
    if (val === null || val === undefined) return "—";
    if (typeof val === "object") return JSON.stringify(val);
    return String(val);
}

interface PreparedChart {
    data: Record<string, string | number>[];
    xKey: string;
    seriesKeys: string[];
}

function prepareChartData(
    columns: string[],
    rows: Record<string, unknown>[]
): PreparedChart | null {
    if (!columns.length || !rows.length) return null;

    const numericCols = columns.filter((col) => {
        const sample = rows
            .map((r) => r[col])
            .filter((v) => v !== null && v !== undefined);
        return sample.length > 0 && sample.every((v) => toNumeric(v) !== null);
    });

    const nonNumericCols = columns.filter((c) => !numericCols.includes(c));

    // Auto-pivot 2 categorical + 1 numeric (e.g., customer × payment_method → spend)
    if (nonNumericCols.length === 2 && numericCols.length === 1) {
        const [xCol, groupCol] = nonNumericCols;
        const valCol = numericCols[0];
        const groups = new Set<string>();
        const map = new Map<string, Record<string, string | number>>();

        for (const row of rows) {
            const xVal = String(row[xCol] ?? "Unknown");
            const gVal = String(row[groupCol] ?? "Other");
            const num = toNumeric(row[valCol]) ?? 0;
            groups.add(gVal);
            if (!map.has(xVal)) map.set(xVal, { [xCol]: xVal });
            const entry = map.get(xVal)!;
            entry[gVal] = (typeof entry[gVal] === "number" ? (entry[gVal] as number) : 0) + num;
        }

        const seriesKeys = Array.from(groups).slice(0, 6);
        if (seriesKeys.length > 0 && map.size > 0) {
            return {
                data: Array.from(map.values()),
                xKey: xCol,
                seriesKeys,
            };
        }
    }

    // Standard: first non-numeric column as X axis, remaining numeric columns as series
    const xKey = nonNumericCols[0] ?? columns[0];
    const seriesKeys = numericCols.filter((c) => c !== xKey).slice(0, 6);
    if (seriesKeys.length === 0) return null;

    const data = rows.map((row) => {
        const item: Record<string, string | number> = {
            [xKey]: String(row[xKey] ?? ""),
        };
        for (const key of seriesKeys) {
            item[key] = toNumeric(row[key]) ?? 0;
        }
        return item;
    });

    return { data, xKey, seriesKeys };
}

interface AnalyticsCanvasProps {
    activeTurn: ChatTurn | null;
    activeTab: CanvasTab;
    onChangeTab: (tab: CanvasTab) => void;
}

export function AnalyticsCanvas({
    activeTurn,
    activeTab,
    onChangeTab,
}: AnalyticsCanvasProps) {
    const [copied, setCopied] = useState(false);

    const res = activeTurn?.response ?? null;
    const rows = res?.rows ?? [];
    const columns = res?.columns ?? [];
    const canExportCsv = rows.length > 0 && columns.length > 0;

    const chartModel = useMemo(
        () => prepareChartData(columns, rows),
        [columns, rows]
    );

    const formattedSql = useMemo(
        () => (res?.validated_sql ? formatSql(res.validated_sql) : null),
        [res?.validated_sql]
    );

    const handleCopySql = async () => {
        if (!formattedSql) return;
        await navigator.clipboard.writeText(formattedSql);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    };

    // Telemetry state
    const isSuccess = res?.status === "success";
    const isRefused = res?.status === "refused";
    const isFailed = res?.status === "failed";
    const limitLabel = extractSqlLimit(res?.validated_sql);

    return (
        <section className="flex h-full w-1/2 min-w-0 flex-col bg-[#080c0a]">
            {/* Top Tab Bar */}
            <header className="flex h-12 shrink-0 items-center justify-between border-b border-[#17241d] px-4">
                <nav className="flex h-full items-center gap-1">
                    {(
                        [
                            { id: "chart", label: "Chart", icon: BarChart3 },
                            { id: "table", label: "Data Table", icon: Table2 },
                            { id: "sql", label: "SQL & Security", icon: Lock },
                        ] as const
                    ).map(({ id, label, icon: Icon }) => {
                        const selected = activeTab === id;
                        return (
                            <button
                                key={id}
                                onClick={() => onChangeTab(id)}
                                className={`relative flex h-full items-center gap-1.5 px-3 text-xs font-medium transition ${selected
                                        ? "text-[#ecf5ef]"
                                        : "text-[#6f8578] hover:text-[#bed3c6]"
                                    }`}
                            >
                                <Icon
                                    className={`h-3.5 w-3.5 ${selected ? "text-emerald-400" : "text-[#5d7366]"
                                        }`}
                                />
                                <span>{label}</span>
                                {selected && (
                                    <span className="absolute right-1.5 bottom-0 left-1.5 h-0.5 bg-emerald-400" />
                                )}
                            </button>
                        );
                    })}
                </nav>

                <button
                    onClick={() => exportRowsToCsv(columns, rows)}
                    disabled={!canExportCsv}
                    title="Export rows as CSV"
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#1d2e24] bg-[#0e1612] px-2.5 py-1 text-xs font-medium text-[#b5cabe] transition hover:border-emerald-500/40 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-35"
                >
                    <Download className="h-3.5 w-3.5" />
                    <span>CSV</span>
                </button>
            </header>

            {/* Main Canvas Body */}
            <div className="min-h-0 flex-1 overflow-auto p-5">
                {!res ? (
                    <div className="flex h-full flex-col items-center justify-center text-center">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#18261e] bg-[#0d1511] text-emerald-500/70">
                            <BarChart3 className="h-5 w-5" />
                        </div>
                        <p className="mt-3 text-sm font-medium text-[#c8dbd0]">
                            Analytics Canvas
                        </p>
                        <p className="mt-1 max-w-xs text-xs text-[#647a6d]">
                            Run a query or click any <span className="text-emerald-400">View SQL & rows</span> pill on the left to inspect charts, tables, and AST-verified SQL here.
                        </p>
                    </div>
                ) : (
                    <>
                        {/* CHART TAB */}
                        {activeTab === "chart" && (
                            <div className="flex h-full flex-col">
                                <div className="mb-4">
                                    <h2 className="text-sm font-semibold text-[#e6efe9]">
                                        {res.question}
                                    </h2>
                                    {res.status === "success" && (
                                        <p className="mt-0.5 text-xs text-[#687e71]">
                                            {res.row_count} row{res.row_count === 1 ? "" : "s"} · suggested view:{" "}
                                            <span className="font-mono text-emerald-400">
                                                {res.suggested_chart}
                                            </span>
                                        </p>
                                    )}
                                </div>

                                {res.status !== "success" ? (
                                    <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-red-500/25 bg-red-950/15 p-6 text-center">
                                        <ShieldAlert className="h-6 w-6 text-red-400" />
                                        <p className="mt-2 text-sm font-medium text-red-200">
                                            {isRefused ? "Blocked by Security Policy" : "Query Execution Failed"}
                                        </p>
                                        <p className="mt-1 max-w-md text-xs text-red-300/80">
                                            {res.error || res.reasoning}
                                        </p>
                                    </div>
                                ) : res.suggested_chart === "metric" && rows.length === 1 ? (
                                    <div className="flex flex-1 items-center justify-center">
                                        <div className="grid w-full max-w-lg grid-cols-1 gap-3 sm:grid-cols-2">
                                            {columns.map((col) => (
                                                <div
                                                    key={col}
                                                    className="rounded-xl border border-[#1a2b22] bg-[#0c1410] p-5"
                                                >
                                                    <p className="font-mono text-xs tracking-wide text-[#70887a] uppercase">
                                                        {col.replace(/_/g, " ")}
                                                    </p>
                                                    <p className="mt-2 font-mono text-3xl font-semibold text-emerald-400">
                                                        {formatCell(rows[0][col])}
                                                    </p>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ) : !chartModel ? (
                                    <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-[#17241d] bg-[#0b120e] p-6 text-center">
                                        <p className="text-xs text-[#88a092]">
                                            {activeTurn?.fromHistory
                                                ? "Historical turn loaded without cached rows. Click Re-run in the chat to populate live results."
                                                : "This result set is best viewed in the Data Table tab."}
                                        </p>
                                        {rows.length > 0 && (
                                            <button
                                                onClick={() => onChangeTab("table")}
                                                className="mt-3 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                                            >
                                                Open Data Table
                                            </button>
                                        )}
                                    </div>
                                ) : (
                                    <div className="min-h-[320px] flex-1">
                                        <ResponsiveContainer width="100%" height="100%">
                                            {res.suggested_chart === "line" ? (
                                                <LineChart
                                                    data={chartModel.data}
                                                    margin={{ top: 10, right: 16, left: 4, bottom: 20 }}
                                                >
                                                    <CartesianGrid stroke="#16231c" strokeDasharray="3 3" vertical={false} />
                                                    <XAxis
                                                        dataKey={chartModel.xKey}
                                                        stroke="#5f7769"
                                                        tick={{ fill: "#8aa193", fontSize: 11 }}
                                                        tickLine={false}
                                                        axisLine={{ stroke: "#1b2b22" }}
                                                    />
                                                    <YAxis
                                                        stroke="#5f7769"
                                                        tick={{ fill: "#8aa193", fontSize: 11 }}
                                                        tickLine={false}
                                                        axisLine={false}
                                                        tickFormatter={formatAxisNumber}
                                                    />
                                                    <Tooltip
                                                        contentStyle={{
                                                            backgroundColor: "#0c1410",
                                                            border: "1px solid #1e3227",
                                                            borderRadius: "8px",
                                                            fontSize: "12px",
                                                            color: "#e6efe9",
                                                        }}
                                                    />
                                                    {chartModel.seriesKeys.length > 1 && (
                                                        <Legend wrapperStyle={{ fontSize: "11px", color: "#9eb5a7" }} />
                                                    )}
                                                    {chartModel.seriesKeys.map((key, idx) => (
                                                        <Line
                                                            key={key}
                                                            type="monotone"
                                                            dataKey={key}
                                                            stroke={GREEN_PALETTE[idx % GREEN_PALETTE.length]}
                                                            strokeWidth={2}
                                                            dot={{ r: 3, fill: GREEN_PALETTE[idx % GREEN_PALETTE.length] }}
                                                            activeDot={{ r: 5 }}
                                                        />
                                                    ))}
                                                </LineChart>
                                            ) : res.suggested_chart === "pie" ? (
                                                <PieChart>
                                                    <Tooltip
                                                        contentStyle={{
                                                            backgroundColor: "#0c1410",
                                                            border: "1px solid #1e3227",
                                                            borderRadius: "8px",
                                                            fontSize: "12px",
                                                            color: "#e6efe9",
                                                        }}
                                                    />
                                                    <Legend wrapperStyle={{ fontSize: "11px", color: "#9eb5a7" }} />
                                                    <Pie
                                                        data={chartModel.data}
                                                        dataKey={chartModel.seriesKeys[0]}
                                                        nameKey={chartModel.xKey}
                                                        cx="50%"
                                                        cy="50%"
                                                        innerRadius="48%"
                                                        outerRadius="78%"
                                                        paddingAngle={2}
                                                        stroke="#080c0a"
                                                        strokeWidth={2}
                                                    >
                                                        {chartModel.data.map((_, idx) => (
                                                            <Cell
                                                                key={idx}
                                                                fill={GREEN_PALETTE[idx % GREEN_PALETTE.length]}
                                                            />
                                                        ))}
                                                    </Pie>
                                                </PieChart>
                                            ) : (
                                                <BarChart
                                                    data={chartModel.data}
                                                    margin={{ top: 10, right: 16, left: 4, bottom: 20 }}
                                                >
                                                    <CartesianGrid stroke="#16231c" strokeDasharray="3 3" vertical={false} />
                                                    <XAxis
                                                        dataKey={chartModel.xKey}
                                                        stroke="#5f7769"
                                                        tick={{ fill: "#8aa193", fontSize: 11 }}
                                                        tickLine={false}
                                                        axisLine={{ stroke: "#1b2b22" }}
                                                    />
                                                    <YAxis
                                                        stroke="#5f7769"
                                                        tick={{ fill: "#8aa193", fontSize: 11 }}
                                                        tickLine={false}
                                                        axisLine={false}
                                                        tickFormatter={formatAxisNumber}
                                                    />
                                                    <Tooltip
                                                        cursor={{ fill: "rgba(16, 185, 129, 0.06)" }}
                                                        contentStyle={{
                                                            backgroundColor: "#0c1410",
                                                            border: "1px solid #1e3227",
                                                            borderRadius: "8px",
                                                            fontSize: "12px",
                                                            color: "#e6efe9",
                                                        }}
                                                    />
                                                    {chartModel.seriesKeys.length > 1 && (
                                                        <Legend wrapperStyle={{ fontSize: "11px", color: "#9eb5a7" }} />
                                                    )}
                                                    {chartModel.seriesKeys.map((key, idx) => (
                                                        <Bar
                                                            key={key}
                                                            dataKey={key}
                                                            fill={GREEN_PALETTE[idx % GREEN_PALETTE.length]}
                                                            radius={[4, 4, 0, 0]}
                                                            maxBarSize={44}
                                                        />
                                                    ))}
                                                </BarChart>
                                            )}
                                        </ResponsiveContainer>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* DATA TABLE TAB */}
                        {activeTab === "table" && (
                            <div className="flex h-full flex-col">
                                {columns.length === 0 ? (
                                    <div className="flex flex-1 items-center justify-center text-xs text-[#6f8578]">
                                        {activeTurn?.fromHistory
                                            ? "No cached rows for saved history turn. Click Re-run to execute."
                                            : "No rows returned."}
                                    </div>
                                ) : (
                                    <div className="flex-1 overflow-auto rounded-lg border border-[#17241d]">
                                        <table className="w-full border-collapse text-left text-xs">
                                            <thead className="sticky top-0 z-10 bg-[#0d1511] text-[#8ea597]">
                                                <tr>
                                                    {columns.map((col) => (
                                                        <th
                                                            key={col}
                                                            className="border-b border-[#192820] px-3.5 py-2.5 font-mono text-[11px] font-medium whitespace-nowrap"
                                                        >
                                                            {col}
                                                        </th>
                                                    ))}
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-[#121e17] font-mono text-[12px]">
                                                {rows.length === 0 ? (
                                                    <tr>
                                                        <td
                                                            colSpan={columns.length}
                                                            className="px-4 py-10 text-center font-sans text-xs text-[#6f8578]"
                                                        >
                                                            Query executed successfully — 0 matching rows returned.
                                                        </td>
                                                    </tr>
                                                ) : (
                                                    rows.map((row, rowIdx) => (
                                                        <tr
                                                            key={rowIdx}
                                                            className="transition hover:bg-[#0e1813]"
                                                        >
                                                            {columns.map((col) => (
                                                                <td
                                                                    key={col}
                                                                    className="px-3.5 py-2 text-[#d5e6db] whitespace-nowrap"
                                                                >
                                                                    {formatCell(row[col])}
                                                                </td>
                                                            ))}
                                                        </tr>
                                                    ))
                                                )}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* SQL & SECURITY TAB */}
                        {activeTab === "sql" && (
                            <div className="space-y-4">
                                {/* Security Metadata Cards */}
                                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                                    <div className="rounded-lg border border-[#17241d] bg-[#0c130f] p-3">
                                        <p className="text-[10px] tracking-wide text-[#647b6e] uppercase">
                                            Policy
                                        </p>
                                        <p
                                            className={`mt-1 font-mono text-xs font-semibold ${isSuccess
                                                    ? "text-emerald-400"
                                                    : isRefused
                                                        ? "text-red-400"
                                                        : "text-amber-400"
                                                }`}
                                        >
                                            {isSuccess ? "VERIFIED SAFE" : isRefused ? "REJECTED" : "FAILED"}
                                        </p>
                                    </div>
                                    <div className="rounded-lg border border-[#17241d] bg-[#0c130f] p-3">
                                        <p className="text-[10px] tracking-wide text-[#647b6e] uppercase">
                                            DB Role
                                        </p>
                                        <p className="mt-1 font-mono text-xs text-[#dceae1]">
                                            querymesh_ro
                                        </p>
                                    </div>
                                    <div className="rounded-lg border border-[#17241d] bg-[#0c130f] p-3">
                                        <p className="text-[10px] tracking-wide text-[#647b6e] uppercase">
                                            Attempts
                                        </p>
                                        <p className="mt-1 font-mono text-xs text-[#dceae1]">
                                            {res.attempts}
                                        </p>
                                    </div>
                                    <div className="rounded-lg border border-[#17241d] bg-[#0c130f] p-3">
                                        <p className="text-[10px] tracking-wide text-[#647b6e] uppercase">
                                            Total Latency
                                        </p>
                                        <p className="mt-1 font-mono text-xs text-[#dceae1]">
                                            {res.latency_ms !== null ? `${res.latency_ms} ms` : "—"}
                                        </p>
                                    </div>
                                </div>

                                {/* Tables Referenced */}
                                {res.tables_referenced.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-xs text-[#698072]">Tables:</span>
                                        {res.tables_referenced.map((tbl) => (
                                            <span
                                                key={tbl}
                                                className="rounded border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-300"
                                            >
                                                {tbl}
                                            </span>
                                        ))}
                                    </div>
                                )}

                                {/* Guardrail / Error Banner */}
                                {(res.error || res.error_type || !isSuccess) && (
                                    <div className="rounded-lg border border-red-500/30 bg-red-950/20 p-3 text-xs text-red-200">
                                        {res.error_type && (
                                            <span className="mr-2 rounded bg-red-500/20 px-1.5 py-0.5 font-mono text-[10px] uppercase text-red-300">
                                                {res.error_type}
                                            </span>
                                        )}
                                        <span>{res.error || res.reasoning || "Request blocked by security policy."}</span>
                                    </div>
                                )}

                                {/* Validated SQL Block */}
                                <div className="overflow-hidden rounded-lg border border-[#18261e] bg-[#0b120e]">
                                    <div className="flex items-center justify-between border-b border-[#16231c] px-3.5 py-2">
                                        <span className="font-mono text-[11px] text-[#738a7c]">
                                            Validated Read-Only SQL
                                        </span>
                                        {formattedSql && (
                                            <button
                                                onClick={handleCopySql}
                                                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-[#89a193] transition hover:bg-[#132019] hover:text-emerald-300"
                                            >
                                                {copied ? (
                                                    <>
                                                        <Check className="h-3 w-3 text-emerald-400" />
                                                        Copied
                                                    </>
                                                ) : (
                                                    <>
                                                        <Copy className="h-3 w-3" />
                                                        Copy
                                                    </>
                                                )}
                                            </button>
                                        )}
                                    </div>
                                    <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed">
                                        {formattedSql ? (
                                            <code>
                                                {highlightSql(formattedSql).map((part, idx) => (
                                                    <span key={idx} className={part.className}>
                                                        {part.text}
                                                    </span>
                                                ))}
                                            </code>
                                        ) : (
                                            <span className="text-[#5e7567]">
                                                -- No SQL executed for this request.
                                            </span>
                                        )}
                                    </pre>
                                </div>
                            </div>
                        )}
                    </>
                )}
            </div>

            {/* Persistent Telemetry Status Bar */}
            <footer className="flex h-10 shrink-0 items-center gap-2 overflow-x-auto border-t border-[#17241d] bg-[#070b09] px-4 font-mono text-[11px]">
                <span
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded border px-2 py-0.5 font-medium ${isRefused
                            ? "border-red-500/40 bg-red-500/10 text-red-300"
                            : isFailed
                                ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                                : "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                        }`}
                >
                    <span
                        className={`h-1.5 w-1.5 rounded-full ${isRefused
                                ? "bg-red-400"
                                : isFailed
                                    ? "bg-amber-400"
                                    : "bg-emerald-400"
                            }`}
                    />
                    {isRefused
                        ? "POLICY REJECTED"
                        : isFailed
                            ? "EXECUTION FAILED"
                            : "SELECT-ONLY VERIFIED"}
                </span>

                <span className="shrink-0 rounded border border-[#1a2921] bg-[#0c130f] px-2 py-0.5 text-[#8ea597]">
                    AST: {isRefused ? "BLOCKED" : isSuccess ? "PASS" : "READY"}
                </span>

                <span className="shrink-0 rounded border border-[#1a2921] bg-[#0c130f] px-2 py-0.5 text-[#8ea597]">
                    Role: querymesh_ro
                </span>

                <span className="shrink-0 rounded border border-[#1a2921] bg-[#0c130f] px-2 py-0.5 text-[#8ea597]">
                    {limitLabel}
                </span>

                <span className="shrink-0 rounded border border-[#1a2921] bg-[#0c130f] px-2 py-0.5 text-[#8ea597]">
                    Latency:{" "}
                    {res?.execution_ms !== null && res?.execution_ms !== undefined
                        ? `${res.execution_ms.toFixed(1)} ms`
                        : "—"}
                </span>
            </footer>
        </section>
    );
}