import { Router, type IRouter } from "express";
import {
  ListDrawsResponse,
  UploadDrawsBody,
  UploadDrawsResponse,
  ResetDrawsResponse,
  GetDrawSummaryResponse,
} from "@workspace/api-zod";
import { getDataset, setDataset, resetDataset } from "../lib/lottery/store";
import { computeFeaturesAt } from "../lib/lottery/features";

const router: IRouter = Router();

router.get("/draws", async (req, res): Promise<void> => {
  const dataset = await getDataset(req.sessionId);
  res.json(ListDrawsResponse.parse(dataset));
});

router.post("/draws", async (req, res): Promise<void> => {
  const parsed = UploadDrawsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { draws, maxNumber, maxStrongNumber, numberOfStars } = parsed.data;
  if (draws.length < 10) {
    res
      .status(400)
      .json({ error: "Provide at least 10 historical draws for the models to train on." });
    return;
  }

  const inferredMaxNumber = maxNumber ?? Math.max(...draws.flatMap((d) => d.numbers));
  const inferredMaxStrong =
    maxStrongNumber ?? Math.max(1, ...draws.map((d) => d.strongNumber ?? 0));
  const numbersPerDraw = draws[0]?.numbers.length ?? 6;

  const sorted = [...draws].sort((a, b) => a.drawNumber - b.drawNumber);

  await setDataset(req.sessionId, {
    draws: sorted,
    maxNumber: inferredMaxNumber,
    maxStrongNumber: inferredMaxStrong,
    numbersPerDraw,
    numberOfStars: numberOfStars ?? 1,
    source: "uploaded",
  });

  req.log.info({ drawCount: sorted.length }, "Uploaded new lottery dataset");
  res.json(UploadDrawsResponse.parse(await getDataset(req.sessionId)));
});

router.delete("/draws", async (req, res): Promise<void> => {
  const dataset = await resetDataset(req.sessionId);
  req.log.info("Reset lottery dataset to bundled sample");
  res.json(ResetDrawsResponse.parse(dataset));
});

router.get("/draws/summary", async (req, res): Promise<void> => {
  const dataset = await getDataset(req.sessionId);
  const { draws, maxNumber, maxStrongNumber } = dataset;

  const lastSeenDraw = new Map<number, number>();
  const countAll = new Map<number, number>();
  const countStrong = new Map<number, number>();
  let sumTotal = 0;
  let evenTotal = 0;

  draws.forEach((draw, idx) => {
    let evenCount = 0;
    let drawSum = 0;
    for (const n of draw.numbers) {
      countAll.set(n, (countAll.get(n) ?? 0) + 1);
      lastSeenDraw.set(n, draw.drawNumber);
      drawSum += n;
      if (n % 2 === 0) evenCount++;
    }
    if (draw.strongNumber != null) {
      countStrong.set(draw.strongNumber, (countStrong.get(draw.strongNumber) ?? 0) + 1);
    }
    sumTotal += drawSum;
    evenTotal += evenCount;
  });

  const totalDraws = draws.length;
  const latestFeatures = computeFeaturesAt(draws, draws.length, maxNumber);

  const frequencies = latestFeatures.map((f) => {
    const count = countAll.get(f.number) ?? 0;
    return {
      number: f.number,
      count,
      percentage: totalDraws > 0 ? (count / totalDraws) * 100 : 0,
      gap: f.gapSinceLast,
      lastSeenDraw: lastSeenDraw.get(f.number) ?? null,
    };
  });

  const strongFrequencies = Array.from({ length: maxStrongNumber }, (_, i) => i + 1).map(
    (num) => {
      const count = countStrong.get(num) ?? 0;
      return {
        number: num,
        count,
        percentage: totalDraws > 0 ? (count / totalDraws) * 100 : 0,
        gap: 0,
        lastSeenDraw: null,
      };
    },
  );

  const sortedByCount = [...frequencies].sort((a, b) => b.count - a.count);
  const hotNumbers = sortedByCount.slice(0, 6).map((f) => f.number);
  const coldNumbers = sortedByCount.slice(-6).map((f) => f.number).reverse();
  const overdueNumbers = [...frequencies]
    .sort((a, b) => b.gap - a.gap)
    .slice(0, 6)
    .map((f) => f.number);

  const sumBuckets = new Map<string, number>();
  for (const draw of draws) {
    const sum = draw.numbers.reduce((a, b) => a + b, 0);
    const bucketStart = Math.floor(sum / 20) * 20;
    const label = `${bucketStart}-${bucketStart + 19}`;
    sumBuckets.set(label, (sumBuckets.get(label) ?? 0) + 1);
  }
  const sumHistogram = Array.from(sumBuckets.entries())
    .map(([bucket, count]) => ({ bucket, count }))
    .sort((a, b) => parseInt(a.bucket, 10) - parseInt(b.bucket, 10));

  const oddEvenTrend = draws.slice(-30).map((draw) => {
    const evenCount = draw.numbers.filter((n) => n % 2 === 0).length;
    return {
      drawNumber: draw.drawNumber,
      oddCount: draw.numbers.length - evenCount,
      evenCount,
    };
  });

  res.json(
    GetDrawSummaryResponse.parse({
      totalDraws,
      frequencies,
      strongFrequencies,
      hotNumbers,
      coldNumbers,
      overdueNumbers,
      avgSum: totalDraws > 0 ? sumTotal / totalDraws : 0,
      avgEvenCount: totalDraws > 0 ? evenTotal / totalDraws : 0,
      sumHistogram,
      oddEvenTrend,
    }),
  );
});

export default router;
