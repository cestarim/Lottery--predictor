import { useListDraws, useGetDrawSummary, useGetLatestPrediction } from "@workspace/api-client-react";
import { DarkModeToggle, PrintButton, SplitRefreshButton, LastRefreshedText } from "@/components/Controls";
import DatasetPanel from "@/components/DatasetPanel";
import StatsPanel from "@/components/StatsPanel";
import PredictionPanel from "@/components/PredictionPanel";

const DATA_SOURCES = ["App DB", "Sample Data"];

export default function Dashboard() {
  const { data: drawsData, isLoading: drawsLoading, isFetching: drawsFetching, dataUpdatedAt } = useListDraws();
  const { data: summaryData, isLoading: summaryLoading, isFetching: summaryFetching } = useGetDrawSummary();
  const { data: predictionData, isLoading: predLoading, isFetching: predFetching } = useGetLatestPrediction();

  const loading = drawsLoading || drawsFetching || summaryLoading || summaryFetching || predLoading || predFetching;
  const isDark = document.documentElement.classList.contains("dark");

  return (
    <div className="min-h-screen bg-background px-5 py-4 pt-[32px] pb-[32px] pl-[24px] pr-[24px]">
      <div className="max-w-[1400px] mx-auto">
        {/* Header */}
        <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="pt-2">
            <h1 className="font-bold text-[32px] tracking-tight">Lottery AI Predictor</h1>
            <p className="text-muted-foreground mt-1.5 text-[14px]">Quant research terminal for lottery number prediction</p>
            
            {DATA_SOURCES.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                <span className="text-[12px] text-muted-foreground shrink-0">Data Sources:</span>
                {DATA_SOURCES.map((source) => (
                  <span
                    key={source}
                    className="text-[12px] font-bold rounded px-2 py-0.5 truncate print:!bg-[rgb(229,231,235)] print:!text-[rgb(75,85,99)]"
                    title={source}
                    style={{
                      maxWidth: "20ch",
                      backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "rgb(229, 231, 235)",
                      color: isDark ? "#c8c9cc" : "rgb(75, 85, 99)",
                    }}
                  >
                    {source}
                  </span>
                ))}
              </div>
            )}
            <LastRefreshedText dataUpdatedAt={dataUpdatedAt} />
          </div>
          
          <div className="flex items-center gap-3 pt-2 print:hidden">
            <SplitRefreshButton loading={loading} />
            <PrintButton disabled={loading} />
            <DarkModeToggle />
          </div>
        </div>

        {/* Content Layout */}
        <div className="space-y-6 mt-8">
          <DatasetPanel drawsData={drawsData} loading={drawsLoading || drawsFetching} />
          <StatsPanel summaryData={summaryData} loading={summaryLoading || summaryFetching} />
          <PredictionPanel predictionData={predictionData} loading={predLoading || predFetching} />
        </div>
      </div>
    </div>
  );
}
