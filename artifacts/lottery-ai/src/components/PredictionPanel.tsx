import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import type { PredictionResult, ModelResult } from "@workspace/api-client-react";
import { useRunPrediction, getGetLatestPredictionQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AreaChart, Area, BarChart, Bar, LineChart, Line, ComposedChart,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import { CustomTooltip, useChartTheme } from "./Charts";
import { CHART_COLORS, formatPercent } from "@/lib/format";
import { CSVLink } from "react-csv";
import { Download, BrainCircuit, Activity, Layers } from "lucide-react";

export default function PredictionPanel({
  predictionData,
  loading,
}: {
  predictionData?: PredictionResult;
  loading: boolean;
}) {
  const queryClient = useQueryClient();
  const runPrediction = useRunPrediction();
  const { isDark, gridColor, tickColor } = useChartTheme();

  const [episodes, setEpisodes] = useState(1000);
  const [backtestSplit, setBacktestSplit] = useState(0.2);

  const handleRunPrediction = () => {
    runPrediction.mutate(
      { data: { episodes, backtestSplit } },
      {
        onSuccess: () => {
          toast.success("Modelos entrenados correctamente.");
          queryClient.invalidateQueries({ queryKey: getGetLatestPredictionQueryKey() });
        },
        onError: (err) => {
          toast.error("Error al entrenar los modelos.");
          console.error(err);
        },
      },
    );
  };

  const isPredicting = runPrediction.isPending;

  // Merge RL + Composite RL reward curves into one dataset for comparison chart
  const mergedRewardCurve = predictionData
    ? predictionData.rlAgent.rewardCurve.map((pt, i) => ({
        episode: pt.episode,
        "RL Puro": pt.avgReward,
        "RL Compuesto": predictionData.compositeRL.rewardCurve[i]?.avgReward ?? null,
      }))
    : [];

  return (
    <div className="space-y-6">
      {/* Header + controls */}
      <div className="flex items-end justify-between border-b pb-4 border-border">
        <div>
          <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <BrainCircuit className="w-6 h-6 text-primary" />
            Prediction Models
          </h2>
          <p className="text-muted-foreground text-sm mt-1">
            3 modelos boosting · RL puro · RL compuesto (Q + boosting) · Ensemble de 5 modelos
          </p>
        </div>

        <div className="flex items-end gap-4">
          <div className="w-[120px]">
            <Label className="text-[13px] mb-1 block text-muted-foreground">RL Episodes</Label>
            <Input
              type="number"
              value={episodes}
              onChange={(e) => setEpisodes(Number(e.target.value))}
              className="h-9"
              min={100}
              max={10000}
              step={100}
            />
          </div>
          <div className="w-[120px]">
            <Label className="text-[13px] mb-1 block text-muted-foreground">Backtest Split</Label>
            <Input
              type="number"
              value={backtestSplit}
              onChange={(e) => setBacktestSplit(Number(e.target.value))}
              className="h-9"
              min={0.1}
              max={0.4}
              step={0.05}
            />
          </div>
          <Button
            onClick={handleRunPrediction}
            disabled={isPredicting}
            className="h-9 font-medium shadow-sm px-6"
          >
            {isPredicting ? (
              <>
                <Activity className="w-4 h-4 mr-2 animate-pulse" /> Entrenando...
              </>
            ) : (
              <>
                <Activity className="w-4 h-4 mr-2" /> Run Prediction
              </>
            )}
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[...Array(6)].map((_, i) => (
            <Card key={i}>
              <CardContent className="p-6">
                <Skeleton className="h-24 w-full" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : predictionData ? (
        <>
          {/* ── Row 1: 3 boosting models ── */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
              <span className="inline-block w-2 h-2 rounded-full bg-blue-500" />
              Modelos Boosting Puros
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <PredictionCard
                title="Gradient Boosting"
                model={predictionData.gradientBoosting}
                color={CHART_COLORS.blue}
              />
              <PredictionCard
                title="AdaBoost"
                model={predictionData.adaBoosting}
                color={CHART_COLORS.purple}
              />
              <PredictionCard
                title="XGBoost-style"
                model={predictionData.xgBoosting}
                color={CHART_COLORS.green}
              />
            </div>
          </div>

          {/* ── Row 2: RL puro + RL compuesto + Ensemble ── */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
              <span className="inline-block w-2 h-2 rounded-full bg-pink-500" />
              Modelos Reinforcement Learning + Ensemble
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <PredictionCard
                title="RL Agent (Q-learning)"
                model={predictionData.rlAgent as unknown as ModelResult}
                color={CHART_COLORS.pink}
              />

              {/* Composite RL highlighted */}
              <div className="rounded-xl p-[2px] bg-gradient-to-br from-orange-400 to-pink-500 shadow-sm">
                <PredictionCard
                  title="Composite RL (Q + Boosting)"
                  model={predictionData.compositeRL as unknown as ModelResult}
                  color={CHART_COLORS.pink}
                  isHighlighted
                  badge="NUEVO"
                />
              </div>

              {/* Ensemble highlighted */}
              <div className="rounded-xl p-[2px] bg-gradient-to-br from-primary to-purple-500 shadow-sm">
                <PredictionCard
                  title="Ensemble (5 modelos)"
                  model={predictionData.ensemble as unknown as ModelResult}
                  color={CHART_COLORS.blue}
                  isHighlighted
                  badge="5 modelos"
                />
              </div>
            </div>
          </div>

          {/* ── Analytics row ── */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Model Comparison */}
            <Card>
              <CardHeader className="px-4 pt-4 pb-2 flex-row items-center justify-between space-y-0">
                <CardTitle className="text-base">Comparación de Hit Rate (backtest)</CardTitle>
                <CSVLink
                  data={predictionData.modelComparison}
                  filename="model-comparison.csv"
                  className="print:hidden flex items-center justify-center w-[26px] h-[26px] rounded-[6px] transition-colors hover:opacity-80 bg-secondary text-secondary-foreground"
                  aria-label="Export CSV"
                >
                  <Download className="w-3.5 h-3.5" />
                </CSVLink>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300} debounce={0}>
                  <ComposedChart
                    data={predictionData.modelComparison}
                    layout="vertical"
                    margin={{ left: 40, right: 16 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={gridColor}
                      horizontal={true}
                      vertical={false}
                    />
                    <XAxis
                      type="number"
                      tickFormatter={(v) => formatPercent(v * 100)}
                      tick={{ fontSize: 11, fill: tickColor }}
                      stroke={tickColor}
                    />
                    <YAxis
                      type="category"
                      dataKey="model"
                      tick={{ fontSize: 11, fill: tickColor }}
                      stroke={tickColor}
                      width={120}
                    />
                    <Tooltip content={<CustomTooltip />} isAnimationActive={false} />
                    <Bar
                      dataKey="hitRate"
                      name="Hit Rate"
                      fill={CHART_COLORS.blue}
                      fillOpacity={0.8}
                      radius={[0, 4, 4, 0]}
                      barSize={22}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            {/* RL Learning Curves — both RL pure and Composite RL */}
            <Card>
              <CardHeader className="px-4 pt-4 pb-2 flex-row items-center justify-between space-y-0">
                <CardTitle className="text-base flex items-center gap-2">
                  <Layers className="w-4 h-4 text-muted-foreground" />
                  Curva de Aprendizaje RL (comparación)
                </CardTitle>
                <CSVLink
                  data={mergedRewardCurve}
                  filename="rl-reward-curves.csv"
                  className="print:hidden flex items-center justify-center w-[26px] h-[26px] rounded-[6px] transition-colors hover:opacity-80 bg-secondary text-secondary-foreground"
                  aria-label="Export CSV"
                >
                  <Download className="w-3.5 h-3.5" />
                </CSVLink>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300} debounce={0}>
                  <LineChart data={mergedRewardCurve}>
                    <defs>
                      <linearGradient id="colorRL" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={CHART_COLORS.pink} stopOpacity={0.3} />
                        <stop offset="95%" stopColor={CHART_COLORS.pink} stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="colorComposite" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={CHART_COLORS.orange ?? "#f97316"} stopOpacity={0.3} />
                        <stop offset="95%" stopColor={CHART_COLORS.orange ?? "#f97316"} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                    <XAxis
                      dataKey="episode"
                      tick={{ fontSize: 11, fill: tickColor }}
                      stroke={tickColor}
                    />
                    <YAxis tick={{ fontSize: 11, fill: tickColor }} stroke={tickColor} />
                    <Tooltip content={<CustomTooltip />} isAnimationActive={false} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line
                      type="monotone"
                      dataKey="RL Puro"
                      stroke={CHART_COLORS.pink}
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="RL Compuesto"
                      stroke="#f97316"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                      strokeDasharray="5 3"
                    />
                  </LineChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            {/* Feature Importance (XGBoost) */}
            <Card className="lg:col-span-2">
              <CardHeader className="px-4 pt-4 pb-2 flex-row items-center justify-between space-y-0">
                <CardTitle className="text-base">Importancia de Features (XGBoost)</CardTitle>
                <CSVLink
                  data={predictionData.xgBoosting.featureImportance}
                  filename="feature-importance.csv"
                  className="print:hidden flex items-center justify-center w-[26px] h-[26px] rounded-[6px] transition-colors hover:opacity-80 bg-secondary text-secondary-foreground"
                  aria-label="Export CSV"
                >
                  <Download className="w-3.5 h-3.5" />
                </CSVLink>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={250} debounce={0}>
                  <BarChart data={predictionData.xgBoosting.featureImportance}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={gridColor}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="feature"
                      tick={{ fontSize: 12, fill: tickColor }}
                      stroke={tickColor}
                    />
                    <YAxis
                      tickFormatter={(v) => formatPercent(v * 100)}
                      tick={{ fontSize: 12, fill: tickColor }}
                      stroke={tickColor}
                    />
                    <Tooltip
                      content={<CustomTooltip />}
                      isAnimationActive={false}
                      cursor={{ fill: "rgba(0,0,0,0.05)" }}
                    />
                    <Bar
                      dataKey="importance"
                      name="Importance"
                      fill={CHART_COLORS.green}
                      fillOpacity={0.8}
                      radius={[4, 4, 0, 0]}
                      barSize={40}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center p-12 text-center border rounded-xl border-dashed bg-muted/20">
          <div className="rounded-full bg-secondary p-4 mb-4">
            <BrainCircuit className="w-8 h-8 text-muted-foreground" />
          </div>
          <h2 className="text-lg font-semibold mb-2">Sin datos de predicción</h2>
          <p className="text-muted-foreground text-sm max-w-sm">
            Usa los controles de arriba para entrenar los modelos y ver los resultados.
          </p>
        </div>
      )}
    </div>
  );
}

function PredictionCard({
  title,
  model,
  color,
  isHighlighted = false,
  badge,
}: {
  title: string;
  model: ModelResult;
  color: string;
  isHighlighted?: boolean;
  badge?: string;
}) {
  if (!model) return null;
  return (
    <div
      className={`flex flex-col h-full bg-card text-card-foreground rounded-lg overflow-hidden ${isHighlighted ? "border-0" : "border"}`}
    >
      <div
        className={`px-4 py-3 border-b flex items-center justify-between gap-2 ${isHighlighted ? "bg-background/95" : "bg-muted/30"}`}
      >
        <h3 className="font-semibold text-sm truncate">{title}</h3>
        {badge && (
          <span className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 shrink-0">
            {badge}
          </span>
        )}
      </div>
      <div className={`p-4 flex-1 flex flex-col ${isHighlighted ? "bg-background/95" : ""}`}>
        <div className="mb-4">
          <div className="text-xs text-muted-foreground mb-1.5 uppercase tracking-wider font-medium">
            Números predichos
          </div>
          <div className="flex gap-1.5 flex-wrap">
            {model.predictedNumbers.map((n, i) => (
              <span
                key={i}
                className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-secondary text-secondary-foreground text-sm font-bold border"
              >
                {n}
              </span>
            ))}
            {/* Stars: show predictedStrongNumbers if available, else fallback */}
            {(model as any).predictedStrongNumbers?.length > 0
              ? (model as any).predictedStrongNumbers.map((n: number, i: number) => (
                  <span
                    key={`star-${i}`}
                    className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-primary text-primary-foreground text-sm font-bold shadow-sm ml-1"
                  >
                    {n}
                  </span>
                ))
              : model.predictedStrongNumber && (
                  <span className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-primary text-primary-foreground text-sm font-bold shadow-sm ml-1">
                    {model.predictedStrongNumber}
                  </span>
                )}
          </div>
          {(model as any).predictedStrongNumbers?.length > 0 && (
            <div className="text-[10px] text-muted-foreground mt-1">★ estrellas</div>
          )}
        </div>
        <div className="mt-auto grid grid-cols-2 gap-2 pt-3 border-t">
          <div>
            <div className="text-[10px] text-muted-foreground uppercase">Hit Rate</div>
            <div className="font-mono text-sm font-medium" style={{ color }}>
              {formatPercent(model.backtestHitRate * 100)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-muted-foreground uppercase">Avg Match</div>
            <div className="font-mono text-sm font-medium">
              {model.backtestAvgMatches.toFixed(2)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
