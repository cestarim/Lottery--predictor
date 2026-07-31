import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { DrawSummary } from "@workspace/api-client-react";
import {
  AreaChart, Area, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from "recharts";
import { CustomTooltip, CustomLegend, useChartTheme } from "./Charts";
import { CHART_COLORS } from "@/lib/format";
import { CSVLink } from "react-csv";
import { Download } from "lucide-react";

export default function StatsPanel({ summaryData, loading }: { summaryData?: DrawSummary; loading: boolean }) {
  const { isDark, gridColor, tickColor } = useChartTheme();

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card><CardContent className="p-6"><Skeleton className="h-[300px] w-full" /></CardContent></Card>
        <Card><CardContent className="p-6"><Skeleton className="h-[300px] w-full" /></CardContent></Card>
      </div>
    );
  }

  if (!summaryData) return null;

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-bold tracking-tight">Dataset Analysis</h2>
      
      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <KPICard title="Total Draws" value={summaryData.totalDraws.toString()} />
        <KPICard title="Avg Sum" value={summaryData.avgSum.toFixed(1)} />
        <KPICard title="Hot Numbers" value={summaryData.hotNumbers.slice(0, 5).join(", ")} />
        <KPICard title="Overdue Numbers" value={summaryData.overdueNumbers.slice(0, 5).join(", ")} />
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        
        {/* Frequency Distribution */}
        <Card>
          <CardHeader className="px-4 pt-4 pb-2 flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">Number Frequency Distribution</CardTitle>
            <CSVLink data={summaryData.frequencies} filename="frequencies.csv" className="print:hidden flex items-center justify-center w-[26px] h-[26px] rounded-[6px] transition-colors hover:opacity-80" style={{ backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "#F0F1F2", color: isDark ? "#c8c9cc" : "#4b5563" }} aria-label="Export chart data as CSV">
              <Download className="w-3.5 h-3.5" />
            </CSVLink>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300} debounce={0}>
              <BarChart data={summaryData.frequencies}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis dataKey="number" tick={{ fontSize: 12, fill: tickColor }} stroke={tickColor} />
                <YAxis tick={{ fontSize: 12, fill: tickColor }} stroke={tickColor} />
                <Tooltip content={<CustomTooltip />} isAnimationActive={false} cursor={{ fill: 'rgba(0,0,0,0.05)', stroke: 'none' }} />
                <Bar dataKey="count" name="Frequency" fill={CHART_COLORS.blue} fillOpacity={0.8} activeBar={{ fillOpacity: 1 }} isAnimationActive={false} radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Odd/Even Trend */}
        <Card>
          <CardHeader className="px-4 pt-4 pb-2 flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">Odd vs Even Numbers per Draw</CardTitle>
            <CSVLink data={summaryData.oddEvenTrend} filename="odd-even-trend.csv" className="print:hidden flex items-center justify-center w-[26px] h-[26px] rounded-[6px] transition-colors hover:opacity-80" style={{ backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "#F0F1F2", color: isDark ? "#c8c9cc" : "#4b5563" }} aria-label="Export chart data as CSV">
              <Download className="w-3.5 h-3.5" />
            </CSVLink>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300} debounce={0}>
              <LineChart data={summaryData.oddEvenTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis dataKey="drawNumber" tick={{ fontSize: 12, fill: tickColor }} stroke={tickColor} />
                <YAxis tick={{ fontSize: 12, fill: tickColor }} stroke={tickColor} />
                <Tooltip content={<CustomTooltip />} isAnimationActive={false} cursor={{ stroke: tickColor, strokeDasharray: '3 3' }} />
                <Legend content={<CustomLegend />} />
                <Line type="step" dataKey="oddCount" name="Odd Count" stroke={CHART_COLORS.blue} strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="step" dataKey="evenCount" name="Even Count" stroke={CHART_COLORS.purple} strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Sum Histogram */}
        <Card>
          <CardHeader className="px-4 pt-4 pb-2 flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">Sum Histogram</CardTitle>
            <CSVLink data={summaryData.sumHistogram} filename="sum-histogram.csv" className="print:hidden flex items-center justify-center w-[26px] h-[26px] rounded-[6px] transition-colors hover:opacity-80" style={{ backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "#F0F1F2", color: isDark ? "#c8c9cc" : "#4b5563" }} aria-label="Export chart data as CSV">
              <Download className="w-3.5 h-3.5" />
            </CSVLink>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300} debounce={0}>
              <AreaChart data={summaryData.sumHistogram}>
                <defs>
                  <linearGradient id="colorSum" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={CHART_COLORS.green} stopOpacity={0.8}/>
                    <stop offset="95%" stopColor={CHART_COLORS.green} stopOpacity={0.1}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis dataKey="bucket" tick={{ fontSize: 12, fill: tickColor }} stroke={tickColor} />
                <YAxis tick={{ fontSize: 12, fill: tickColor }} stroke={tickColor} />
                <Tooltip content={<CustomTooltip />} isAnimationActive={false} cursor={{ fill: 'rgba(0,0,0,0.05)', stroke: 'none' }} />
                <Area type="monotone" dataKey="count" name="Frequency" stroke={CHART_COLORS.green} fillOpacity={1} fill="url(#colorSum)" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

      </div>
    </div>
  );
}

function KPICard({ title, value }: { title: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-5">
        <p className="text-sm font-medium text-muted-foreground">{title}</p>
        <p className="text-2xl font-bold mt-1 tracking-tight" style={{ color: CHART_COLORS.blue }}>{value}</p>
      </CardContent>
    </Card>
  );
}
