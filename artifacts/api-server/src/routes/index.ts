import { Router, type IRouter } from "express";
import healthRouter from "./health";
import drawsRouter from "./draws";
import predictRouter from "./predict";

const router: IRouter = Router();

router.use(healthRouter);
router.use(drawsRouter);
router.use(predictRouter);

export default router;
