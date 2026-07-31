import { useState, useRef } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import type { Draw, DrawList } from "@workspace/api-client-react";
import Papa from "papaparse";
import { useUploadDraws, useResetDraws } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { getListDrawsQueryKey, getGetDrawSummaryQueryKey, getGetLatestPredictionQueryKey } from "@workspace/api-client-react";
import { toast } from "sonner";
import { Upload, RotateCcw, Plus, Trash2 } from "lucide-react";

export default function DatasetPanel({ drawsData, loading }: { drawsData?: DrawList; loading: boolean }) {
  const queryClient = useQueryClient();
  const uploadDraws = useUploadDraws();
  const resetDraws = useResetDraws();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [sorting, setSorting] = useState<SortingState>([{ id: "drawNumber", desc: true }]);
  const [globalFilter, setGlobalFilter] = useState("");

  const refreshQueries = () => {
    queryClient.invalidateQueries({ queryKey: getListDrawsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetDrawSummaryQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetLatestPredictionQueryKey() });
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    // Reset input so the same file can be re-uploaded if needed
    event.target.value = "";

    Papa.parse(file, {
      header: true,
      dynamicTyping: true,
      skipEmptyLines: true,
      complete: (results) => {
        const rows = results.data as any[];
        if (rows.length === 0) {
          toast.error("El archivo está vacío o no tiene filas válidas.");
          return;
        }

        const cols = Object.keys(rows[0] ?? {}).map((k) => k.trim().toLowerCase());

        // Detect individual number columns: n1,n2,...  or  b1,b2,... or num1,num2,...
        const numColPattern = /^(n|b|num|ball|numero|number)(\d+)$/;
        const numCols = cols
          .filter((c) => numColPattern.test(c))
          .sort((a, b) => {
            const na = parseInt(a.match(/\d+/)![0]);
            const nb = parseInt(b.match(/\d+/)![0]);
            return na - nb;
          });

        // Detect star / strong number columns
        const starColPattern = /^(estrella|star|lucky|strong|bonus|extra)(\d*)$/;
        const starCols = cols.filter((c) => starColPattern.test(c));

        // Detect date column
        const dateLike = ["fecha", "date", "fecha_sorteo", "draw_date", "drawdate"];
        const dateCol = cols.find((c) => dateLike.includes(c)) ?? null;

        // Detect drawNumber column
        const drawNumLike = ["drawnumber", "draw_number", "sorteo", "id", "numero_sorteo"];
        const drawNumCol = cols.find((c) => drawNumLike.includes(c)) ?? null;

        const parsedDraws: Draw[] = [];

        for (let i = 0; i < rows.length; i++) {
          // Normalize keys to lowercase
          const rawRow = rows[i] as Record<string, any>;
          const row: Record<string, any> = {};
          for (const k of Object.keys(rawRow)) {
            row[k.trim().toLowerCase()] = rawRow[k];
          }

          // --- Extract numbers ---
          let numbers: number[] = [];

          if (numCols.length >= 2) {
            // Individual column format: n1, n2, n3...
            numbers = numCols
              .map((c) => Number(row[c]))
              .filter((n) => !isNaN(n) && n > 0);
          } else if (row["numbers"] !== undefined) {
            // Single "numbers" column with comma-separated or JSON array
            const raw = row["numbers"];
            if (typeof raw === "string") {
              try {
                numbers = JSON.parse(raw);
              } catch {
                numbers = raw.split(/[,;|]/).map(Number).filter((n: number) => !isNaN(n) && n > 0);
              }
            } else if (Array.isArray(raw)) {
              numbers = raw;
            }
          }

          if (numbers.length === 0) continue;

          // --- Extract date ---
          let date = "1970-01-01";
          if (dateCol && row[dateCol]) {
            date = String(row[dateCol]).trim();
          }

          // --- Extract drawNumber ---
          let drawNumber = i + 1;
          if (drawNumCol && row[drawNumCol]) {
            drawNumber = Number(row[drawNumCol]);
            if (isNaN(drawNumber)) drawNumber = i + 1;
          } else if (row["drawnumber"]) {
            drawNumber = Number(row["drawnumber"]);
          }

          // --- Extract strongNumber (use first star column if available) ---
          let strongNumber: number | undefined;
          if (starCols.length > 0 && row[starCols[0]] != null) {
            const v = Number(row[starCols[0]]);
            if (!isNaN(v) && v > 0) strongNumber = v;
          } else if (row["strongnumber"] != null) {
            const v = Number(row["strongnumber"]);
            if (!isNaN(v) && v > 0) strongNumber = v;
          }

          parsedDraws.push({ drawNumber, date, numbers, strongNumber });
        }

        if (parsedDraws.length === 0) {
          toast.error("No se encontraron sorteos válidos en el archivo. Verifica que tenga columnas de números.");
          return;
        }

        uploadDraws.mutate(
          { data: { draws: parsedDraws, numberOfStars: starCols.length >= 2 ? 2 : starCols.length === 1 ? 1 : 0 } },
          {
            onSuccess: () => {
              toast.success(`✓ ${parsedDraws.length} sorteos cargados correctamente.`);
              refreshQueries();
            },
            onError: (err) => {
              toast.error("Error al subir los sorteos al servidor.");
              console.error(err);
            },
          }
        );
      },
      error: (error) => {
        toast.error(`Error al leer el archivo: ${error.message}`);
      },
    });
  };

  const handleReset = () => {
    if (confirm("Reset dataset to bundled sample data?")) {
      resetDraws.mutate(undefined, {
        onSuccess: () => {
          toast.success("Dataset reset to sample data.");
          refreshQueries();
        },
        onError: () => toast.error("Failed to reset dataset."),
      });
    }
  };

  const columns: ColumnDef<Draw>[] = [
    {
      accessorKey: "drawNumber",
      header: "Draw #",
      cell: ({ row }) => <span className="font-mono text-sm">{row.original.drawNumber}</span>,
    },
    {
      accessorKey: "date",
      header: "Date",
      cell: ({ row }) => <span className="text-sm">{formatDate(row.original.date)}</span>,
    },
    {
      accessorKey: "numbers",
      header: "Numbers",
      cell: ({ row }) => (
        <div className="flex gap-1.5 flex-wrap">
          {row.original.numbers.map((n, i) => (
            <span key={i} className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-secondary text-secondary-foreground text-xs font-medium border">
              {n}
            </span>
          ))}
        </div>
      ),
    },
    {
      accessorKey: "strongNumber",
      header: "Strong #",
      cell: ({ row }) => (
        row.original.strongNumber ? (
          <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-primary text-primary-foreground text-xs font-bold shadow-sm">
            {row.original.strongNumber}
          </span>
        ) : null
      ),
    },
  ];

  const data = drawsData?.draws || [];

  const table = useReactTable({
    data,
    columns,
    state: { sorting, globalFilter },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 5 } },
  });

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-4">
        <div>
          <CardTitle className="text-xl">Historical Draw Data</CardTitle>
          {!loading && drawsData && (
            <p className="text-sm text-muted-foreground mt-1">
              Source: <span className="font-medium text-foreground">{drawsData.source}</span> ({drawsData.draws.length} draws)
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.txt,text/csv,text/plain,text/comma-separated-values,application/csv,application/vnd.ms-excel"
            onChange={handleFileUpload}
            className="hidden"
            disabled={uploadDraws.isPending}
          />
          <div className="relative">
            <Button
              variant="outline"
              size="sm"
              disabled={uploadDraws.isPending}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="w-4 h-4 mr-2" />
              Upload CSV
            </Button>
          </div>
          <Button variant="outline" size="sm" onClick={handleReset} disabled={resetDraws.isPending}>
            <RotateCcw className="w-4 h-4 mr-2" />
            Reset
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <Input
                placeholder="Search draws..."
                value={globalFilter}
                onChange={(e) => setGlobalFilter(e.target.value)}
                className="max-w-sm"
              />
            </div>
            
            <div className="rounded-md border overflow-hidden">
              <Table>
                <TableHeader className="bg-muted/50">
                  {table.getHeaderGroups().map((headerGroup) => (
                    <TableRow key={headerGroup.id}>
                      {headerGroup.headers.map((header) => (
                        <TableHead
                          key={header.id}
                          onClick={header.column.getToggleSortingHandler()}
                          className="cursor-pointer select-none whitespace-nowrap"
                        >
                          <div className="flex items-center gap-2">
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            {{ asc: " 🔼", desc: " 🔽" }[header.column.getIsSorted() as string] ?? null}
                          </div>
                        </TableHead>
                      ))}
                    </TableRow>
                  ))}
                </TableHeader>
                <TableBody>
                  {table.getRowModel().rows.length > 0 ? (
                    table.getRowModel().rows.map((row) => (
                      <TableRow key={row.id}>
                        {row.getVisibleCells().map((cell) => (
                          <TableCell key={cell.id} className="py-3">
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={columns.length} className="h-24 text-center">
                        No draws found.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
            
            <div className="flex items-center justify-between">
              <div className="text-sm text-muted-foreground">
                Showing {table.getState().pagination.pageIndex * table.getState().pagination.pageSize + 1} to{" "}
                {Math.min((table.getState().pagination.pageIndex + 1) * table.getState().pagination.pageSize, table.getFilteredRowModel().rows.length)}{" "}
                of {table.getFilteredRowModel().rows.length} rows
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>Previous</Button>
                <Button variant="outline" size="sm" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>Next</Button>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
