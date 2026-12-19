import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import path from "path";
import fs from "fs";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

app.set("trust proxy", 1);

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
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

// Serve built frontend static bundle when present (single-container all-in-one deployment)
const candidateStaticDirs = [
  process.env["FRONTEND_DIST_DIR"],
  path.resolve(process.cwd(), "artifacts/pak-digital-shop/dist/public"),
  path.resolve(__dirname, "../../pak-digital-shop/dist/public"),
].filter((p): p is string => Boolean(p));

const staticDir = candidateStaticDirs.find((dir) => fs.existsSync(path.join(dir, "index.html")));
if (staticDir) {
  app.use(express.static(staticDir, { index: false }));
  app.get(/^(?!\/api(\/|$)).*/, (_req, res) => {
    res.sendFile(path.join(staticDir, "index.html"));
  });
}

export default app;
