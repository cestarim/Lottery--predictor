import express, { type Express } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { sessionMiddleware } from "./middlewares/session";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

// If ALLOWED_ORIGINS is set (comma-separated), only those origins may call
// the API. Left unset, the request's own Origin is reflected back — fine
// for local dev / a quick demo, but set ALLOWED_ORIGINS in any real
// deployment. Either way `credentials: true` is required (not optional)
// now: the per-session cookie (see middlewares/session.ts) can't be set or
// read cross-site without it, and browsers refuse to combine `credentials:
// true` with a wildcard `*` origin, which is why this can no longer fall
// back to a bare `cors()` call.
const allowedOrigins = (process.env["ALLOWED_ORIGINS"] ?? "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : true,
    credentials: true,
  }),
);

app.use(cookieParser());
app.use(sessionMiddleware);

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

app.use("/api", router);

export default app;
