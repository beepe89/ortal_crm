/**
 * WO-007 evaluation: end-client guesses on tests/fixtures/jobs/end-client/ (fake LLM, no network).
 *   npm run eval:end-client
 *   EVAL_LIVE=1 ANTHROPIC_API_KEY=… npm run eval:end-client   # real model on the same set (billed)
 */
import { formatEval, meetsTargets, runEndClientEval } from "@/lib/market/end-client-eval";

if (process.env.EVAL_LIVE !== "1") process.env.LLM_PROVIDER = "fake";

runEndClientEval()
  .then((r) => {
    console.log(formatEval(r));
    console.log(meetsTargets(r) ? "\nCibles atteintes." : "\nCibles NON atteintes.");
    process.exit(meetsTargets(r) ? 0 : 1);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
